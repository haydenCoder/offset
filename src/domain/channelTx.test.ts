import { describe, expect, it } from 'vitest';
import { deriveTxHz, formatMHz, normalizeChannel, type ChannelDraft } from './channels';

const base: ChannelDraft = {
  id: 'duplex-test', slot: 1, name: 'Duplex test', rxMHz: '145.500000',
  duplex: '', offsetMHz: '0', toneMode: '', txToneHz: '', rxToneHz: '',
  mode: 'FM', comment: '', extraCsv: {},
};

describe('duplex and transmit-frequency arithmetic', () => {
  it('treats blank duplex as simplex', () => expect(deriveTxHz(normalized(base))).toBe(145500000));
  it('adds a positive offset to the receive frequency', () => expect(deriveTxHz(normalized({ ...base, duplex: '+', offsetMHz: '0.600000' }))).toBe(146100000));
  it('subtracts a negative duplex offset from the receive frequency', () => expect(deriveTxHz(normalized({ ...base, duplex: '-', offsetMHz: '0.600000' }))).toBe(144900000));
  it('uses an explicit transmit frequency for split duplex', () => expect(deriveTxHz(normalized({ ...base, duplex: 'split', offsetMHz: '7.250000' }))).toBe(7250000));
  it('returns no transmit frequency for the exported receive-only setting', () => expect(deriveTxHz(normalized({ ...base, duplex: 'off', offsetMHz: '0.600000' }))).toBeNull());
  it('rejects a computed transmit frequency outside the supported numeric range', () => {
    expect(normalizeChannel({ ...base, duplex: '-', offsetMHz: '3000' }).ok).toBe(false);
    expect(normalizeChannel({ ...base, duplex: '+', offsetMHz: '3000' }).ok).toBe(false);
  });
  it('rejects a zero offset when a directional duplex is selected', () => {
    expect(normalizeChannel({ ...base, duplex: '+', offsetMHz: '0' }).ok).toBe(false);
    expect(normalizeChannel({ ...base, duplex: '-', offsetMHz: '0' }).ok).toBe(false);
  });
  it('formats integer hertz back to six decimal MHz without floating-point arithmetic', () => {
    expect(formatMHz(145500001)).toBe('145.500001');
    expect(formatMHz(145500000)).toBe('145.500000');
  });
});

function normalized(draft: ChannelDraft) {
  const result = normalizeChannel(draft);
  if (!result.ok) throw new Error('Test fixture should be valid');
  return result.value;
}
