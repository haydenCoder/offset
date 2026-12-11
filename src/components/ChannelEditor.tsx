import type { FormEvent, KeyboardEvent, ChangeEvent } from 'react';
import { CTCSS_TONES, type ChannelDraft, type ChannelErrors } from '../domain/channels';

interface ChannelEditorProps {
  draft: ChannelDraft;
  errors: ChannelErrors;
  onChange: (field: keyof ChannelDraft, value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function ChannelEditor({ draft, errors, onChange, onSubmit, onCancel }: ChannelEditorProps) {
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); onSubmit(); };
  const keyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onSubmit(); }
  };
  const field = (name: keyof ChannelDraft) => ({ id: `memory-${name}`, name, value: draft[name] as string, 'aria-label': labelFor(name, draft.duplex), 'aria-invalid': Boolean(errors[name]), onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange(name, event.target.value) });
  return (
    <form className="memory-editor" aria-label={draft.id ? 'Edit channel memory' : 'New channel memory'} onSubmit={submit} onKeyDown={keyDown} noValidate>
      <div className="editor-heading"><div><p className="eyebrow">MEMORY EDITOR</p><h2>{draft.id ? 'Change a memory' : 'Add a memory'}</h2></div><span>{draft.id ? `ID ${draft.id}` : 'NEW RECORD'}</span></div>
      {Object.keys(errors).length > 0 && <div role="alert" className="error-box">{Object.values(errors).map(message => <p key={message}>{message}</p>)}</div>}
      <div className="editor-grid">
        <label className="field field--wide" htmlFor="memory-name">Memory name<input {...field('name')} maxLength={24} autoComplete="off" autoFocus placeholder="e.g. Local, west" /></label>
        <label className="field" htmlFor="memory-slot">Memory slot<input {...field('slot')} type="number" min={1} max={256} step={1} /></label>
        <label className="field" htmlFor="memory-rxMHz">RX frequency (MHz)<input {...field('rxMHz')} type="number" min={0.001} max={3000} step={0.000001} placeholder="146.520000" /></label>
        <label className="field" htmlFor="memory-duplex">Duplex mode<select {...field('duplex')} onChange={e => onChange('duplex', e.target.value)}><option value="">Simplex</option><option value="+">Positive offset (+)</option><option value="-">Negative offset (-)</option><option value="split">Split (explicit TX)</option><option value="off">Receive-only (off)</option></select></label>
        <label className="field" htmlFor="memory-offsetMHz">{draft.duplex === 'split' ? 'Explicit TX frequency (MHz)' : 'Offset (MHz)'}<input {...field('offsetMHz')} type="number" min={draft.duplex === 'split' ? 0.001 : 0} max={3000} step={0.000001} disabled={draft.duplex === '' || draft.duplex === 'off'} /></label>
        <label className="field" htmlFor="memory-toneMode">Tone mode<select {...field('toneMode')} onChange={e => onChange('toneMode', e.target.value)}><option value="">No CTCSS tone</option><option value="Tone">Tone (TX encode)</option><option value="TSQL">TSQL (TX + RX)</option></select></label>
        <label className="field" htmlFor="memory-txToneHz">Transmit CTCSS (Hz)<select {...field('txToneHz')} disabled={draft.toneMode === ''} onChange={e => onChange('txToneHz', e.target.value)}>{CTCSS_TONES.map(tone => <option key={tone} value={tone}>{tone.toFixed(1)} Hz</option>)}</select></label>
        <label className="field" htmlFor="memory-rxToneHz">Receive CTCSS (Hz)<select {...field('rxToneHz')} disabled={draft.toneMode !== 'TSQL'} onChange={e => onChange('rxToneHz', e.target.value)}>{CTCSS_TONES.map(tone => <option key={tone} value={tone}>{tone.toFixed(1)} Hz</option>)}</select></label>
        <label className="field" htmlFor="memory-mode">Analog mode<select {...field('mode')} onChange={e => onChange('mode', e.target.value)}><option value="FM">FM</option><option value="NFM">NFM</option><option value="AM">AM</option></select></label>
        <label className="field editor-note" htmlFor="memory-comment">Comment (optional)<textarea {...field('comment')} maxLength={1000} rows={2} placeholder="Operator / repeater instructions that you have checked yourself" /></label>
      </div>
      <p className="field-help">DTCS, Cross, digital voice, radio-specific power and tuning settings are not validated here. Check those separately for your radio.</p>
      <div className="editor-actions"><button className="button button--primary" type="submit">Save memory</button><button className="button button--quiet" type="button" onClick={onCancel}>Cancel edit</button><span><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> saves</span></div>
    </form>
  );
}

function labelFor(name: keyof ChannelDraft, duplex: string): string {
  if (name === 'offsetMHz' && duplex === 'split') return 'Explicit TX frequency (MHz)';
  switch (name) {
    case 'name': return 'Memory name';
    case 'slot': return 'Memory slot';
    case 'rxMHz': return 'RX frequency (MHz)';
    case 'duplex': return 'Duplex mode';
    case 'offsetMHz': return 'Offset (MHz)';
    case 'toneMode': return 'Tone mode';
    case 'txToneHz': return 'Transmit CTCSS (Hz)';
    case 'rxToneHz': return 'Receive CTCSS (Hz)';
    case 'mode': return 'Analog mode';
    case 'comment': return 'Comment (optional)';
    default: return name;
  }
}
