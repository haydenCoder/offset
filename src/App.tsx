import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type SetStateAction } from 'react';
import { ChannelEditor } from './components/ChannelEditor';
import { CheckpointPanel } from './components/CheckpointPanel';
import { FrequencyDiagram } from './components/FrequencyDiagram';
import { deleteChannel, exportChannelBank, mergeChannelBanks, moveChannel, parseChannelBank, upsertChannel, type ChannelBank, type MergeResult } from './domain/bank';
import { deriveTxHz, formatMHz, MAX_CHANNELS, normalizeChannel, parseFrequencyHz, type Channel, type ChannelDraft, type ChannelErrors } from './domain/channels';
import { exportMemoryCsv, parseMemoryCsv } from './domain/csv';
import { downloadText, readTextFile } from './files';
import { addCheckpoint, CHECKPOINTS_KEY, deleteCheckpoint, emptyCheckpointStore, exportCheckpointStore, parseCheckpointStore, restoreCheckpoint, type ChannelCheckpoint, type CheckpointStore } from './domain/checkpoints';

const STORAGE_KEY = 'offset.bank.v1';

type View = 'channels' | 'files';
type FileKind = 'csv' | 'json';
type PendingConfirmation = { kind: 'reset' } | { kind: 'delete'; channel: Channel } | { kind: 'checkpoint-restore' | 'checkpoint-delete'; checkpoint: ChannelCheckpoint } | { kind: 'replace-checkpoints' };
type ImportPreview = { incoming: ChannelBank; merge: MergeResult; snapshot: string; filename: string; kind: FileKind };

function emptyBank(name = 'My memory plan'): ChannelBank {
  return { schema: 'offset.channel-bank', version: 1, name, minimumHz: null, maximumHz: null, channels: [] };
}

function loadBank() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bank: emptyBank(), corruptText: null, warning: '' };
    try { return { bank: parseChannelBank(raw), corruptText: null, warning: '' }; }
    catch { return { bank: emptyBank(), corruptText: raw, warning: 'Your stored plan needs attention. Its text has not been overwritten.' }; }
  } catch { return { bank: emptyBank(), corruptText: null, warning: 'Browser storage is unavailable. Changes are saved only for this session; export a backup.' }; }
}

function storedBankText(): { value: string | null; available: boolean } {
  try { return { value: localStorage.getItem(STORAGE_KEY), available: true }; }
  catch { return { value: null, available: false }; }
}

function draftFrom(channel: Channel): ChannelDraft {
  return { ...channel, rxMHz: formatMHz(channel.rxHz), offsetMHz: formatMHz(channel.offsetHz), txToneHz: String(channel.txToneHz), rxToneHz: String(channel.rxToneHz), slot: String(channel.slot), extraCsv: { ...channel.extraCsv } };
}

function blankDraft(bank: ChannelBank): ChannelDraft {
  const occupied = new Set(bank.channels.map(channel => channel.slot));
  let slot = 1;
  while (occupied.has(slot) && slot < MAX_CHANNELS) slot += 1;
  return { slot, name: '', rxMHz: '', duplex: '', offsetMHz: '', toneMode: '', txToneHz: '88.5', rxToneHz: '88.5', mode: 'FM', comment: '', extraCsv: {} };
}

function fileStem(value: string): string {
  const result = value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').trim().replace(/\s+/g, '-').slice(0, 64);
  return result || 'offset';
}

function toneLabel(channel: Channel): string {
  if (channel.toneMode === '') return 'No tone';
  if (channel.toneMode === 'Tone') return `${channel.txToneHz.toFixed(1)} Hz Tone`;
  return `TX ${channel.txToneHz.toFixed(1)} / RX ${channel.rxToneHz.toFixed(1)} Hz`;
}

function loadCheckpointState() {
  try {
    const raw = localStorage.getItem(CHECKPOINTS_KEY);
    if (raw === null) return { store: emptyCheckpointStore(), raw, corruptText: null as string | null, warning: '', blocked: false };
    try { return { store: parseCheckpointStore(raw), raw, corruptText: null as string | null, warning: '', blocked: false }; }
    catch (error) { return { store: emptyCheckpointStore(), raw, corruptText: raw, warning: error instanceof Error ? error.message : 'Saved checkpoints could not be read.', blocked: true }; }
  } catch {
    return { store: emptyCheckpointStore(), raw: null as string | null, corruptText: null as string | null, warning: 'Checkpoint storage is unavailable. Existing data was not changed.', blocked: true };
  }
}

export default function App() {
  const [initial] = useState(loadBank);
  const [checkpointInitial] = useState(loadCheckpointState);
  const [bank, setBankState] = useState(initial.bank);
  const [corruptText, setCorruptText] = useState(initial.corruptText);
  const [tabConflict, setTabConflict] = useState(false);
  const [warning, setWarning] = useState(initial.warning);
  const [view, setView] = useState<View>('channels');
  const [draft, setDraft] = useState<ChannelDraft | null>(null);
  const [formErrors, setFormErrors] = useState<ChannelErrors>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [planNameDraft, setPlanNameDraft] = useState(initial.bank.name);
  const [minimumDraft, setMinimumDraft] = useState('');
  const [maximumDraft, setMaximumDraft] = useState('');
  const [planError, setPlanError] = useState('');
  const [fileMessage, setFileMessage] = useState('');
  const [fileError, setFileError] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [replaceAcknowledged, setReplaceAcknowledged] = useState(false);
  const bankReference = useRef(bank);
  const savedTextReference = useRef(storedBankText().value);
  const [checkpoints, setCheckpoints] = useState<CheckpointStore>(checkpointInitial.store);
  const checkpointReference = useRef(checkpointInitial.store);
  const checkpointTextReference = useRef(checkpointInitial.raw);
  const [checkpointWarning, setCheckpointWarning] = useState(checkpointInitial.warning);
  const [checkpointBlocked, setCheckpointBlocked] = useState(checkpointInitial.blocked);
  const [checkpointCorruptText, setCheckpointCorruptText] = useState(checkpointInitial.corruptText);
  const readSequence = useRef(0);
  bankReference.current = bank;

  function setBank(action: SetStateAction<ChannelBank>): boolean {
    const candidate = typeof action === 'function' ? action(bankReference.current) : action;
    try { exportChannelBank(candidate); }
    catch (error) {
      setWarning(error instanceof Error ? error.message : 'The change could not be saved.');
      return false;
    }
    const stored = storedBankText();
    if (stored.available && savedTextReference.current !== stored.value) {
      setTabConflict(true);
      return false;
    }
    bankReference.current = candidate;
    setBankState(candidate);
    return true;
  }

  function persistCheckpoints(next: CheckpointStore): boolean {
    try {
      if (localStorage.getItem(CHECKPOINTS_KEY) !== checkpointTextReference.current) {
        setCheckpointBlocked(true);
        setCheckpointWarning('Another tab changed checkpoints. Reload before saving or deleting them.');
        return false;
      }
      const raw = exportCheckpointStore(next);
      localStorage.setItem(CHECKPOINTS_KEY, raw);
      checkpointTextReference.current = raw;
      checkpointReference.current = next;
      setCheckpoints(next);
      setCheckpointWarning('');
      return true;
    } catch (error) {
      setCheckpointWarning(error instanceof Error ? error.message : 'Checkpoints could not be saved. Existing data was left unchanged.');
      return false;
    }
  }

  function saveCheckpoint(name: string): boolean {
    try {
      const next = addCheckpoint(checkpointReference.current, name, bankReference.current, crypto.randomUUID(), new Date().toISOString());
      const saved = persistCheckpoints(next);
      if (saved) setFileMessage(`Checkpoint “${name.trim()}” saved locally. The working bank was not replaced.`);
      return saved;
    } catch (error) {
      setCheckpointWarning(error instanceof Error ? error.message : 'The checkpoint could not be saved.');
      return false;
    }
  }

  function exportCheckpoints() {
    try {
      downloadText('offset-checkpoints.json', exportCheckpointStore(checkpointReference.current), 'application/json;charset=utf-8');
      setFileError('');
      setFileMessage('Checkpoint archive download started. It contains local bank snapshots, not radio settings uploaded to a device.');
    } catch (error) { setFileError(error instanceof Error ? error.message : 'Could not export checkpoints.'); }
  }

  useEffect(() => {
    if (corruptText !== null) return;
    const stored = storedBankText();
    if (stored.available && savedTextReference.current !== stored.value) {
      setTabConflict(true);
      return;
    }
    try {
      const serialized = exportChannelBank(bank);
      localStorage.setItem(STORAGE_KEY, serialized);
      savedTextReference.current = serialized;
      setWarning('');
    } catch { setWarning('This change is saved only for this session. Export a JSON backup before closing the browser.'); }
  }, [bank, corruptText]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return;
      if (event.key === STORAGE_KEY && event.newValue !== savedTextReference.current) setTabConflict(true);
      if (event.key === null && savedTextReference.current !== null) setTabConflict(true);
      if ((event.key === CHECKPOINTS_KEY || event.key === null) && event.newValue !== checkpointTextReference.current) {
        setCheckpointBlocked(true);
        setCheckpointWarning('Another tab changed checkpoints. Reload before saving or deleting them.');
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => { setPlanNameDraft(bank.name); }, [bank.name]);
  useEffect(() => { setMinimumDraft(bank.minimumHz === null ? '' : formatMHz(bank.minimumHz)); }, [bank.minimumHz]);
  useEffect(() => { setMaximumDraft(bank.maximumHz === null ? '' : formatMHz(bank.maximumHz)); }, [bank.maximumHz]);

  useEffect(() => {
    if (!import.meta.env.PROD || !navigator.serviceWorker) return;
    let active = true;
    navigator.serviceWorker.register('./sw.js').catch(() => { if (active) setWarning('Offline caching is unavailable in this browser. Keep a JSON backup of your work.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => () => { readSequence.current += 1; }, []);

  function openEditor(channel: Channel | null) {
    setDraft(channel ? draftFrom(channel) : blankDraft(bank));
    setFormErrors({});
  }

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (pending) { setPending(null); return; }
        if (draft) { setDraft(null); setFormErrors({}); return; }
        if (preview) { setPreview(null); return; }
      }
      const element = event.target as HTMLElement | null;
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement || element?.isContentEditable) return;
      if (view === 'channels' && event.key.toLowerCase() === 'n' && !pending && !draft && !event.ctrlKey && !event.metaKey && !event.altKey) openEditor(null);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  });

  const sortedChannels = [...bank.channels].sort((a, b) => a.slot - b.slot);
  const filteredChannels = sortedChannels.filter(channel => `${channel.slot} ${channel.name} ${channel.comment}`.toLowerCase().includes(search.trim().toLowerCase()));
  const selectedChannel = bank.channels.find(channel => channel.id === selectedId) ?? sortedChannels[0] ?? null;

  function saveMemory() {
    if (!draft) return;
    const normalized = normalizeChannel(draft);
    if (!normalized.ok) {
      setFormErrors(normalized.errors);
      const firstField = Object.keys(normalized.errors)[0];
      if (firstField !== 'txHz') document.querySelector<HTMLElement>(`[name="${firstField}"]`)?.focus();
      return;
    }
    const result = upsertChannel(bank, normalized.value);
    if (!result.ok) { setFormErrors(result.errors); return; }
    if (!setBank(result.value)) return;
    setSelectedId(normalized.value.id);
    setDraft(null);
    setFormErrors({});
  }

  function confirmAction() {
    if (!pending) return;
    if (pending.kind === 'reset') {
      if (!setBank(current => ({ ...current, channels: [] }))) return;
      setDraft(null);
      setSelectedId(null);
    } else if (pending.kind === 'delete') {
      if (!setBank(current => deleteChannel(current, pending.channel.id))) return;
      if (selectedId === pending.channel.id) setSelectedId(null);
    } else if (pending.kind === 'checkpoint-restore' && pending.checkpoint) {
      const restored = restoreCheckpoint(checkpointReference.current, pending.checkpoint.id);
      if (!restored) { setCheckpointWarning('That checkpoint no longer exists. The working bank was not changed.'); setPending(null); return; }
      if (!setBank(restored)) return;
      setDraft(null);
      setSelectedId(null);
      setSearch('');
      setFileMessage(`Loaded checkpoint “${pending.checkpoint.name}”. The checkpoint itself remains saved.`);
      setView('channels');
    } else if (pending.kind === 'checkpoint-delete' && pending.checkpoint) {
      if (!persistCheckpoints(deleteCheckpoint(checkpointReference.current, pending.checkpoint.id))) return;
      setFileMessage(`Deleted checkpoint “${pending.checkpoint.name}”. The working bank was not changed.`);
    } else if (pending.kind === 'replace-checkpoints') {
      if (!persistCheckpoints(emptyCheckpointStore())) return;
      setCheckpointCorruptText(null);
      setCheckpointBlocked(false);
      setFileMessage('The unreadable checkpoint archive was replaced after confirmation. Your working bank was not changed.');
    }
    setPending(null);
  }

  function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPlanError('');
    const name = planNameDraft.trim();
    if (!name || new TextEncoder().encode(name).length > 80 || /[\u0000-\u001F]/.test(name)) { setPlanError('Use a nonempty plan name of at most 80 UTF-8 bytes.'); return; }
    let minimumHz: number | null = null;
    let maximumHz: number | null = null;
    if (minimumDraft.trim() || maximumDraft.trim()) {
      if (!minimumDraft.trim() || !maximumDraft.trim()) { setPlanError('Enter both plan frequency bounds, or clear both.'); return; }
      try {
        minimumHz = parseFrequencyHz(minimumDraft);
        maximumHz = parseFrequencyHz(maximumDraft);
      } catch { setPlanError('Bounds must be frequency values between 0.001 and 3000 MHz.'); return; }
      if (maximumHz < minimumHz) { setPlanError('Put the lower plan bound before the higher bound.'); return; }
    }
    setBank(current => ({ ...current, name, minimumHz, maximumHz }));
  }

  function exportCsv() {
    try {
      const filename = `${fileStem(bank.name)}-chirp.csv`;
      downloadText(filename, exportMemoryCsv(bank.channels), 'text/csv;charset=utf-8');
      setFileError(''); setFileMessage(`CSV download started: ${filename}`);
    } catch (error) { setFileError(error instanceof Error ? error.message : 'Could not create the CSV download.'); }
  }

  function exportJson() {
    try {
      const filename = `${fileStem(bank.name)}-backup.json`;
      downloadText(filename, exportChannelBank(bank), 'application/json;charset=utf-8');
      setFileError(''); setFileMessage(`JSON backup download started: ${filename}`);
    } catch (error) { setFileError(error instanceof Error ? error.message : 'Could not create the backup download.'); }
  }

  async function chooseFile(kind: FileKind, event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const sequence = ++readSequence.current;
    setFileBusy(true); setFileMessage(`Reading ${file.name}`); setFileError(''); setPreview(null);
    try {
      const extension = kind === 'json' ? '.json' : '.csv';
      const text = await readTextFile(file, kind === 'json' ? 1024 * 1024 : 256 * 1024, extension);
      if (sequence !== readSequence.current) return;
      const snapshot = bankReference.current;
      const incoming = kind === 'json' ? parseChannelBank(text.replace(/^\ufeff/, '')) : { ...snapshot, channels: parseMemoryCsv(text) };
      const merge = mergeChannelBanks(snapshot, incoming);
      setPreview({ incoming, merge, snapshot: exportChannelBank(snapshot), filename: file.name, kind });
      setFileMessage('Review the proposed changes before importing.');
    } catch (error) {
      if (sequence === readSequence.current) setFileError(error instanceof Error ? error.message : 'The file could not be read.');
    } finally {
      if (sequence === readSequence.current) setFileBusy(false);
    }
  }

  function commitImport() {
    if (!preview) return;
    if (exportChannelBank(bankReference.current) !== preview.snapshot) {
      setFileError('The plan changed while this file was open. Select the file again for a fresh preview.');
      setPreview(null);
      return;
    }
    if (preview.merge.added.length === 0) return;
    if (!setBank(preview.merge.bank)) return;
    setSelectedId(preview.merge.added[preview.merge.added.length - 1].id);
    setFileMessage(`Imported ${preview.merge.added.length} ${preview.merge.added.length === 1 ? 'memory' : 'memories'}; existing records were kept.`);
    setPreview(null);
    setView('channels');
  }

  function outsidePlan(channel: Channel): boolean {
    const txHz = deriveTxHz(channel);
    return [channel.rxHz, txHz].some(hz => hz !== null && ((bank.minimumHz !== null && hz < bank.minimumHz) || (bank.maximumHz !== null && hz > bank.maximumHz)));
  }

  const fileWorkbench = view === 'files' && (
    <div className="file-workbench">
      <div className="workspace-heading"><div><p className="eyebrow">FILES / LOCAL ONLY</p><h2>Files and backup</h2></div><span>NO UPLOAD</span></div>
      <p className="plain-intro">Files stay on your device until you deliberately move them. Imported rows are previewed before they can change your bank.</p>
      <section className="file-panel" aria-labelledby="csv-title">
        <div className="panel-title"><div><h3 id="csv-title">CHIRP-style CSV</h3><p>Receive-frequency, duplex, CTCSS and ordinary analog-mode fields.</p></div><button type="button" className="button button--small" onClick={exportCsv} disabled={bank.channels.length === 0}>Export CSV</button></div>
        <div className="format-note">Supported: Tone, TSQL, FM, NFM, AM and bounded unknown-column preservation. DTCS and Cross are rejected, not approximated. With no tone, 88.5 Hz is only a neutral placeholder.</div>
        <label className="file-input-label">CHIRP-style CSV file<input type="file" name="csv-file" aria-label="CHIRP-style CSV file" accept=".csv,text/csv" disabled={fileBusy} onChange={event => { void chooseFile('csv', event); }} /></label>
        <p className="field-help">UTF-8 CSV · 256 KiB maximum · up to 256 memories. CSV imports receive new internal IDs; slots and other useful columns remain with the record.</p>
      </section>
      <section className="file-panel" aria-labelledby="backup-title">
        <div className="panel-title"><div><h3 id="backup-title">Versioned JSON backup</h3><p>Preserve IDs, slots, tones, plan bounds and imported extra fields.</p></div><button type="button" className="button button--small" onClick={exportJson}>Export JSON backup</button></div>
        <label className="file-input-label">Offset JSON backup<input type="file" name="backup-file" aria-label="Offset JSON backup" accept=".json,application/json" disabled={fileBusy} onChange={event => { void chooseFile('json', event); }} /></label>
        <p className="field-help">Merging does not overwrite existing memories. Existing plan name and bounds stay unchanged. Conflicting slots are offered the next free slot for your review.</p>
      </section>
      <CheckpointPanel
        store={checkpoints}
        blocked={checkpointBlocked}
        warning={checkpointWarning}
        corruptText={checkpointCorruptText}
        onSave={saveCheckpoint}
        onLoad={checkpoint => setPending({ kind: 'checkpoint-restore', checkpoint })}
        onDelete={checkpoint => setPending({ kind: 'checkpoint-delete', checkpoint })}
        onExport={exportCheckpoints}
        onExportUnreadable={() => { if (checkpointCorruptText !== null) downloadText('offset-unreadable-checkpoints.json', checkpointCorruptText, 'application/json;charset=utf-8'); }}
        onReplaceUnreadable={() => setPending({ kind: 'replace-checkpoints' })}
      />
      {fileMessage && <p className="status-line" role="status">{fileMessage}</p>}
      {preview && <section className="import-preview" aria-label="Import preview">
        <div><p className="eyebrow">{preview.kind.toUpperCase()} PREVIEW</p><h3>{preview.filename}</h3></div>
        <p><strong>{preview.merge.added.length} new {preview.merge.added.length === 1 ? 'memory' : 'memories'}</strong> · {preview.merge.skipped.length} identical · {preview.merge.relocated.length} slot {preview.merge.relocated.length === 1 ? 'change' : 'changes'}</p>
        {preview.merge.relocated.length > 0 && <ul>{preview.merge.relocated.map(item => <li key={item.id}>{item.id}: slot {item.fromSlot} → {item.toSlot} so the existing slot remains untouched.</li>)}</ul>}
        {preview.merge.added.length === 0 && <p>Nothing new to import. Your current bank would stay unchanged.</p>}
        <div className="button-row"><button className="button button--primary" type="button" onClick={commitImport} disabled={preview.merge.added.length === 0}>Import {preview.merge.added.length} new {preview.merge.added.length === 1 ? 'memory' : 'memories'}</button><button className="button button--quiet" type="button" onClick={() => setPreview(null)}>Discard preview</button></div>
      </section>}
    </div>
  );

  return (
    <>
      <header className="app-header"><div className="brand"><span className="brand-bars" aria-hidden="true">▥</span><div><h1>Offset</h1><p>CHANNEL-MEMORY PLANNER</p></div></div><div className="local-readout"><span className="local-dot" /> LOCAL PLANNER<span className="header-count">{bank.channels.length} {bank.channels.length === 1 ? 'memory' : 'memories'}</span></div></header>
      {warning && <div className="storage-warning" role="status">{warning}<button className="button button--small" type="button" onClick={exportJson}>Export JSON backup</button></div>}
      {tabConflict ? (
        <main className="recovery-panel" role="alert"><p className="eyebrow">LOCAL STORAGE CONFLICT</p><h2>Another tab changed this bank</h2><p>Offset stopped this tab from overwriting the newer stored bank. Export this tab’s current bank as a JSON copy or reload the newer saved bank before editing again. Unsubmitted editor input is not included in the JSON copy; independently edited tabs are not merged automatically.</p><div className="button-row"><button className="button button--quiet" type="button" onClick={exportJson}>Export this tab’s JSON copy</button><button className="button button--primary" type="button" onClick={() => window.location.reload()}>Reload saved bank</button></div></main>
      ) : corruptText !== null ? (
        <main className="recovery-panel"><p className="eyebrow">DATA RECOVERY</p><h2>Stored bank needs attention</h2><p>This browser contains data Offset cannot safely read. I have not overwritten it.</p><pre>{corruptText.slice(0, 600)}</pre><button className="button button--primary" type="button" onClick={() => downloadText('offset-unreadable-backup.json', corruptText, 'application/json;charset=utf-8')}>Download unreadable backup</button><label><input type="checkbox" checked={replaceAcknowledged} onChange={event => setReplaceAcknowledged(event.target.checked)} />I understand that replacing it discards the unreadable bank in this browser.</label><button className="button button--danger" type="button" disabled={!replaceAcknowledged} onClick={() => { setBank(emptyBank()); setCorruptText(null); }}>Replace stored bank</button></main>
      ) : (
        <div className="app-frame" inert={pending !== null}>
          <aside className="sidebar">
            <form className="plan-settings" onSubmit={savePlan} noValidate>
              <div className="plan-eyebrow">YOUR CHANNEL BANK</div>
              <label className="plan-name">Bank name<input aria-label="Bank name" value={planNameDraft} onChange={event => setPlanNameDraft(event.target.value)} /></label>
              <details className="plan-bounds"><summary>Your optional plan bounds</summary><p>Private planning limits only. They are not legal frequency allocations.</p><div className="bounds-row"><label>Minimum (MHz)<input aria-label="Minimum plan bound (MHz)" type="number" step={0.000001} value={minimumDraft} onChange={e => setMinimumDraft(e.target.value)} /></label><label>Maximum (MHz)<input aria-label="Maximum plan bound (MHz)" type="number" step={0.000001} value={maximumDraft} onChange={e => setMaximumDraft(e.target.value)} /></label></div></details>
              {planError && <p className="plan-error" role="alert">{planError}</p>}
              <button type="submit" className="button button--quiet plan-save">Save plan settings</button>
            </form>
            <nav className="workspace-nav" aria-label="Workspace">
              <button type="button" aria-pressed={view === 'channels'} onClick={() => setView('channels')}>Memory bank<span>{bank.channels.length}/{MAX_CHANNELS}</span></button>
              <button type="button" aria-pressed={view === 'files'} onClick={() => setView('files')}>Files &amp; backup</button>
            </nav>
            <button className="button button--primary add-memory" type="button" disabled={bank.channels.length >= MAX_CHANNELS || draft !== null} onClick={() => openEditor(null)} aria-keyshortcuts="N">Add memory</button>
            <button className="button button--quiet reset-plan" type="button" disabled={bank.channels.length === 0} onClick={() => setPending({ kind: 'reset' })}>Reset bank</button>
            <p className="sidebar-note"><strong>Plan data, not radio commands.</strong>This does not control a radio or authorize a frequency. Check local rules and your radio’s own settings before use.</p>
          </aside>
          <main className="main-workspace">
            {view === 'channels' ? <>
              <div className="workspace-heading"><div><p className="eyebrow">FREQUENCY / DUPLEX / TONES</p><h2>Memory bank</h2></div><span>{bank.channels.length} {bank.channels.length === 1 ? 'CHANNEL' : 'CHANNELS'} SAVED LOCALLY</span></div>
              <p className="plain-intro">Prepare the values you want to check. Offset calculates a TX frequency from the plan, not from a live radio.</p>
              {draft && <ChannelEditor draft={draft} errors={formErrors} onChange={(field, value) => setDraft(current => current ? { ...current, [field]: value } : current)} onSubmit={saveMemory} onCancel={() => { setDraft(null); setFormErrors({}); }} />}
              {selectedChannel && <FrequencyDiagram channel={selectedChannel} minimumHz={bank.minimumHz} maximumHz={bank.maximumHz} />}
              <section className="memory-storage" aria-labelledby="memory-list-heading">
                <div className="memory-list-tools"><div><p className="eyebrow">MEMORY SLOTS</p><h3 id="memory-list-heading">Your channels</h3></div><input aria-label="Search memories" type="search" placeholder="Search name, slot or note" value={search} onChange={event => setSearch(event.target.value)} /></div>
                {bank.channels.length === 0 ? <div className="empty-bank"><strong>There are no channel memories in this plan.</strong><p>Use Add memory to prepare your first checked setting. No demo radio activity is inserted for you.</p></div> : filteredChannels.length === 0 ? <div className="empty-bank"><strong>No memories match this search.</strong><button className="text-button" type="button" onClick={() => setSearch('')}>Clear search</button></div> : <div className="table-scroll"><table className="memory-table"><caption>Channel memory bank; receive and calculated transmit frequencies in MHz</caption><thead><tr><th scope="col" aria-sort="ascending">SLOT</th><th scope="col">NAME / NOTE</th><th scope="col">RX (MHz)</th><th scope="col">CALCULATED TX</th><th scope="col">TONE</th><th scope="col">ACTIONS</th></tr></thead><tbody>{filteredChannels.map((channel, index) => <tr key={channel.id} className={selectedId === channel.id ? 'is-selected' : ''}><td><span className="slot-number">{channel.slot}</span>{outsidePlan(channel) && <span className="boundary-warning" title="Outside your optional plan bounds">OUT OF BOUNDS</span>}</td><td><strong>{channel.name}</strong>{channel.comment && <small>{channel.comment}</small>}</td><td className="frequency-cell">{formatMHz(channel.rxHz)}</td><td className="frequency-cell">{deriveTxHz(channel) === null ? 'RX only' : formatMHz(deriveTxHz(channel) as number)}</td><td>{toneLabel(channel)}<small>{channel.mode}</small></td><td className="row-actions"><button type="button" disabled={index === 0} onClick={() => setBank(current => moveChannel(current, channel.id, -1))} aria-label={`Move ${channel.name} up (slot ${channel.slot})`}>↑</button><button type="button" disabled={index === filteredChannels.length - 1} onClick={() => setBank(current => moveChannel(current, channel.id, 1))} aria-label={`Move ${channel.name} down (slot ${channel.slot})`}>↓</button><button type="button" className="edit-button" onClick={() => { setSelectedId(channel.id); openEditor(channel); }} aria-label={`Edit ${channel.name} (slot ${channel.slot})`} aria-pressed={draft?.id === channel.id}>Edit</button><button type="button" className="delete-button" onClick={() => setPending({ kind: 'delete', channel })} aria-label={`Delete ${channel.name} (slot ${channel.slot})`}>Delete</button></td></tr>)}</tbody></table></div>}
              </section>
            </> : fileWorkbench}
            <footer className="workspace-footer">Stored in this browser · no radio connection · check your own frequency and equipment rules.</footer>
          </main>
        </div>
      )}
      {!tabConflict && pending && <div className="dialog-backdrop"><dialog open aria-modal="true" role="alertdialog" aria-labelledby="confirmation-title" aria-describedby="confirmation-description" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setPending(null); } }}><p className="eyebrow">PLEASE CONFIRM</p><h2 id="confirmation-title">{pending.kind === 'reset' ? 'Reset this bank?' : pending.kind === 'delete' ? `Delete ${pending.channel.name}?` : pending.kind === 'checkpoint-restore' ? `Load checkpoint ${pending.checkpoint.name}?` : pending.kind === 'checkpoint-delete' ? `Delete checkpoint ${pending.checkpoint.name}?` : 'Replace unreadable checkpoints?'}</h2><p id="confirmation-description">{pending.kind === 'reset' ? `This removes ${bank.channels.length} memories from this browser. Export a backup first if you may need them later.` : pending.kind === 'delete' ? `This removes slot ${pending.channel.slot} from your local bank. It does not change any radio setting.` : pending.kind === 'checkpoint-restore' ? `This replaces your working bank’s memories, plan name and bounds with ${pending.checkpoint.bank.channels.length} saved ${pending.checkpoint.bank.channels.length === 1 ? 'memory' : 'memories'}. Unsubmitted editor content will close. The checkpoint and other snapshots remain saved.` : pending.kind === 'checkpoint-delete' ? `This deletes checkpoint “${pending.checkpoint.name}” from this browser. Your current working bank is not changed.` : 'This replaces only unreadable checkpoint data after your confirmation. Your working bank is unchanged. Download the unreadable text first if you may need it.'}</p>{pending.kind !== 'reset' && pending.kind !== 'delete' && checkpointWarning && <p className="plan-error" role="alert">{checkpointWarning}</p>}<div className="button-row"><button className="button button--quiet" autoFocus type="button" onClick={() => setPending(null)}>{pending.kind === 'reset' ? 'Keep bank' : pending.kind === 'delete' ? 'Keep memory' : pending.kind === 'checkpoint-restore' ? 'Keep current bank' : pending.kind === 'checkpoint-delete' ? 'Keep checkpoint' : 'Keep checkpoint data'}</button><button className="button button--danger" type="button" onClick={confirmAction}>{pending.kind === 'reset' ? 'Reset all memories' : pending.kind === 'delete' ? 'Delete memory' : pending.kind === 'checkpoint-restore' ? 'Load this checkpoint' : pending.kind === 'checkpoint-delete' ? 'Delete checkpoint' : 'Replace checkpoint data'}</button></div></dialog></div>}
      {fileError && <div className="floating-error" role="alert">{fileError}<button className="text-button" type="button" onClick={() => setFileError('')}>Dismiss</button></div>}
    </>
  );
}
