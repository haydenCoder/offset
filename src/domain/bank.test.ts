import { describe, expect, it } from 'vitest';
import { normalizeChannel, type Channel, type ChannelDraft } from './channels';
import { exportChannelBank, parseChannelBank, mergeChannelBanks, type ChannelBank } from './bank';

function channel(id = 'alpha', slot = 1, name = 'Memory A', rxMHz = '145.500000'): Channel {
  const draft: ChannelDraft = { id, slot, name, rxMHz, duplex: '', offsetMHz: '0', toneMode: '', txToneHz: '', rxToneHz: '', mode: 'FM', comment: 'Operator note', extraCsv: { Power: 'Low' } };
  const normalized = normalizeChannel(draft);
  if (!normalized.ok) throw new Error('Bad test fixture');
  return normalized.value;
}

function bank(channels: Channel[] = [channel()]): ChannelBank {
  return { version: 1, schema: 'offset.channel-bank', name: 'Local plan', minimumHz: null, maximumHz: null, channels };
}

describe('versioned channel-bank reliability', () => {
  it('round trips the v1 JSON format with IDs, tones, bounds and extra fields unchanged', () => {
    const saved = bank([channel('memory-stable', 7)]);
    const text = exportChannelBank(saved);
    const restored = parseChannelBank(text);
    expect(restored).toEqual(saved);
    expect(exportChannelBank(restored)).toBe(text);
    expect(restored.channels[0].id).toBe('memory-stable');
    expect(restored.channels[0].slot).toBe(7);
    expect(restored.channels[0].extraCsv.Power).toBe('Low');
  });

  it('rejects unsupported versions, invalid root shapes and malformed records', () => {
    expect(() => parseChannelBank('null')).toThrow(/bank|object/i);
    expect(() => parseChannelBank(JSON.stringify({ ...bank(), version: 2 }))).toThrow(/version/i);
    const missingId = JSON.parse(exportChannelBank(bank()));
    delete missingId.channels[0].id;
    expect(() => parseChannelBank(JSON.stringify(missingId))).toThrow(/id|identifier/i);
    const nonIntegerFrequency = JSON.parse(exportChannelBank(bank()));
    nonIntegerFrequency.channels[0].rxHz = 145500000.5;
    expect(() => parseChannelBank(JSON.stringify(nonIntegerFrequency))).toThrow(/hertz|frequency|integer/i);
  });

  it('rejects unsafe imported extra fields rather than copying dangerous keys', () => {
    const altered = JSON.parse(exportChannelBank(bank()));
    altered.channels[0].extraCsv = JSON.parse('{"__proto__":"bad","constructor":"also bad"}');
    expect(() => parseChannelBank(JSON.stringify(altered))).toThrow(/unsafe|extra|field/i);
  });

  it('rejects a padded identifier rather than silently changing it during backup restore', () => {
    const altered = JSON.parse(exportChannelBank(bank([channel('keep-id', 5)])));
    altered.channels[0].id = ' keep-id';
    expect(() => parseChannelBank(JSON.stringify(altered))).toThrow(/identifier/i);
  });

  it('restores a deleted channel with its original identifier and slot', () => {
    const restored = parseChannelBank(exportChannelBank(bank([channel('keep-id', 5)])));
    const result = mergeChannelBanks(bank([]), restored);
    expect(result.bank.channels[0]).toMatchObject({ id: 'keep-id', slot: 5 });
    expect(result.added).toHaveLength(1);
  });

  it('preserves current records and previews slot reassignment instead of overwriting', () => {
    const original = channel('current', 1, 'Already current', '145.500000');
    const incoming = channel('incoming', 1, 'New imported row', '146.520000');
    const result = mergeChannelBanks(bank([original]), bank([incoming]));
    expect(result.bank.channels).toHaveLength(2);
    expect(result.bank.channels[0]).toEqual(original);
    expect(result.bank.channels[1]).toMatchObject({ id: 'incoming', slot: 2, name: 'New imported row' });
    expect(result.relocated).toEqual([{ id: 'incoming', fromSlot: 1, toSlot: 2 }]);
  });

  it('skips identical IDs but rejects a different record pretending to be that ID', () => {
    const source = channel('same', 1);
    const result = mergeChannelBanks(bank([source]), bank([source]));
    expect(result.added).toHaveLength(0);
    expect(result.skipped).toEqual(['same']);
    expect(() => mergeChannelBanks(bank([source]), bank([channel('same', 1, 'Different', '145.500000')]))).toThrow(/conflict|identifier|i d/i);
  });

  it('rejects a merged bank that would exceed the readable JSON size limit', () => {
    const makeLargeBank = (prefix: string, firstSlot: number) => bank(Array.from({ length: 9 }, (_, index) => {
      const extraCsv = Object.fromEntries(Array.from({ length: 60 }, (__, field) => [
        `VendorField${field + 1}`, 'x'.repeat(1000),
      ]));
      const candidate = { ...channel(`${prefix}-${index + 1}`, firstSlot + index), extraCsv };
      return candidate;
    }));
    const first = makeLargeBank('first', 1);
    const second = makeLargeBank('second', 10);
    expect(parseChannelBank(exportChannelBank(first))).toEqual(first);
    expect(parseChannelBank(exportChannelBank(second))).toEqual(second);
    expect(() => mergeChannelBanks(first, second)).toThrow(/1 MiB|size|limit/i);
  });

  it('limits total channels and never fills the slot limit beyond its bound', () => {
    const full = Array.from({ length: 256 }, (_, index) => channel(`id-${index}`, index + 1));
    expect(() => mergeChannelBanks(bank(full), bank([channel('one-more', 1)]))).toThrow(/slot|256/i);
  });
});
