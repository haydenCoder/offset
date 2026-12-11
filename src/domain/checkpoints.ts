import { exportChannelBank, parseChannelBank, type ChannelBank } from './bank';

export const CHECKPOINTS_KEY = 'offset.checkpoints.v1';
export const MAX_CHECKPOINTS = 10;
export const MAX_CHECKPOINT_STORE_BYTES = 1024 * 1024;

export interface ChannelCheckpoint {
  id: string;
  name: string;
  createdAt: string;
  bank: ChannelBank;
}
export interface CheckpointStore {
  schema: 'offset.checkpoints';
  version: 1;
  checkpoints: ChannelCheckpoint[];
}

export function emptyCheckpointStore(): CheckpointStore {
  return { schema: 'offset.checkpoints', version: 1, checkpoints: [] };
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)) {
    throw new TypeError('A checkpoint needs an exact, bounded identifier.');
  }
  return value;
}

function label(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Checkpoint name must be text.');
  const name = value.trim();
  if (!name || new TextEncoder().encode(name).length > 80 || /[\u0000-\u001F\u007F]/.test(name)) {
    throw new TypeError('Use a nonempty checkpoint name of at most 80 UTF-8 bytes.');
  }
  return name;
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new TypeError('A checkpoint timestamp must be exact UTC with milliseconds.');
  }
  try {
    if (new Date(value).toISOString() !== value) throw new TypeError('A checkpoint timestamp must be a real UTC calendar date.');
  } catch { throw new TypeError('A checkpoint timestamp must be a real UTC calendar date.'); }
  return value;
}

function copyBank(bank: ChannelBank): ChannelBank {
  return parseChannelBank(exportChannelBank(bank));
}

function namedCheckpoint(value: unknown, index: number): ChannelCheckpoint {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`Checkpoint ${index + 1} must be an object.`);
  const record = value as Record<string, unknown>;
  if (typeof record.bank !== 'object' || Array.isArray(record.bank)) throw new TypeError(`Checkpoint ${index + 1} has no channel bank.`);
  return {
    id: identifier(record.id),
    name: label(record.name),
    createdAt: timestamp(record.createdAt),
    bank: copyBank(record.bank as ChannelBank),
  };
}

export function parseCheckpointStore(raw: string): CheckpointStore {
  if (new TextEncoder().encode(raw).length > MAX_CHECKPOINT_STORE_BYTES) throw new RangeError('Checkpoint storage is limited to 1 MiB.');
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new TypeError('This is not an Offset checkpoint store.');
  const record = parsed as Record<string, unknown>;
  if (record.schema !== 'offset.checkpoints') throw new TypeError('This is not an Offset checkpoint store.');
  if (record.version !== 1) throw new TypeError('This checkpoint store version is not supported.');
  if (!Array.isArray(record.checkpoints) || record.checkpoints.length > MAX_CHECKPOINTS) throw new RangeError(`A checkpoint store may contain at most ${MAX_CHECKPOINTS} saved checkpoints.`);
  const checkpoints = record.checkpoints.map(namedCheckpoint);
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const checkpoint of checkpoints) {
    if (ids.has(checkpoint.id)) throw new TypeError('Duplicate checkpoint ID in the saved store.');
    if (names.has(checkpoint.name.toLocaleLowerCase())) throw new TypeError('Checkpoint names must be unique.');
    ids.add(checkpoint.id);
    names.add(checkpoint.name.toLocaleLowerCase());
  }
  return { schema: 'offset.checkpoints', version: 1, checkpoints };
}

export function exportCheckpointStore(store: CheckpointStore): string {
  const result = JSON.stringify({
    schema: 'offset.checkpoints', version: 1,
    checkpoints: store.checkpoints.map(checkpoint => ({
      id: checkpoint.id, name: checkpoint.name, createdAt: checkpoint.createdAt, bank: checkpoint.bank,
    })),
  }, null, 2) + '\n';
  parseCheckpointStore(result);
  return result;
}

export function addCheckpoint(
  store: CheckpointStore,
  nameValue: string,
  bank: ChannelBank,
  id: string,
  createdAt: string,
): CheckpointStore {
  if (store.checkpoints.length >= MAX_CHECKPOINTS) throw new RangeError(`A checkpoint store may contain at most ${MAX_CHECKPOINTS} saved checkpoints. Delete one before adding another.`);
  const name = label(nameValue);
  if (store.checkpoints.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new TypeError('Checkpoint names must be unique. Choose a different name.');
  if (store.checkpoints.some(item => item.id === id)) throw new TypeError('Checkpoint IDs must be unique.');
  const next = { schema: 'offset.checkpoints' as const, version: 1 as const, checkpoints: [...store.checkpoints, { id: identifier(id), name, createdAt: timestamp(createdAt), bank: copyBank(bank) }] };
  exportCheckpointStore(next);
  return next;
}

export function deleteCheckpoint(store: CheckpointStore, id: string): CheckpointStore {
  if (!store.checkpoints.some(item => item.id === id)) throw new TypeError('That checkpoint no longer exists.');
  const next = { ...store, checkpoints: store.checkpoints.filter(item => item.id !== id) };
  exportCheckpointStore(next);
  return next;
}

export function restoreCheckpoint(store: CheckpointStore, id: string): ChannelBank | null {
  const checkpoint = store.checkpoints.find(item => item.id === id);
  return checkpoint ? copyBank(checkpoint.bank) : null;
}
