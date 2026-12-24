export type MusicSource = 'youtube' | 'audius';

export interface ApiTrack {
  id: string;
  source: MusicSource;
  title: string;
  artist: string;
  album?: string;
  artworkUrl: string;
  duration: number;
  genre?: string;
  views?: number;
  externalUrl?: string;
}

export interface StreamCacheEntry {
  url: string;
  mimeType: string;
  instance: string;
  expiresAt: number;
}

export interface InstanceHealth {
  fails: number;
  lastOk: number;
}

export interface ProviderStatus {
  youtubePipedCount: number;
  youtubeInvidiousCount: number;
  audiusAvailable: boolean;
}
