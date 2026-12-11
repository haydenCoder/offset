import { useState, type FormEvent } from 'react';
import type { ChannelCheckpoint, CheckpointStore } from '../domain/checkpoints';

interface Props {
  store: CheckpointStore;
  blocked: boolean;
  warning: string;
  corruptText: string | null;
  onSave: (name: string) => boolean;
  onLoad: (checkpoint: ChannelCheckpoint) => void;
  onDelete: (checkpoint: ChannelCheckpoint) => void;
  onExport: () => void;
  onExportUnreadable: () => void;
  onReplaceUnreadable: () => void;
}

export function CheckpointPanel({ store, blocked, warning, corruptText, onSave, onLoad, onDelete, onExport, onExportUnreadable, onReplaceUnreadable }: Props) {
  const [name, setName] = useState('');
  const locked = blocked || corruptText !== null;
  function save(event: FormEvent) {
    event.preventDefault();
    if (onSave(name)) setName('');
  }
  return (
    <section className="file-panel checkpoint-panel" aria-labelledby="checkpoint-title">
      <div className="panel-title">
        <div><p className="eyebrow">LOCAL VERSIONS</p><h3 id="checkpoint-title">Named checkpoints</h3><p>Return to an earlier plan without losing its channel IDs or band settings.</p></div>
        <span>{store.checkpoints.length} of 10 saved</span>
      </div>
      <p className="field-help">Saved in this browser, not the cloud. Loading a checkpoint is confirmed separately and does not delete the snapshot. Unsubmitted editor text is not captured.</p>
      {corruptText !== null && (
        <div className="checkpoint-warning" role="alert">
          <p>Unreadable checkpoint data has not been overwritten. Your current memory bank is separate.</p>
          <div className="button-row">
            <button type="button" className="button button--small" onClick={onExportUnreadable}>Download unreadable checkpoints</button>
            <button type="button" className="button button--quiet" onClick={onReplaceUnreadable}>Replace unreadable checkpoints</button>
          </div>
        </div>
      )}
      {warning && corruptText === null && <p className="checkpoint-warning" role="alert">{warning}</p>}
      <form className="checkpoint-create" onSubmit={save} noValidate>
        <label>Checkpoint name<input aria-label="Checkpoint name" value={name} maxLength={80} disabled={locked} onChange={event => setName(event.target.value)} placeholder="e.g. Before editing slot 3" /></label>
        <button className="button button--primary" type="submit" disabled={locked || store.checkpoints.length >= 10}>Save checkpoint</button>
      </form>
      {store.checkpoints.length > 0 && <button type="button" className="button button--quiet" onClick={onExport}>Export checkpoint archive</button>}
      {store.checkpoints.length === 0 ? <p className="checkpoint-empty">No checkpoints yet. Saving one does not change your working bank.</p> : (
        <ol className="checkpoint-list">
          {store.checkpoints.map(checkpoint => (
            <li key={checkpoint.id}>
              <div><strong>{checkpoint.name}</strong><span>{checkpoint.createdAt} · {checkpoint.bank.channels.length} {checkpoint.bank.channels.length === 1 ? 'memory' : 'memories'}</span></div>
              <div className="button-row">
                <button type="button" className="button button--small" aria-label={`Load checkpoint ${checkpoint.name}`} onClick={() => onLoad(checkpoint)}>Load</button>
                <button type="button" className="button button--quiet" aria-label={`Delete checkpoint ${checkpoint.name}`} onClick={() => onDelete(checkpoint)}>Delete</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="field-help">Checkpoint exports are for inspecting and keeping Offset’s versioned JSON archive; importing an archive is not implemented. Keep the separate bank JSON backups for transfer and merge. This browser’s site data is not a cloud backup.</p>
    </section>
  );
}
