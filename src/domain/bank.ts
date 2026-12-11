import { formatMHz, MAX_CHANNELS, normalizeChannel, type Channel, type ChannelDraft, type ValidationResult } from './channels';

export const MAX_CHANNEL_BANK_BYTES = 1024 * 1024;

export interface ChannelBank {
  schema: 'offset.channel-bank';
  version: 1;
  name: string;
  minimumHz: number | null;
  maximumHz: number | null;
  channels: Channel[];
}

export type MergeResult = {
  bank: ChannelBank;
  added: Channel[];
  skipped: string[];
  relocated: { id: string; fromSlot: number; toSlot: number }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function boundedHertz(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 3_000_000_000) {
    throw new RangeError(`${field} must be an integer hertz value within the supported range.`);
  }
  return value;
}

function optionalFrequency(value: unknown, field: string): number | null {
  if (value === null) return null;
  const hertz = boundedHertz(value, field);
  if (hertz < 1_000) throw new RangeError(`${field} must be a valid frequency or null.`);
  return hertz;
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new TypeError(`${field} must be a string.`);
  return value;
}

function toneText(value: unknown, field: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError(`${field} must be a numeric tone.`);
  return String(value);
}

function restoreChannel(value: unknown): Channel {
  if (!isRecord(value)) throw new TypeError('Each channel record must be an object.');
  if (typeof value.id !== 'string' || !value.id.trim()) throw new TypeError('A saved channel is missing its identifier.');
  if (!isRecord(value.extraCsv)) throw new TypeError('Saved extra columns must be an object of strings.');
  const rxHz = boundedHertz(value.rxHz, 'Saved receive frequency');
  const offsetHz = boundedHertz(value.offsetHz, 'Saved offset');
  const draft: ChannelDraft = {
    id: value.id,
    slot: value.slot as number | string,
    name: text(value.name, 'Memory name'),
    rxMHz: formatMHz(rxHz),
    duplex: text(value.duplex, 'Duplex'),
    offsetMHz: formatMHz(offsetHz),
    toneMode: text(value.toneMode, 'Tone mode'),
    txToneHz: toneText(value.txToneHz, 'Transmit tone'),
    rxToneHz: toneText(value.rxToneHz, 'Receive tone'),
    mode: text(value.mode, 'Analog mode'),
    comment: text(value.comment, 'Comment'),
    extraCsv: value.extraCsv,
  };
  const result = normalizeChannel(draft);
  if (!result.ok) throw new TypeError(Object.values(result.errors).join('; '));
  return result.value;
}

export function parseChannelBank(textValue: string): ChannelBank {
  if (new TextEncoder().encode(textValue).length > MAX_CHANNEL_BANK_BYTES) throw new RangeError('Channel backups are limited to 1 MiB.');
  const parsed: unknown = JSON.parse(textValue);
  if (!isRecord(parsed) || parsed.schema !== 'offset.channel-bank') throw new TypeError('This is not an Offset channel bank.');
  if (parsed.version !== 1) throw new TypeError('This Offset backup version is not supported.');
  const name = text(parsed.name, 'Plan name').trim();
  if (!name || new TextEncoder().encode(name).length > 80 || /[\u0000-\u001F]/.test(name)) throw new TypeError('Plan name is empty or too long.');
  if (!Array.isArray(parsed.channels) || parsed.channels.length > MAX_CHANNELS) throw new RangeError(`A bank may contain at most ${MAX_CHANNELS} channels.`);
  const minimumHz = optionalFrequency(parsed.minimumHz, 'Plan minimum');
  const maximumHz = optionalFrequency(parsed.maximumHz, 'Plan maximum');
  if (minimumHz !== null && maximumHz !== null && maximumHz < minimumHz) throw new RangeError('Plan bounds must be ordered from low to high frequency.');
  const channels = parsed.channels.map(restoreChannel);
  const ids = new Set<string>();
  const slots = new Set<number>();
  for (const channel of channels) {
    if (ids.has(channel.id)) throw new TypeError('Duplicate channel identifier in the backup.');
    if (slots.has(channel.slot)) throw new TypeError(`Duplicate memory slot ${channel.slot} in the backup.`);
    ids.add(channel.id);
    slots.add(channel.slot);
  }
  return { schema: 'offset.channel-bank', version: 1, name, minimumHz, maximumHz, channels };
}

export function exportChannelBank(bank: ChannelBank): string {
  const serialized = JSON.stringify({
    schema: bank.schema,
    version: bank.version,
    name: bank.name,
    minimumHz: bank.minimumHz,
    maximumHz: bank.maximumHz,
    channels: [...bank.channels].sort((a, b) => a.slot - b.slot),
  }, null, 2) + '\n';
  if (new TextEncoder().encode(serialized).length > MAX_CHANNEL_BANK_BYTES) {
    throw new RangeError('The resulting channel bank exceeds the 1 MiB limit that Offset can reload. Nothing was saved or exported; use a smaller import or fewer imported fields.');
  }
  return serialized;
}

function identity(channel: Channel): string {
  return JSON.stringify({
    id: channel.id, slot: channel.slot, name: channel.name, rxHz: channel.rxHz,
    duplex: channel.duplex, offsetHz: channel.offsetHz, toneMode: channel.toneMode,
    txToneHz: channel.txToneHz, rxToneHz: channel.rxToneHz, mode: channel.mode,
    comment: channel.comment,
    extraCsv: Object.keys(channel.extraCsv).sort().map(key => [key, channel.extraCsv[key]]),
  });
}

export function mergeChannelBanks(current: ChannelBank, incoming: ChannelBank): MergeResult {
  const added: Channel[] = [];
  const skipped: string[] = [];
  const relocated: MergeResult['relocated'] = [];
  const existing = new Map(current.channels.map(channel => [channel.id, channel]));
  const usedSlots = new Set(current.channels.map(channel => channel.slot));
  let nextSlot = 1;

  for (const source of incoming.channels) {
    const known = existing.get(source.id);
    if (known) {
      if (identity(known) !== identity(source)) throw new TypeError(`Conflicting data supplied for channel identifier ${source.id}.`);
      skipped.push(source.id);
      continue;
    }
    if (current.channels.length + added.length >= MAX_CHANNELS) throw new RangeError(`The bank cannot exceed ${MAX_CHANNELS} channels.`);
    let slot = source.slot;
    if (usedSlots.has(slot)) {
      while (usedSlots.has(nextSlot) && nextSlot <= MAX_CHANNELS) nextSlot += 1;
      if (nextSlot > MAX_CHANNELS) throw new RangeError('No free memory slots remain for this import.');
      slot = nextSlot;
      relocated.push({ id: source.id, fromSlot: source.slot, toSlot: slot });
    }
    const record = { ...source, slot, extraCsv: { ...source.extraCsv } };
    added.push(record);
    usedSlots.add(slot);
    existing.set(record.id, record);
  }
  const result = { bank: { ...current, channels: [...current.channels, ...added] }, added, skipped, relocated };
  exportChannelBank(result.bank);
  return result;
}

export function upsertChannel(bank: ChannelBank, channel: Channel): ValidationResult<ChannelBank> {
  if (bank.channels.some(candidate => candidate.slot === channel.slot && candidate.id !== channel.id)) {
    return { ok: false, errors: { slot: `Memory slot ${channel.slot} is already in use.` } };
  }
  const existingIndex = bank.channels.findIndex(candidate => candidate.id === channel.id);
  if (existingIndex < 0 && bank.channels.length >= MAX_CHANNELS) {
    return { ok: false, errors: { slot: `This bank is already at the ${MAX_CHANNELS}-channel limit.` } };
  }
  const channels = [...bank.channels];
  if (existingIndex < 0) channels.push(channel);
  else channels[existingIndex] = channel;
  channels.sort((a, b) => a.slot - b.slot);
  return { ok: true, value: { ...bank, channels } };
}

export function deleteChannel(bank: ChannelBank, id: string): ChannelBank {
  if (!bank.channels.some(channel => channel.id === id)) return bank;
  return { ...bank, channels: bank.channels.filter(channel => channel.id !== id) };
}

export function moveChannel(bank: ChannelBank, id: string, direction: -1 | 1): ChannelBank {
  const ordered = [...bank.channels].sort((a, b) => a.slot - b.slot);
  const index = ordered.findIndex(channel => channel.id === id);
  const neighborIndex = index + direction;
  if (index < 0 || !ordered[neighborIndex]) return bank;
  const memory = ordered[index];
  const neighbor = ordered[neighborIndex];
  ordered[index] = { ...memory, slot: neighbor.slot };
  ordered[neighborIndex] = { ...neighbor, slot: memory.slot };
  ordered.sort((a, b) => a.slot - b.slot);
  return { ...bank, channels: ordered };
}
