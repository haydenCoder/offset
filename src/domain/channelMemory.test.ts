import { describe, expect, it } from 'vitest';
import { normalizeChannel, type ChannelDraft } from './channels';

const simplex: ChannelDraft = {
  id: 'channel-a',
  slot: 1,
  name: '145 Simplex',
  rxMHz: '145.500000',
  duplex: '',
  offsetMHz: '0.600000',
  toneMode: '',
  txToneHz: '',
  rxToneHz: '',
  mode: 'FM',
  comment: 'Test channel, not a claimed licensed allocation.',
  extraCsv: { Power: 'Low', TStep: '25' },
};

function normalize(draft: ChannelDraft) {
  const result = normalizeChannel(draft);
  if (!result.ok) throw new Error('Expected a valid channel');
  return result.value;
}

describe('channel normalization', () => {
  it('preserves a stable id and exact hertz values and neutralizes unused settings', () => {
    const channel = normalize(simplex);
    expect(channel).toEqual({
      ...channel,
      id: 'channel-a',
      slot: 1,
      rxHz: 145500000,
      offsetHz: 0,
      txToneHz: 88.5,
      rxToneHz: 88.5,
      toneMode: '',
    });
  });

  it('retains bounded imported extra fields without silently deleting them', () => {
    expect(normalize(simplex).extraCsv).toEqual({ Power: 'Low', TStep: '25' });
  });

  it('rejects invalid memory slots and spreadsheet-formula labels', () => {
    const badSlot = normalizeChannel({ ...simplex, slot: 1.5 });
    expect(badSlot).toEqual({ ok: false, errors: expect.objectContaining({ slot: expect.any(String) }) });
    const badName = normalizeChannel({ ...simplex, name: '=HYPERLINK("https://example.invalid")' });
    expect(badName.ok).toBe(false);
  });

  it('rejects unsupported digital or cross-tone modes rather than silently approximating them', () => {
    expect(normalizeChannel({ ...simplex, toneMode: 'DTCS' }).ok).toBe(false);
    expect(normalizeChannel({ ...simplex, toneMode: 'Cross' }).ok).toBe(false);
    expect(normalizeChannel({ ...simplex, toneMode: 'TSQL', txToneHz: '67.0', rxToneHz: '114.8' }).ok).toBe(true);
    expect(normalizeChannel({ ...simplex, toneMode: 'Tone', txToneHz: '116.0' }).ok).toBe(false);
  });

  it('requires two CTCSS tones when both transmit and receive tones are used', () => {
    const oneTone = normalizeChannel({ ...simplex, toneMode: 'TSQL', txToneHz: '100.0', rxToneHz: '' });
    expect(oneTone.ok).toBe(false);
    expect(oneTone.ok ? undefined : oneTone.errors.rxToneHz).toMatch(/receive/i);
  });

  it('limits names, comments and optional imported fields to bounded strings', () => {
    expect(normalizeChannel({ ...simplex, name: 'x'.repeat(25) }).ok).toBe(false);
    expect(normalizeChannel({ ...simplex, name: 'good', comment: 'x'.repeat(1001) }).ok).toBe(false);
    expect(normalizeChannel({ ...simplex, extraCsv: { Power: 5 as unknown as string } }).ok).toBe(false);
  });
});
