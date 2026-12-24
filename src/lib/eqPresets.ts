import type {EqPresetId} from '../types/music';

export interface EqBandSpec {
  freq: number;
  label: string;
}

export const EQ_BANDS: EqBandSpec[] = [
  {freq: 60, label: '60 Hz'},
  {freq: 230, label: '230 Hz'},
  {freq: 910, label: '910 Hz'},
  {freq: 3600, label: '3.6 kHz'},
  {freq: 14000, label: '14 kHz'},
];

export interface EqPreset {
  id: Exclude<EqPresetId, 'custom'>;
  name: string;
  gains: [number, number, number, number, number];
}

export const EQ_PRESETS: EqPreset[] = [
  {id: 'flat', name: 'Flat', gains: [0, 0, 0, 0, 0]},
  {id: 'bass', name: 'Bass Boost', gains: [6, 4, 0, 1, 2]},
  {id: 'vocal', name: 'Vocal', gains: [-2, 1, 4, 3, 1]},
  {id: 'electronic', name: 'Electronic', gains: [5, 2, -1, 3, 5]},
  {id: 'latenight', name: 'Late Night', gains: [3, 1, -2, -2, -4]},
];

export const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export const SLEEP_TIMER_OPTIONS = [
  {label: 'Off', minutes: 0},
  {label: '15 min', minutes: 15},
  {label: '30 min', minutes: 30},
  {label: '60 min', minutes: 60},
  {label: 'End of track', minutes: -1},
];
