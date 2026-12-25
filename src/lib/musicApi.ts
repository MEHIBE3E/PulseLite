import acousticChillCover from '../assets/images/mix_acoustic_chill_1798106895902.jpg';
import deepAmbientCover from '../assets/images/mix_deep_ambient_1798106893775.jpg';
import lofiRainCover from '../assets/images/mix_lofi_rain_1798106893169.jpg';
import nightDriveCover from '../assets/images/mix_night_drive_1798106891912.jpg';
import workoutBassCover from '../assets/images/mix_workout_bass_1798106893271.jpg';
import type {CatalogSource, MusicSource, Track, VideoQuality} from '../types/music';

export const MIX_COVERS = {
  nightDrive: nightDriveCover,
  lofiRain: lofiRainCover,
  workoutBass: workoutBassCover,
  deepAmbient: deepAmbientCover,
  acousticChill: acousticChillCover,
} as const;

const COVER_ARRAY = Object.values(MIX_COVERS);

export function getFallbackArtwork(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COVER_ARRAY[Math.abs(hash) % COVER_ARRAY.length];
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatSourceLabel(source: MusicSource): string {
  if (source === 'youtube') return 'YouTube Music';
  if (source === 'audius') return 'Open Catalog';
  return 'Local MP3';
}

export function formatCompactViews(views?: number): string | null {
  if (!views || !Number.isFinite(views)) return null;
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1)}M plays`;
  if (views >= 1_000) return `${Math.round(views / 1_000)}K plays`;
  return `${views} plays`;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx >= 0 && parts[embedIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getStreamUrl(track: Track, retry = false): string {
  const base = `/api/music/stream/${track.source}/${encodeURIComponent(track.id)}`;
  return retry ? `${base}?retry=1&t=${Date.now()}` : base;
}

export function getVideoStreamUrl(videoId: string, quality: VideoQuality = 360, retry = false): string {
  const params = new URLSearchParams({quality: String(quality)});
  if (retry) {
    params.set('retry', '1');
    params.set('t', String(Date.now()));
  }
  return `/api/music/video/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function formatBytes(bytes?: number | null): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export async function fetchVideoMeta(
  videoId: string,
  quality: VideoQuality = 360
): Promise<{quality: VideoQuality; bytes: number; dataSaver: boolean; label: string} | null> {
  try {
    const res = await fetch(`/api/music/video/${encodeURIComponent(videoId)}/meta?quality=${quality}`);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      quality: data.quality === 480 || data.quality === 720 ? data.quality : 360,
      bytes: Number(data.bytes) || 0,
      dataSaver: Boolean(data.dataSaver),
      label: String(data.label || (quality === 360 ? '360p Data Saver' : `${quality}p`)),
    };
  } catch {
    return null;
  }
}

export async function fetchTrendingMusic(
  source: CatalogSource | 'all' = 'all',
  genre = ''
): Promise<{youtube: Track[]; audius: Track[]; fallbackUsed?: boolean}> {
  const params = new URLSearchParams({source});
  if (genre && genre !== 'All') params.set('genre', genre);
  const res = await fetch(`/api/music/trending?${params.toString()}`);
  if (!res.ok) throw new Error('Could not load trending music.');
  return res.json();
}

export async function searchCatalogMusic(
  query: string,
  source: CatalogSource | 'all' = 'youtube'
): Promise<{
  tracks: Track[];
  youtubeCount: number;
  audiusCount: number;
  fallbackUsed?: boolean;
  directUrlMatch?: boolean;
}> {
  const params = new URLSearchParams({q: query, source});
  const res = await fetch(`/api/music/search?${params.toString()}`);
  if (!res.ok) throw new Error('Search request failed.');
  return res.json();
}

export async function resolveYouTubeLink(url: string): Promise<Track> {
  const res = await fetch(`/api/music/resolve?url=${encodeURIComponent(url)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.track) {
    throw new Error(data?.error || 'Could not resolve that YouTube link.');
  }
  return data.track;
}
