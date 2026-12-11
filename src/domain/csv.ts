import { MAX_CHANNELS, formatMHz, normalizeChannel, type Channel, type ChannelDraft } from './channels';

const baseHeaders = ['Location', 'Name', 'Frequency', 'Duplex', 'Offset', 'Tone', 'rToneFreq', 'cToneFreq', 'DtcsCode', 'DtcsPolarity', 'RxDtcsCode', 'CrossMode', 'Mode', 'TStep', 'Skip', 'Power', 'Comment', 'URCALL', 'RPT1CALL', 'RPT2CALL', 'DVCODE'];
const knownHeaderNames = new Set(baseHeaders.map(name => name.toLowerCase()));
const fieldNames: Record<string, string> = {
  loc: 'Location', location: 'Location', name: 'Name', frequency: 'Frequency',
  duplex: 'Duplex', offset: 'Offset', tone: 'Tone', rtonefreq: 'rToneFreq',
  ctonefreq: 'cToneFreq', mode: 'Mode', comment: 'Comment',
};

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let justClosedQuote = false;
  const finishField = () => { row.push(field); field = ''; justClosedQuote = false; };
  const finishRow = () => { finishField(); rows.push(row); row = []; };

  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (quoted) {
      if (character === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else { quoted = false; justClosedQuote = true; }
      } else { field += character; }
      continue;
    }
    if (character === '"') {
      if (field || justClosedQuote) throw new TypeError('CSV quotes must enclose the entire field.');
      quoted = true;
    } else if (justClosedQuote && character !== ',' && character !== '\r' && character !== '\n') {
      throw new TypeError('Unexpected content after a closing CSV quote.');
    } else if (character === ',') {
      finishField();
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && text[i + 1] === '\n') i += 1;
      finishRow();
    } else { field += character; }
  }
  if (quoted) throw new TypeError('Unterminated quoted CSV field.');
  finishRow();
  return rows.filter(row => row.some(value => value.trim() !== ''));
}

function csvCell(value: string, protectFormula = false): string {
  const protectedValue = protectFormula && /^\s*[=+\-@]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(protectedValue) ? '"' + protectedValue.replaceAll('"', '""') + '"' : protectedValue;
}

export function exportMemoryCsv(channels: Channel[]): string {
  const collected = new Map<string, string>();
  for (const channel of channels) {
    for (const header of Object.keys(channel.extraCsv)) {
      const normalized = header.toLowerCase();
      const existing = collected.get(normalized);
      if (existing !== undefined && existing !== header) {
        throw new TypeError(`CSV column names conflict when compared without case: ${existing} and ${header}. Nothing was exported; use a JSON backup or rename the column.`);
      }
      if (existing === undefined) collected.set(normalized, header);
    }
  }
  const extraHeaders = [...collected.values()]
    .filter(header => !knownHeaderNames.has(header.toLowerCase()))
    .sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const headers = [...baseHeaders, ...extraHeaders];
  const rows = channels.map(channel => {
    const values: Record<string, string> = {
      Location: String(channel.slot),
      Name: channel.name,
      Frequency: formatMHz(channel.rxHz),
      Duplex: channel.duplex,
      Offset: formatMHz(channel.offsetHz),
      Tone: channel.toneMode,
      rToneFreq: channel.txToneHz.toFixed(1),
      cToneFreq: channel.rxToneHz.toFixed(1),
      Mode: channel.mode,
      Comment: channel.comment,
    };
    const extraValues = new Map(Object.entries(channel.extraCsv).map(([key, value]) => [key.toLowerCase(), value]));
    return headers.map(header => csvCell(values[header] ?? extraValues.get(header.toLowerCase()) ?? '', header === 'Comment' || !Object.hasOwn(values, header))).join(',');
  });
  return headers.map(value => csvCell(value)).join(',') + '\r\n' + rows.map(row => row + '\r\n').join('');
}

export function parseMemoryCsv(text: string): Channel[] {
  if (new TextEncoder().encode(text).length > 256 * 1024) throw new RangeError('CSV files are limited to 256 KiB.');
  const rows = parseCsvRows(text);
  if (!rows.length) throw new TypeError('The CSV has no header row.');
  const rawHeaders = rows[0].map((value, index) => index === 0 ? value.replace(/^\ufeff/, '') : value);
  if (rawHeaders.length > 64) throw new RangeError('The bounded profile supports at most 64 columns.');
  const headers = rawHeaders.map(value => value.trim());
  const seen = new Set<string>();
  for (const header of headers) {
    const normalized = header.toLowerCase();
    if (!/^[A-Za-z][A-Za-z0-9_ -]{0,39}$/.test(header) || ['__proto__', 'prototype', 'constructor'].includes(normalized)) {
      throw new TypeError('A CSV header has an empty, unsafe or unsupported name.');
    }
    if (seen.has(normalized)) throw new TypeError('Duplicate or conflicting CSV header names.');
    seen.add(normalized);
  }
  const hasName = headers.some(value => value.toLowerCase() === 'name');
  const hasFrequency = headers.some(value => value.toLowerCase() === 'frequency');
  if (!hasName || !hasFrequency) throw new TypeError('The CSV needs Name and Frequency columns.');
  if (rows.length - 1 > MAX_CHANNELS) throw new RangeError(`A bank is limited to ${MAX_CHANNELS} channels.`);

  const results = rows.slice(1).map((row, index) => {
    if (row.length !== headers.length) throw new TypeError(`Channel record ${index + 1} has the wrong number of columns.`);
    const values = new Map<string, string>();
    const extras: Record<string, unknown> = Object.create(null);
    row.forEach((cell, column) => {
      const original = headers[column];
      const lower = original.toLowerCase();
      if (Object.hasOwn(fieldNames, lower)) values.set(fieldNames[lower], cell);
      else extras[original] = cell;
    });
    const draft: ChannelDraft = {
      slot: Number(values.get('Location')?.trim() || index + 1),
      name: values.get('Name') || '',
      rxMHz: values.get('Frequency') || '',
      duplex: values.get('Duplex')?.trim() || '',
      offsetMHz: values.get('Offset') || '',
      toneMode: values.get('Tone')?.trim() || '',
      txToneHz: values.get('rToneFreq') || '',
      rxToneHz: values.get('cToneFreq') || '',
      mode: values.get('Mode') || '',
      comment: values.get('Comment') || '',
      extraCsv: extras,
    };
    const normalized = normalizeChannel(draft);
    if (!normalized.ok) throw new TypeError(`Channel record ${index + 1}: ${Object.values(normalized.errors).join('; ')}`);
    return normalized.value;
  });
  if (results.length > MAX_CHANNELS) throw new RangeError(`A bank is limited to ${MAX_CHANNELS} channels.`);
  const slots = new Set<number>();
  for (const channel of results) {
    if (slots.has(channel.slot)) throw new TypeError(`Duplicate memory slot ${channel.slot} in the CSV.`);
    slots.add(channel.slot);
  }
  return results;
}
