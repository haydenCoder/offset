import { describe, expect, it } from 'vitest';
import { parseFrequencyHz } from './channels';

describe('frequency parsing', () => {
  it('converts supported decimal MHz strings to exact integer Hz', () => {
    expect(parseFrequencyHz('145.500000')).toBe(145500000);
    expect(parseFrequencyHz('433.500001')).toBe(433500001);
    expect(parseFrequencyHz('0.001')).toBe(1000);
    expect(parseFrequencyHz('3000')).toBe(3000000000);
  });

  it.each(['', '145.5MHz', '-145.5', '0', '3000.000001', '145.1234567', 'NaN', 'Infinity', '145.5e0'])('rejects malformed or out-of-range frequency %j', (value) => {
    expect(() => parseFrequencyHz(value)).toThrow(/Frequency/i);
  });
});
