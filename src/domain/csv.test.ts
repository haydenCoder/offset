import { expect, it, describe } from 'vitest';
import { normalizeChannel, deriveTxHz, type Channel, type ChannelDraft } from './channels';
import { exportMemoryCsv, parseMemoryCsv } from './csv';

function makeChannel(overrides: Partial<ChannelDraft> = {}): Channel {
  const draft: ChannelDraft = { id: 'source-id', slot: 1, name: 'Local channel', rxMHz: '146.960000', duplex: '-', offsetMHz: '0.600000', toneMode: 'Tone', txToneHz: '100.0', rxToneHz: '88.5', mode: 'FM', comment: 'Coffee, tea and "quotes"\nSecond line', extraCsv: { Power: 'Low', TStep: '25', URCALL: 'N0CALL' }, ...overrides };
  const result = normalizeChannel(draft);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

describe('bounded CHIRP-style CSV interchange', () => {
  it('preserves case variants of canonical CSV columns when exporting', () => {
    const imported = parseMemoryCsv('Name,Frequency,Mode,power\nAlpha,145.500000,FM,Low\n');
    expect(imported[0].extraCsv.power).toBe('Low');
    const exported = exportMemoryCsv(imported);
    const restored = parseMemoryCsv(exported);
    expect(restored[0].extraCsv.Power).toBe('Low');
  });

  it('rejects case-only CSV header conflicts across merged records', () => {
    const first = makeChannel({ id: 'first-csv', extraCsv: { foo: 'first' } });
    const second = makeChannel({ id: 'second-csv', extraCsv: { Foo: 'second' } });
    expect(() => exportMemoryCsv([first, second])).toThrow(/case|conflict|duplicate/i);
  });

  it('writes receive-frequency and six-decimal header fields', () => {
    const text = exportMemoryCsv([makeChannel()]);
    expect(text.startsWith('Location,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,')).toBe(true);
    expect(text).toContain('1,Local channel,146.960000,-,0.600000,Tone,100.0,88.5,');
    expect(text).toContain('"Coffee, tea and ""quotes""\nSecond line"');
    expect(text.endsWith('\r\n')).toBe(true);
  });

  it('round trips controlled columns and preserves imported extra columns', () => {
    const source = makeChannel();
    const records = parseMemoryCsv(exportMemoryCsv([source]));
    expect(records).toHaveLength(1);
    const imported = records[0];
    expect(imported.id).not.toBe(source.id);
    expect(imported).toMatchObject({ slot: source.slot, name: source.name, rxHz: source.rxHz, duplex: source.duplex, offsetHz: source.offsetHz, toneMode: source.toneMode, txToneHz: source.txToneHz, rxToneHz: source.rxToneHz, mode: source.mode, comment: source.comment, extraCsv: source.extraCsv });
    expect(deriveTxHz(imported)).toBe(146360000);
  });

  it('accepts a UTF-8 BOM, CRLF, quoted commas and escaped quotes', () => {
    const csv = '\ufeffLocation,Name,Frequency,Duplex,Offset,Tone,rToneFreq,cToneFreq,Mode,Comment,Custom\r\n2,"Local, west","146.520000","","0","","88.5","88.5","NFM","a, b ""c""",tag\r\n';
    const parsed = parseMemoryCsv(csv);
    expect(parsed[0].name).toBe('Local, west');
    expect(parsed[0].comment).toBe('a, b "c"');
    expect(parsed[0].extraCsv.Custom).toBe('tag');
  });

  it('treats receive-only as having no transmit frequency and neutral offsets as simplex', () => {
    const parsed = parseMemoryCsv(exportMemoryCsv([makeChannel({ id: 'monitor', name: 'Monitor only', duplex: 'off', offsetMHz: '0.600000' })]));
    expect(deriveTxHz(parsed[0])).toBeNull();
    expect(parsed[0].offsetHz).toBe(0);
    expect(parsed[0].mode).toBe('FM');
  });

  it('rejects malformed quoting, unbounded rows and nonstandard tone modes', () => {
    expect(() => parseMemoryCsv('Name,Frequency\none,146.5,"broken')).toThrow(/column|quote|CSV/i);
    expect(() => parseMemoryCsv('Name,Frequency,Tone\none,146.5,DTCS')).toThrow(/tone|unsupported|bounded/i);
    expect(() => parseMemoryCsv('Name,Frequency\n' + Array.from({ length: 257 }, (_, i) => `C${i + 1},${100 + i}.0`).join('\n'))).toThrow(/256|limit/i);
  });

  it('rejects duplicate or conflicting header names rather than losing values', () => {
    expect(() => parseMemoryCsv('Location,location,Name,Frequency\n1,2,dupe,146.5')).toThrow(/duplicate|header|conflict/i);
    expect(() => parseMemoryCsv('Location,Name,Frequency,Extra,Extra\n1,a,146.5,x,y')).toThrow(/duplicate|header|conflict/i);
  });

  it('neutralizes spreadsheet formulas in free-text and imported columns', () => {
    const text = exportMemoryCsv([makeChannel({ comment: '=HYPERLINK("https://example.invalid","x")', extraCsv: { Power: '+2+2', TStep: '25' } })]);
    expect(text).toContain("'=HYPERLINK");
    expect(text).toContain("'+2+2");
  });

  it('does not pretend to be arbitrary CSV: malformed rows and unsupported modes fail closed', () => {
    expect(() => parseMemoryCsv('Name,Frequency\nlabel,146.5,unexpected')).toThrow(/row|column|width/i);
    expect(() => parseMemoryCsv('Name,Frequency\nlabel,146.5.4')).toThrow(/frequency/i);
    expect(() => parseMemoryCsv('Name,Frequency\nlabel,146.5,')).toThrow(/row|column|width/i);
  });
});
