import { describe, expect, it } from 'vitest';
import { normalizeChannel } from './channels';
import type { ChannelBank } from './bank';
import {
  MAX_CHECKPOINTS,
  addCheckpoint,
  deleteCheckpoint,
  emptyCheckpointStore,
  exportCheckpointStore,
  parseCheckpointStore,
  restoreCheckpoint,
} from './checkpoints';

function bankFixture(): ChannelBank {
  const channel = normalizeChannel({
    id: 'memory-alpha', slot: 1, name: 'Checked memory', rxMHz: '145.500000',
    duplex: '+', offsetMHz: '0.600000', toneMode: 'Tone', txToneHz: '88.5',
    rxToneHz: '', mode: 'FM', comment: 'Synthetic test record', extraCsv: { Power: 'Low' },
  });
  if (!channel.ok) throw new Error('Fixture unexpectedly invalid');
  return { schema: 'offset.channel-bank', version: 1, name: 'Checked bank', minimumHz: 144_000_000, maximumHz: 146_000_000, channels: [channel.value] };
}

describe('named channel-bank checkpoints', () => {
  it('round-trips exact IDs and settings without sharing the live bank object', () => {
    const bank = bankFixture();
    const store = addCheckpoint(emptyCheckpointStore(), 'Before editing', bank, 'checkpoint-alpha', '2026-12-11T10:00:00.000Z');
    const raw = exportCheckpointStore(store);
    const restoredStore = parseCheckpointStore(raw);
    const restored = restoreCheckpoint(restoredStore, 'checkpoint-alpha');
    expect(restored).toEqual(bank);
    if (!restored) throw new Error('Expected the named checkpoint to restore a bank.');
    expect(restored).not.toBe(bank);
    expect(restored.channels[0]).toMatchObject({ id: 'memory-alpha', rxHz: 145_500_000, offsetHz: 600_000, extraCsv: { Power: 'Low' } });
    expect(restored.channels[0]).not.toBe(bank.channels[0]);
    expect(restoredStore.checkpoints[0].createdAt).toBe('2026-12-11T10:00:00.000Z');
    expect(restoreCheckpoint(restoredStore, 'does-not-exist')).toBeNull();
  });

  it('keeps checkpoints independent of subsequent live-bank edits and deletion', () => {
    const first = addCheckpoint(emptyCheckpointStore(), 'One memory', bankFixture(), 'cp-1', '2026-12-11T10:00:00.000Z');
    const changed = { ...bankFixture(), name: 'Empty plan', channels: [] };
    const second = addCheckpoint(first, 'Cleared working bank', changed, 'cp-2', '2026-12-11T10:01:00.000Z');
    expect(restoreCheckpoint(second, 'cp-1')?.channels).toHaveLength(1);
    expect(restoreCheckpoint(second, 'cp-2')?.channels).toHaveLength(0);
    expect(deleteCheckpoint(second, 'cp-1').checkpoints.map(item => item.id)).toEqual(['cp-2']);
    expect(changed.channels).toHaveLength(0);
  });

  it('rejects duplicate names, invalid labels, duplicate IDs and oversized archives', () => {
    const first = addCheckpoint(emptyCheckpointStore(), 'Before editing', bankFixture(), 'cp-1', '2026-12-11T10:00:00.000Z');
    expect(() => addCheckpoint(first, ' before editing ', bankFixture(), 'cp-2', '2026-12-11T10:01:00.000Z')).toThrow(/unique/i);
    expect(() => addCheckpoint(emptyCheckpointStore(), 'N'.repeat(81), bankFixture(), 'cp-1', '2026-12-11T10:00:00.000Z')).toThrow(/80 UTF-8 bytes/);
    const duplicate = { ...first, checkpoints: [...first.checkpoints, first.checkpoints[0]] };
    expect(() => parseCheckpointStore(JSON.stringify(duplicate))).toThrow(/Duplicate checkpoint ID/);
    expect(() => parseCheckpointStore('{"schema":"offset.checkpoints","version":99,"checkpoints":[]}')).toThrow(/version/i);
    expect(() => parseCheckpointStore('x'.repeat(1024 * 1024 + 1))).toThrow(/1 MiB/);
    let full = emptyCheckpointStore();
    for (let index = 0; index < MAX_CHECKPOINTS; index += 1) {
      full = addCheckpoint(full, `Checkpoint ${index}`, bankFixture(), `cp-${index}`, '2026-12-11T10:00:00.000Z');
    }
    expect(() => addCheckpoint(full, 'One too many', bankFixture(), 'cp-extra', '2026-12-11T10:01:00.000Z')).toThrow(/at most/);
    expect(parseCheckpointStore(exportCheckpointStore(full)).checkpoints).toHaveLength(MAX_CHECKPOINTS);
  });
});
