import type {Playlist, Track} from '../types/music';
import {getFallbackArtwork} from './musicApi';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

export class YouTubeAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'YouTubeAuthError';
    this.status = status;
  }
}

function parseIsoDuration(iso?: string): number {
  if (!iso || typeof iso !== 'string') return 0;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  return hours * 3600 + minutes * 60 + seconds;
}

function pickThumbnail(thumbnails?: Record<string, {url?: string}>): string {
  if (!thumbnails) return '';
  return (
    thumbnails.medium?.url ||
    thumbnails.high?.url ||
    thumbnails.standard?.url ||
    thumbnails.default?.url ||
    ''
  );
}

async function ytFetchJson(path: string, accessToken: string): Promise<any> {
  const res = await fetch(`${YT_API_BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (res.status === 401) {
    throw new YouTubeAuthError('Your YouTube session expired. Please reconnect to refresh your library.', 401);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg =
      body?.error?.message ||
      (res.status === 403
        ? 'YouTube Data API access is not enabled for this account or quota was reached.'
        : 'Could not load your YouTube library right now.');
    throw new Error(msg);
  }
  return res.json();
}

async function enrichVideoDurations(videoIds: string[], accessToken: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const unique = Array.from(new Set(videoIds.filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id)))).slice(0, 50);
  if (unique.length === 0) return map;
  try {
    const data = await ytFetchJson(
      `/videos?part=contentDetails&id=${encodeURIComponent(unique.join(','))}&maxResults=50`,
      accessToken
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    for (const item of items) {
      if (item?.id && item?.contentDetails?.duration) {
        map.set(String(item.id), parseIsoDuration(item.contentDetails.duration));
      }
    }
  } catch {
    // Non-fatal: durations remain 0 if enrichment fails
  }
  return map;
}

export async function fetchUserYouTubePlaylists(accessToken: string, ownerId: string): Promise<Playlist[]> {
  const data = await ytFetchJson(
    '/playlists?part=snippet,contentDetails&mine=true&maxResults=50',
    accessToken
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const mapped: Playlist[] = [];
  for (const item of items) {
    if (!item?.id) continue;
    const id = String(item.id);
    const snippet = item.snippet || {};
    const publishedMs = snippet.publishedAt ? Date.parse(snippet.publishedAt) : Date.now();
    mapped.push({
      id,
      ownerId,
      name: String(snippet.title || 'Untitled Playlist').slice(0, 80),
      description: String(snippet.description || '').slice(0, 240),
      coverUrl: pickThumbnail(snippet.thumbnails) || getFallbackArtwork(id),
      trackCount: Number(item.contentDetails?.itemCount) || 0,
      createdAtMs: Number.isFinite(publishedMs) ? publishedMs : Date.now(),
      updatedAtMs: Number.isFinite(publishedMs) ? publishedMs : Date.now(),
      origin: 'youtube',
    });
  }
  return mapped;
}

export async function fetchUserYouTubeLikedTracks(accessToken: string): Promise<Track[]> {
  const data = await ytFetchJson(
    '/videos?part=snippet,contentDetails&myRating=like&maxResults=50',
    accessToken
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const tracks: Track[] = [];
  for (const item of items) {
    if (!item?.id || !/^[a-zA-Z0-9_-]{11}$/.test(String(item.id))) continue;
    const id = String(item.id);
    const snippet = item.snippet || {};
    const title = String(snippet.title || 'Untitled');
    if (title === 'Deleted video' || title === 'Private video') continue;
    tracks.push({
      id,
      source: 'youtube',
      title: title.slice(0, 200),
      artist: String(snippet.channelTitle || 'YouTube').replace(/\s*-\s*Topic$/i, '').slice(0, 120),
      artworkUrl: pickThumbnail(snippet.thumbnails) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      duration: parseIsoDuration(item.contentDetails?.duration),
      genre: snippet.categoryId === '10' ? 'YouTube Music' : 'YouTube',
      externalUrl: `https://music.youtube.com/watch?v=${id}`,
    });
  }
  return tracks;
}

export async function fetchYouTubePlaylistTracks(playlistId: string, accessToken: string): Promise<Track[]> {
  const data = await ytFetchJson(
    `/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=50`,
    accessToken
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const rawTracks: Track[] = [];
  const ids: string[] = [];

  for (const item of items) {
    const snippet = item?.snippet || {};
    const videoId = String(item?.contentDetails?.videoId || snippet?.resourceId?.videoId || '');
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
    const title = String(snippet.title || 'Untitled');
    if (title === 'Deleted video' || title === 'Private video') continue;
    ids.push(videoId);
    rawTracks.push({
      id: videoId,
      source: 'youtube',
      title: title.slice(0, 200),
      artist: String(snippet.videoOwnerChannelTitle || snippet.channelTitle || 'YouTube Music')
        .replace(/\s*-\s*Topic$/i, '')
        .slice(0, 120),
      artworkUrl: pickThumbnail(snippet.thumbnails) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration: 0,
      genre: 'YouTube Music',
      externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
    });
  }

  const durations = await enrichVideoDurations(ids, accessToken);
  return rawTracks.map((t) => ({...t, duration: durations.get(t.id) || 0}));
}
