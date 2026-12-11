import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { exportChannelBank, type ChannelBank } from './domain/bank';
import { normalizeChannel, type ChannelDraft } from './domain/channels';
import App from './App';

const KEY = 'offset.bank.v1';

function fixtureBank(): ChannelBank {
  const draft: ChannelDraft = { id: 'alpha', slot: 1, name: 'Memory A', rxMHz: '145.500000', duplex: '', offsetMHz: '0', toneMode: '', txToneHz: '', rxToneHz: '', mode: 'FM', comment: 'Example note', extraCsv: { Power: 'Low' } };
  const memory = normalizeChannel({ ...draft, id: 'alpha' });
  if (!memory.ok) throw new Error('Test fixture unexpectedly invalid');
  // Keep a fixed immutable ID for the persistence assertions.
  return { schema: 'offset.channel-bank', version: 1, name: 'Local plan', minimumHz: null, maximumHz: null, channels: [memory.value] };
}

function seed() { localStorage.setItem(KEY, exportChannelBank(fixtureBank())); }
async function addMemory() {
  fireEvent.click(screen.getByRole('button', { name: 'Add memory' }));
  fireEvent.change(screen.getByLabelText('Memory name'), { target: { value: 'Local, west' } });
  fireEvent.change(screen.getByLabelText('RX frequency (MHz)'), { target: { value: '145.500000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
}

afterEach(() => vi.restoreAllMocks());

describe('Offset memory workbench', () => {
  beforeEach(() => localStorage.clear());

  it('starts with a useful empty state instead of demo contacts', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Offset' })).toBeInTheDocument();
    expect(screen.getByText('There are no channel memories in this plan.')).toBeInTheDocument();
    expect(screen.getByText(/does not control a radio/i)).toBeInTheDocument();
  });

  it('loads a valid existing bank and keeps its identifier when edited', async () => {
    seed();
    render(<App />);
    expect(await screen.findByRole('cell', { name: /Memory A/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Memory A (slot 1)' }));
    fireEvent.change(screen.getByLabelText('Memory name'), { target: { value: 'Edited channel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      expect(saved.channels).toHaveLength(1);
      expect(saved.channels[0].id).toBe('alpha');
      expect(saved.channels[0].name).toBe('Edited channel');
    });
  });

  it('uses singular channel wording for a one-memory bank', () => {
    seed();
    render(<App />);
    expect(screen.getByText('1 CHANNEL SAVED LOCALLY')).toBeInTheDocument();
  });

  it('adds a valid memory with a standard tone and persists the complete bank', async () => {
    render(<App />);
    await addMemory();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Local, west (slot 1)' }));
    fireEvent.change(screen.getByLabelText('Tone mode'), { target: { value: 'Tone' } });
    fireEvent.change(screen.getByLabelText('Transmit CTCSS (Hz)'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(1);
      expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels[0].txToneHz).toBe(100);
    });
    expect(screen.getAllByText('Local, west').length).toBeGreaterThan(0);
  });

  it('focuses an invalid field and blocks a duplicate slot instead of overwriting', async () => {
    seed();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Add memory' }));
    fireEvent.change(screen.getByLabelText('Memory name'), { target: { value: 'Bad Memory' } });
    fireEvent.change(screen.getByLabelText('RX frequency (MHz)'), { target: { value: '-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/receive frequency/i);
    expect(document.activeElement).toBe(screen.getByLabelText('RX frequency (MHz)'));
    fireEvent.change(screen.getByLabelText('RX frequency (MHz)'), { target: { value: '146.960000' } });
    fireEvent.change(screen.getByLabelText('Memory slot'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Memory slot 1 is already in use.');
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(1);
  });

  it('supports N for a new memory and Escape without saving it', async () => {
    render(<App />);
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(await screen.findByLabelText('Memory name')).toBe(document.activeElement as HTMLElement);
    fireEvent.keyDown(screen.getByLabelText('Memory name'), { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Save memory' })).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{"channels":[]}').channels).toHaveLength(0);
  });

  it('filters the saved bank without deleting nonmatching memories', () => {
    seed();
    render(<App />);
    fireEvent.change(screen.getByLabelText('Search memories'), { target: { value: 'does-not-match' } });
    expect(screen.getByText('No memories match this search.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(1);
  });

  it('requires confirmation before clearing and can keep the bank', async () => {
    seed();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset bank' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep bank' }));
    expect(screen.getByRole('cell', { name: /Memory A/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset bank' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset all memories' }));
    expect(await screen.findByText('There are no channel memories in this plan.')).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(0));
  });

  it('stops a stale tab from overwriting a bank saved in another tab', async () => {
    seed();
    render(<App />);
    const newest = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    newest.name = 'Saved by the first tab';
    localStorage.setItem(KEY, JSON.stringify(newest));
    fireEvent.change(screen.getByLabelText('Bank name'), { target: { value: 'Attempt from stale tab' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save plan settings' }));
    expect(await screen.findByRole('heading', { name: 'Another tab changed this bank' })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').name).toBe('Saved by the first tab');
    expect(screen.queryByRole('button', { name: 'Add memory' })).toBeNull();
  });

  it('reports a storage event and keeps the newer saved bank when exporting the stale tab copy', async () => {
    seed();
    render(<App />);
    const older = localStorage.getItem(KEY) ?? '';
    const newer = JSON.parse(older);
    newer.name = 'Newer bank from the other tab';
    const newerText = JSON.stringify(newer);
    localStorage.setItem(KEY, newerText);
    const created: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
      if (!(blob instanceof Blob)) throw new TypeError('Expected a Blob');
      created.push(blob);
      return 'blob:stale-copy';
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent(window, new StorageEvent('storage', {
      key: KEY, oldValue: older, newValue: newerText, storageArea: localStorage,
    }));
    expect(await screen.findByRole('heading', { name: 'Another tab changed this bank' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export this tab’s JSON copy' }));
    expect(created).toHaveLength(1);
    const payload = JSON.parse(await created[0].text());
    expect(payload.channels[0]).toMatchObject({ id: 'alpha', slot: 1, name: 'Memory A' });
    expect(localStorage.getItem(KEY)).toBe(newerText);
  });

  it('shows a storage failure instead of pretending every save persisted', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Quota full', 'QuotaExceededError'); });
    render(<App />);
    await addMemory();
    expect(screen.getByText(/saved only for this session/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /export JSON backup/i })).toBeInTheDocument();
  });

  it('protects unreadable stored JSON instead of silently replacing it', () => {
    localStorage.setItem(KEY, '{broken-json');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Stored bank needs attention' })).toBeInTheDocument();
    expect(localStorage.getItem(KEY)).toBe('{broken-json');
    expect(screen.getByRole('button', { name: /download unreadable backup/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace stored bank' })).toBeDisabled();
  });

  it('creates a real CSV download payload and a named JSON backup', async () => {
    seed();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn((blob: Blob) => { created.push(blob); return 'blob:test'; }) });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const filenames: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) { filenames.push(this.download); });
    try {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
      fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
      fireEvent.click(screen.getByRole('button', { name: 'Export JSON backup' }));
      expect(filenames).toEqual(['Local-plan-chirp.csv', 'Local-plan-backup.json']);
      expect(created).toHaveLength(2);
      expect(created[1].type).toBe('application/json;charset=utf-8');
      expect(await created[0].text()).toContain('145.500000');
      expect(await created[1].text()).toContain('"id": "alpha"');
    } finally {
      if (originalCreate) Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate });
      else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
      if (originalRevoke) Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevoke });
      else delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
    }
  });

  it('previews and restores a JSON backup after deletion with the original ID and slot', async () => {
    seed();
    const backup = localStorage.getItem(KEY) ?? '';
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Memory A (slot 1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete memory' }));
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    const file = new File([backup], 'saved.json', { type: 'application/json' });
    Object.defineProperty(file, 'arrayBuffer', { value: () => new Blob([backup]).arrayBuffer() });
    fireEvent.change(screen.getByLabelText('Offset JSON backup'), { target: { files: [file] } });
    const button = await screen.findByRole('button', { name: 'Import 1 new memory' });
    fireEvent.click(button);
    expect(await screen.findByRole('cell', { name: /Memory A/ })).toBeInTheDocument();
    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      expect(saved.channels).toHaveLength(1);
      expect(saved.channels[0]).toMatchObject({ id: 'alpha', slot: 1 });
    });
  });

  it('rejects a non-JSON backup without changing the current bank', async () => {
    seed();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    const file = new File(['not json'], 'wrong.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Offset JSON backup'), { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/json/i);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('saves a named checkpoint across reload and restores exact IDs after confirmation', async () => {
    seed();
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    fireEvent.change(screen.getByLabelText('Checkpoint name'), { target: { value: 'Before editing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint' }));
    const archive = JSON.parse(localStorage.getItem('offset.checkpoints.v1') ?? '{}');
    expect(archive.checkpoints[0].name).toBe('Before editing');
    expect(archive.checkpoints[0].bank.channels[0]).toMatchObject({ id: 'alpha', slot: 1, name: 'Memory A' });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').name).toBe('Local plan');
    first.unmount();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Memory A (slot 1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete memory' }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(0));
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    expect(screen.getByText('Before editing')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load checkpoint Before editing' }));
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Load this checkpoint' }));
    expect(await screen.findByRole('cell', { name: /Memory A/ })).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels[0]).toMatchObject({ id: 'alpha', slot: 1, name: 'Memory A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete checkpoint Before editing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete checkpoint' }));
    expect(JSON.parse(localStorage.getItem('offset.checkpoints.v1') ?? '{}').checkpoints).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels[0].id).toBe('alpha');
  });

  it('blocks a stale checkpoint write without replacing the other tab archive', async () => {
    seed();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    const otherText = JSON.stringify({ schema: 'offset.checkpoints', version: 1, checkpoints: [] });
    localStorage.setItem('offset.checkpoints.v1', otherText);
    fireEvent.change(screen.getByLabelText('Checkpoint name'), { target: { value: 'Stale tab checkpoint' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint' }));
    expect(await screen.findByText(/Another tab changed checkpoints/)).toBeInTheDocument();
    expect(localStorage.getItem('offset.checkpoints.v1')).toBe(otherText);
    expect(screen.getByRole('button', { name: 'Save checkpoint' })).toBeDisabled();
    expect(screen.getByLabelText('Checkpoint name')).toHaveValue('Stale tab checkpoint');
  });

  it('preserves unreadable checkpoint data until deliberate isolated recovery', () => {
    seed();
    localStorage.setItem('offset.checkpoints.v1', '{broken-checkpoints');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Unreadable checkpoint data has not been overwritten');
    expect(localStorage.getItem('offset.checkpoints.v1')).toBe('{broken-checkpoints');
    expect(screen.getByRole('button', { name: 'Save checkpoint' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Replace unreadable checkpoints' }));
    expect(localStorage.getItem('offset.checkpoints.v1')).toBe('{broken-checkpoints');
    fireEvent.click(screen.getByRole('button', { name: 'Replace checkpoint data' }));
    expect(JSON.parse(localStorage.getItem('offset.checkpoints.v1') ?? '{}').checkpoints).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').channels[0].id).toBe('alpha');
  });

  it('keeps existing checkpoints and the bank intact when checkpoint writes fail', async () => {
    seed();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    fireEvent.change(screen.getByLabelText('Checkpoint name'), { target: { value: 'Before editing' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint' }));
    const archiveBeforeFailure = localStorage.getItem('offset.checkpoints.v1');
    const bankBeforeFailure = localStorage.getItem(KEY);
    const originalWrite = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(this: Storage, key: string, value: string) {
      if (key === 'offset.checkpoints.v1') throw new Error('Checkpoint quota for tests');
      return originalWrite.call(this, key, value);
    });
    fireEvent.change(screen.getByLabelText('Checkpoint name'), { target: { value: 'Failed new checkpoint' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Checkpoint quota for tests');
    expect(localStorage.getItem('offset.checkpoints.v1')).toBe(archiveBeforeFailure);
    expect(localStorage.getItem(KEY)).toBe(bankBeforeFailure);
    expect(screen.getByLabelText('Checkpoint name')).toHaveValue('Failed new checkpoint');

    fireEvent.click(screen.getByRole('button', { name: 'Delete checkpoint Before editing' }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete checkpoint' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Checkpoint quota for tests');
    expect(localStorage.getItem('offset.checkpoints.v1')).toBe(archiveBeforeFailure);
    expect(localStorage.getItem(KEY)).toBe(bankBeforeFailure);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep checkpoint' }));
    expect(screen.getByText('Before editing')).toBeInTheDocument();
  });

  it('preserves unreadable checkpoint bytes and bank bytes when isolated recovery fails', () => {
    seed();
    localStorage.setItem('offset.checkpoints.v1', '{broken-checkpoints');
    const bankBeforeFailure = localStorage.getItem(KEY);
    const originalWrite = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(this: Storage, key: string, value: string) {
      if (key === 'offset.checkpoints.v1') throw new Error('Checkpoint quota for tests');
      return originalWrite.call(this, key, value);
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Files & backup' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace unreadable checkpoints' }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace checkpoint data' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Checkpoint quota for tests');
    expect(localStorage.getItem('offset.checkpoints.v1')).toBe('{broken-checkpoints');
    expect(localStorage.getItem(KEY)).toBe(bankBeforeFailure);
    expect(screen.getByRole('button', { name: 'Save checkpoint' })).toBeDisabled();
  });

  it('has no automated semantic accessibility violations on the populated workspace', async () => {
    seed();
    const { container } = render(<App />);
    const axe = await import('axe-core');
    const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(result.violations).toEqual([]);
  });
});
