import type { Channel } from '../domain/channels';

export interface FrequencyDiagramProps {
  channel: Channel | null;
  minimumHz: number | null;
  maximumHz: number | null;
}

export interface Point {
  position: number;
  anchor: 'start' | 'middle' | 'end';
}
