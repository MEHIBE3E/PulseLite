export type MusicSource = 'youtube' | 'audius' | 'local';
export type CatalogSource = 'youtube' | 'audius';
export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackMode = 'audio' | 'video';
export type VideoQuality = 360 | 480 | 720;
export type EqPresetId = 'flat' | 'bass' | 'vocal' | 'electronic' | 'latenight' | 'custom';
export type AppView = 'home' | 'search' | 'library' | 'uploads';
export type PlayerTab = 'upNext' | 'equalizer' | 'details';

export interface Track {
  id: string;
  source: MusicSource;
  title: string;
  artist: string;
  artworkUrl: string;
  duration: number;
  genre?: string;
  views?: number;
  externalUrl?: string;
  sizeBytes?: number;
  addedAtMs?: number;
}

export interface Playlist {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  coverUrl: string;
  trackCount: number;
  createdAtMs: number;
  updatedAtMs: number;
  origin?: 'pulselite' | 'youtube';
}

export interface UserAudioPrefs {
  audioOnlyMode: boolean;
  oledSaverMode: boolean;
  playbackRate: number;
  eqPreset: EqPresetId;
  eqBands: [number, number, number, number, number];
  preferredSource: CatalogSource;
}

export interface StreamErrorState {
  trackKey: string;
  message: string;
  canRetry: boolean;
  canSwitchVideo: boolean;
}

export function getTrackKey(track: Pick<Track, 'source' | 'id'>): string {
  const raw = `${track.source}_${track.id}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return raw.slice(0, 120);
}
