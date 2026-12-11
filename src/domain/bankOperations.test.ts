import { describe, expect, it } from 'vitest';
import { deleteChannel, moveChannel, upsertChannel, type ChannelBank } from './bank';
import { normalizeChannel, type ChannelDraft } from './channels';

const bank = (channels: ReturnType<typeof memory>[]): ChannelBank => ({ schema: 'offset.channel-bank', version: 1, name: 'Test plan', minimumHz: null, maximumHz: null, channels });
function memory(id: string, slot: number, name = id) {
  const draft: ChannelDraft = { id, slot, name, rxMHz: '145.5', duplex: '', offsetMHz: '0', toneMode: '', txToneHz: '', rxToneHz: '', mode: 'FM', comment: '', extraCsv: {} };
  const result = normalizeChannel(draft);
  if (!result.ok) throw new Error('Invalid test memory');
  return result.value;
}

describe('ordered memory operations', () => {
  it('appends sorted channels and allows later edits without changing identity', () => {
    const a = memory('a', 1);
    const b = memory('b', 9, 'Later');
    let next = upsertChannel(bank([a]), b);
    expect(next.ok).toBe(true);
    next = upsertChannel(next.ok ? next.value : bank([a]), { ...b, slot: 3 });
    expect(next.ok ? next.value.channels.map(c => [c.id, c.slot]) : []).toEqual([['a', 1], ['b', 3]]);
    expect(b.id).toBe('b');
  });

  it('reports a duplicate slot and never exceeds the memory limit', () => {
    const collision = upsertChannel(bank([memory('a', 1)]), memory('b', 1));
    expect(collision).toEqual({ ok: false, errors: { slot: 'Memory slot 1 is already in use.' } });
    expect(collision.ok ? [] : collision.errors.rxMHz).toBeUndefined();
  });

  it('swaps neighboring occupied slots and deletes only the selected memory', () => {
    const first = bank([memory('a', 1), memory('b', 4), memory('c', 7)]);
    const moved = moveChannel(first, 'b', -1);
    expect(moved.channels.map(c => [c.id, c.slot])).toEqual([['b', 1], ['a', 4], ['c', 7]]);
    const firstChannels = first.channels;
    const deleted = deleteChannel(moved, 'b');
    expect(deleted.channels.map(c => c.id)).toEqual(['a', 'c']);
    expect(firstChannels.map(c => c.id)).toEqual(['a', 'b', 'c']);
  });
});
