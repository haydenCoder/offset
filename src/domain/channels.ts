export const MAX_CHANNELS = 256;
export const CTCSS_TONES = [
  67, 69.3, 71.9, 74.4, 77, 79.7, 82.5, 85.4, 88.5, 91.5,
  94.8, 97.4, 100, 103.5, 107.2, 110.9, 114.8, 118.8, 123,
  127.3, 131.8, 136.5, 141.3, 146.2, 151.4, 156.7, 159.8,
  162.2, 165.5, 167.9, 171.3, 173.8, 177.3, 179.9, 183.5,
  186.2, 189.9, 192.8, 196.6, 199.5, 203.5, 206.5, 210.7,
  218.1, 225.7, 229.1, 233.6, 241.8, 250.3, 254.1,
] as const;

export type Duplex = '' | '+' | '-' | 'split' | 'off';
export type ToneMode = '' | 'Tone' | 'TSQL';
export type AnalogMode = 'FM' | 'NFM' | 'AM';

export interface ChannelDraft {
  id?: string;
  slot: number | string;
  name: string;
  rxMHz: string;
  duplex: string;
  offsetMHz: string;
  toneMode: string;
  txToneHz: string;
  rxToneHz: string;
  mode: string;
  comment: string;
  extraCsv: Record<string, unknown>;
}

export interface Channel {
  id: string;
  slot: number;
  name: string;
  rxHz: number;
  duplex: Duplex;
  offsetHz: number;
  toneMode: ToneMode;
  txToneHz: number;
  rxToneHz: number;
  mode: AnalogMode;
  comment: string;
  extraCsv: Record<string, string>;
}

export type ChannelErrors = Partial<Record<keyof ChannelDraft | 'txHz', string>>;
export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ChannelErrors };

function decimalHz(value: string): number {
  const text = value.trim();
  if (!/^\d{1,4}(?:\.\d{1,6})?$/.test(text)) {
    throw new RangeError('Use decimal MHz with at most six decimal places.');
  }
  const [whole, fraction = ''] = text.split('.');
  return Number(BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0')));
}

export function parseFrequencyHz(value: string): number {
  let result: number;
  try { result = decimalHz(value); }
  catch { throw new RangeError('Frequency must be decimal MHz with at most six decimal places.'); }
  if (result < 1_000 || result > 3_000_000_000) {
    throw new RangeError('Frequency must be between 0.001 and 3000 MHz.');
  }
  return result;
}

const reservedNames = new Set(['location', 'name', 'frequency', 'duplex', 'offset', 'tone', 'rtonefreq', 'ctonefreq', 'mode', 'comment']);
const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor']);
const duplexValues = new Set<string>(['', '+', '-', 'split', 'off']);

function validSavedText(value: string, maxBytes = 1000): boolean {
  return new TextEncoder().encode(value).length <= maxBytes && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value);
}

export function normalizeChannel(draft: ChannelDraft): ValidationResult<Channel> {
  const errors: ChannelErrors = {};
  const id = draft.id ?? globalThis.crypto.randomUUID();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) errors.id = 'Memory identifier has an invalid format; it will not be silently rewritten.';

  const slotText = String(draft.slot).trim();
  const slot = /^\d{1,3}$/.test(slotText) ? Number(slotText) : NaN;
  if (!Number.isInteger(slot) || slot < 1 || slot > MAX_CHANNELS) errors.slot = `Use a memory slot from 1 to ${MAX_CHANNELS}.`;

  const name = draft.name.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9.,/_ -]{0,23}$/.test(name)) {
    errors.name = 'Use 1–24 ASCII letters, numbers, spaces, commas, dots, slashes, underscores or hyphens, beginning with a letter or number.';
  }

  let rxHz = 0;
  try { rxHz = parseFrequencyHz(draft.rxMHz); }
  catch { errors.rxMHz = 'Receive frequency must be 0.001–3000 MHz, with at most six decimal places.'; }

  if (!duplexValues.has(draft.duplex)) errors.duplex = 'Use simplex, +, -, split or receive-only.';
  const duplex = draft.duplex as Duplex;

  let offsetHz = 0;
  if (duplex === '+' || duplex === '-' || duplex === 'split') {
    try {
      offsetHz = duplex === 'split' ? parseFrequencyHz(draft.offsetMHz) : decimalHz(draft.offsetMHz);
      if (offsetHz > 3_000_000_000) throw new RangeError('Offset too large.');
      if (offsetHz === 0) errors.offsetMHz = 'Use a non-zero offset or choose simplex.';
    } catch { errors.offsetMHz = duplex === 'split' ? 'Explicit transmit frequency must be 0.001–3000 MHz.' : 'Offset must be 0–3000 MHz, with at most six decimal places.'; }
  }

  if (!['', 'Tone', 'TSQL'].includes(draft.toneMode)) {
    errors.toneMode = 'Only no tone, Tone or TSQL are supported; DTCS and Cross are rejected rather than approximated.';
  }
  const toneMode = draft.toneMode as ToneMode;
  let txToneHz = 88.5;
  let rxToneHz = 88.5;
  const toneSet = new Set<number>(CTCSS_TONES);
  if (toneMode === 'Tone' || toneMode === 'TSQL') {
    txToneHz = Number(draft.txToneHz.trim());
    if (!toneSet.has(txToneHz)) errors.txToneHz = 'Choose a standard CTCSS transmit tone.';
    if (toneMode === 'TSQL') {
      if (!draft.rxToneHz.trim()) errors.rxToneHz = 'A receive tone is required with TSQL.';
      else {
        rxToneHz = Number(draft.rxToneHz.trim());
        if (!toneSet.has(rxToneHz)) errors.rxToneHz = 'Choose a standard CTCSS receive tone.';
      }
    }
  }

  if (!['FM', 'NFM', 'AM'].includes(draft.mode)) errors.mode = 'This bounded profile supports FM, NFM and AM only.';
  const comment = draft.comment.trim();
  if (!validSavedText(comment)) errors.comment = 'Comment must be at most 1000 UTF-8 bytes and contain no unsupported control characters.';

  const extraCsv = Object.create(null) as Record<string, string>;
  const usedNames = new Set<string>();
  for (const [rawName, value] of Object.entries(draft.extraCsv ?? {})) {
    const key = rawName.trim();
    if (!/^[A-Za-z][A-Za-z0-9_ -]{0,39}$/.test(key) || unsafeKeys.has(key.toLowerCase()) || reservedNames.has(key.toLowerCase())) {
      errors.extraCsv = 'An imported extra column conflicts with a supported field or is unsafe.';
      break;
    }
    if (usedNames.has(key.toLowerCase()) || typeof value !== 'string' || !validSavedText(value, 1000)) {
      errors.extraCsv = 'Extra columns need unique names and bounded string values.';
      break;
    }
    usedNames.add(key.toLowerCase());
    extraCsv[key] = value;
  }

  const channel: Channel = {
    id, slot, name, rxHz, duplex, offsetHz, toneMode, txToneHz, rxToneHz,
    mode: draft.mode as AnalogMode, comment, extraCsv,
  };
  if (Object.keys(errors).length === 0) {
    try { deriveTxHz(channel); }
    catch { errors.txHz = 'Computed transmit frequency must be between 0.001 and 3000 MHz.'; }
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: channel };
}

export function deriveTxHz(channel: Channel): number | null {
  let txHz: number | null;
  switch (channel.duplex) {
    case '': txHz = channel.rxHz; break;
    case '+': txHz = channel.rxHz + channel.offsetHz; break;
    case '-': txHz = channel.rxHz - channel.offsetHz; break;
    case 'split': txHz = channel.offsetHz; break;
    case 'off': txHz = null; break;
    default: throw new RangeError('Unsupported duplex setting.');
  }
  if (txHz !== null && (txHz < 1_000 || txHz > 3_000_000_000)) {
    throw new RangeError('Computed transmit frequency must be between 0.001 and 3000 MHz.');
  }
  return txHz;
}

export function formatMHz(hertz: number): string {
  if (!Number.isSafeInteger(hertz) || hertz < 0 || hertz > 3_000_000_000) {
    throw new RangeError('Expected a bounded integer hertz value.');
  }
  return Math.floor(hertz / 1_000_000) + '.' + (hertz % 1_000_000).toString().padStart(6, '0');
}
