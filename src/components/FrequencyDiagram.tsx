import type { FrequencyDiagramProps, Point } from './frequencyTypes';
import { deriveTxHz, formatMHz } from '../domain/channels';

export function FrequencyDiagram({ channel, minimumHz, maximumHz }: FrequencyDiagramProps) {
  if (!channel) return null;
  const txHz = deriveTxHz(channel);
  const allFrequencies = txHz === null ? [channel.rxHz] : [channel.rxHz, txHz];
  const minimum = Math.min(...allFrequencies);
  const maximum = Math.max(...allFrequencies);
  const start = minimum === maximum ? minimum - 500_000 : minimum;
  const end = maximum + 500_000;
  const span = Math.max(1, end - start);
  const point = (hz: number): Point => {
    const value = 5 + ((hz - start) / span) * 90;
    const anchor = value < 24 ? 'start' : value > 77 ? 'end' : 'middle';
    return { position: value, anchor };
  };
  const rx = point(channel.rxHz);
  const tx = txHz === null ? null : point(txHz);
  const caption = `Receive ${formatMHz(channel.rxHz)} MHz; ${txHz === null ? 'receive-only export' : `transmit ${formatMHz(txHz)} MHz`}`;

  return (
    <figure className="frequency-figure">
      <figcaption><span>RX / TX RELATION</span><strong>Numbers, not reception</strong></figcaption>
      <div className="frequency-diagram" role="img" aria-label={caption}>
        <div className="frequency-axis" />
        {[rx, tx].map((point, index) => point && (
          <div key={index} className={`frequency-marker frequency-marker--${index === 0 ? 'rx' : 'tx'}`} style={{ left: `${point.position}%` }}>
            <span className="frequency-dot" />
            <span className={`frequency-value frequency-value--${point.anchor}`}>{formatMHz(index === 0 ? channel.rxHz : txHz as number)}<small>{index === 0 ? 'RX' : 'TX'} · MHz</small></span>
          </div>
        ))}
      </div>
      <div className="frequency-note">
        <span>{channel.name}</span>
        {minimumHz !== null && maximumHz !== null && <span>Your bounds: {formatMHz(minimumHz)}–{formatMHz(maximumHz)} MHz</span>}
        <span>{txHz === null ? 'Exported receive-only. No TX frequency is assigned here.' : channel.duplex === 'split' ? `Explicit TX: ${formatMHz(txHz)} MHz` : channel.duplex === '' ? 'Simplex: TX matches RX.' : `Calculated ${channel.duplex === '+' ? 'positive' : 'negative'} offset: ${formatMHz(channel.offsetHz)} MHz.`}</span>
        <span>Frequency arithmetic only. No spectrum scan, received signal or radio control.</span>
      </div>
    </figure>
  );
}
