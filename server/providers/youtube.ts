import {
  DEFAULT_INVIDIOUS_INSTANCES,
  INVIDIOUS_REFRESH_TTL_MS,
  PIPED_INSTANCES,
  STREAM_CACHE_TTL_MS,
  YOUTUBE_ID_RE,
} from '../config.ts';
import {fetchJsonWithTimeout, isSafeHttpsUrl} from '../http.ts';
import {type ApiTrack, type InstanceHealth, type StreamCacheEntry} from '../types.ts';
import {extractAudioUrl, resolveYouTubeMetadataWithYtDlp, searchYouTubeWithYtDlp} from './ytdlp.ts';

let cachedInvidiousInstances: string[] = [...DEFAULT_INVIDIOUS_INSTANCES];
let lastInvidiousRefresh = 0;

const streamUrlCache = new Map<string, StreamCacheEntry>();
const instanceHealth = new Map<string, InstanceHealth>();

function sortByHealth(urls: string[]): string[] {
  return [...urls].sort((a, b) => {
    const ha = instanceHealth.get(a) || {fails: 0, lastOk: 0};
    const hb = instanceHealth.get(b) || {fails: 0, lastOk: 0};
    if (ha.fails !== hb.fails) return ha.fails - hb.fails;
    return hb.lastOk - ha.lastOk;
  });
}

function markOk(instance: string): void {
  instanceHealth.set(instance, {fails: 0, lastOk: Date.now()});
}

export function markYouTubeInstanceFail(instance: string): void {
  const prev = instanceHealth.get(instance) || {fails: 0, lastOk: 0};
  instanceHealth.set(instance, {fails: Math.min(prev.fails + 1, 10), lastOk: prev.lastOk});
}

export function invalidateYouTubeStreamCache(videoId: string): void {
  streamUrlCache.delete(videoId);
}

function ytThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function extractYouTubeId(input: string): string | null {
  const trimmed = input.trim();
  if (YOUTUBE_ID_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return YOUTUBE_ID_RE.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && YOUTUBE_ID_RE.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (embedIdx >= 0 && parts[embedIdx + 1] && YOUTUBE_ID_RE.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function getInvidiousInstances(): Promise<string[]> {
  const now = Date.now();
  if (now - lastInvidiousRefresh < INVIDIOUS_REFRESH_TTL_MS && cachedInvidiousInstances.length > 0) {
    return sortByHealth(cachedInvidiousInstances);
  }
  lastInvidiousRefresh = now;
  try {
    const list = await fetchJsonWithTimeout('https://api.invidious.io/instances.json?sort_by=type,health', 4000);
    if (Array.isArray(list)) {
      const healthy: string[] = [];
      for (const entry of list) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const meta = entry[1];
        if (meta && meta.api === true && meta.type === 'https' && typeof meta.uri === 'string') {
          const clean = meta.uri.replace(/\/$/, '');
          if (isSafeHttpsUrl(clean)) {
            healthy.push(clean);
          }
        }
        if (healthy.length >= 8) break;
      }
      if (healthy.length > 0) {
        cachedInvidiousInstances = Array.from(new Set([...healthy, ...DEFAULT_INVIDIOUS_INSTANCES]));
      }
    }
  } catch {
    // Keep existing fallback list
  }
  return sortByHealth(cachedInvidiousInstances);
}

export async function getYouTubeProviderStatus(): Promise<{pipedCount: number; invidiousCount: number}> {
  const inv = await getInvidiousInstances();
  return {
    pipedCount: PIPED_INSTANCES.length,
    invidiousCount: inv.length,
  };
}

async function searchYouTubePiped(query: string): Promise<ApiTrack[]> {
  const instances = sortByHealth(PIPED_INSTANCES);
  for (const base of instances.slice(0, 4)) {
    try {
      const url = `${base}/search?q=${encodeURIComponent(query)}&filter=music_songs`;
      const data = await fetchJsonWithTimeout(url, 4500);
      const items = Array.isArray(data?.items) ? data.items : [];
      const tracks: ApiTrack[] = [];
      for (const item of items) {
        if (!item || typeof item.url !== 'string') continue;
        const vid =
          extractYouTubeId(`https://youtube.com${item.url}`) || item.url.replace(/^\/watch\?v=/, '').split('&')[0];
        if (!vid || !YOUTUBE_ID_RE.test(vid)) continue;
        tracks.push({
          id: vid,
          source: 'youtube',
          title: String(item.title || 'Untitled').slice(0, 200),
          artist: String(item.uploaderName || 'Unknown Artist').slice(0, 120),
          artworkUrl:
            typeof item.thumbnail === 'string' && isSafeHttpsUrl(item.thumbnail) ? item.thumbnail : ytThumb(vid),
          duration: Math.max(0, Number(item.duration) || 0),
          genre: 'YouTube Music',
          views: typeof item.views === 'number' ? item.views : undefined,
          externalUrl: `https://music.youtube.com/watch?v=${vid}`,
        });
        if (tracks.length >= 20) break;
      }
      if (tracks.length > 0) {
        markOk(base);
        return tracks;
      }
    } catch {
      markYouTubeInstanceFail(base);
    }
  }
  return [];
}

async function searchYouTubeInvidious(query: string): Promise<ApiTrack[]> {
  const instances = await getInvidiousInstances();
  for (const base of instances.slice(0, 4)) {
    try {
      const url = `${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video&page=1`;
      const data = await fetchJsonWithTimeout(url, 4500);
      if (!Array.isArray(data)) continue;
      const tracks: ApiTrack[] = [];
      for (const item of data) {
        if (!item || typeof item.videoId !== 'string' || !YOUTUBE_ID_RE.test(item.videoId)) continue;
        const thumbs = Array.isArray(item.videoThumbnails) ? item.videoThumbnails : [];
        const preferred = thumbs.find((t: any) => t?.quality === 'medium' || t?.quality === 'high');
        const artworkUrl = preferred?.url && isSafeHttpsUrl(preferred.url) ? preferred.url : ytThumb(item.videoId);
        tracks.push({
          id: item.videoId,
          source: 'youtube',
          title: String(item.title || 'Untitled').slice(0, 200),
          artist: String(item.author || 'Unknown Artist').slice(0, 120),
          artworkUrl,
          duration: Math.max(0, Number(item.lengthSeconds) || 0),
          genre: 'YouTube Music',
          views: typeof item.viewCount === 'number' ? item.viewCount : undefined,
          externalUrl: `https://music.youtube.com/watch?v=${item.videoId}`,
        });
        if (tracks.length >= 20) break;
      }
      if (tracks.length > 0) {
        markOk(base);
        return tracks;
      }
    } catch {
      markYouTubeInstanceFail(base);
    }
  }
  return [];
}

export async function searchYouTubeTracks(query: string): Promise<ApiTrack[]> {
  const direct = await searchYouTubeWithYtDlp(query);
  if (direct.length > 0) return direct;
  const piped = await searchYouTubePiped(query);
  if (piped.length > 0) return piped;
  return await searchYouTubeInvidious(query);
}

export async function resolveYouTubeAudioStream(videoId: string, skipCache = false): Promise<StreamCacheEntry | null> {
  if (!skipCache) {
    const cached = streamUrlCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }
  }

  // 1) Extract from YouTube directly with yt-dlp
  const directUrl = await extractAudioUrl(videoId);
  if (directUrl) {
    const entry: StreamCacheEntry = {
      url: directUrl,
      mimeType: 'audio/mp4',
      instance: 'yt-dlp',
      expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
    };
    streamUrlCache.set(videoId, entry);
    return entry;
  }

  // 2) Fall back to public relays: Piped audio streams
  const pipedList = sortByHealth(PIPED_INSTANCES);
  for (const base of pipedList.slice(0, 4)) {
    try {
      const data = await fetchJsonWithTimeout(`${base}/streams/${encodeURIComponent(videoId)}`, 5000);
      const audioStreams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      const viable = audioStreams
        .filter((s: any) => s && typeof s.url === 'string' && isSafeHttpsUrl(s.url) && !s.videoOnly)
        .filter((s: any) => {
          const mime = String(s.mimeType || '').toLowerCase();
          return mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') || mime.includes('mpeg');
        })
        .sort((a: any, b: any) => {
          // Prefer m4a/mp4 around 96-160kbps for universal iOS/Safari/Chrome lock-screen playback
          const aM4a = String(a.mimeType || '').includes('mp4') ? 1 : 0;
          const bM4a = String(b.mimeType || '').includes('mp4') ? 1 : 0;
          if (aM4a !== bM4a) return bM4a - aM4a;
          return Math.abs((Number(a.bitrate) || 0) - 128000) - Math.abs((Number(b.bitrate) || 0) - 128000);
        });
      if (viable.length > 0) {
        const picked = viable[0];
        const entry: StreamCacheEntry = {
          url: picked.url,
          mimeType: String(picked.mimeType || 'audio/mp4').split(';')[0],
          instance: base,
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        };
        streamUrlCache.set(videoId, entry);
        markOk(base);
        return entry;
      }
    } catch {
      markYouTubeInstanceFail(base);
    }
  }

  // 3) Invidious adaptive audio streams
  const invList = await getInvidiousInstances();
  for (const base of invList.slice(0, 4)) {
    try {
      const data = await fetchJsonWithTimeout(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`, 5000);
      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const audioOnly = formats
        .filter(
          (f: any) => f && typeof f.url === 'string' && String(f.type || '').startsWith('audio/') && isSafeHttpsUrl(f.url)
        )
        .filter((f: any) => {
          const mime = String(f.type || '').toLowerCase();
          return mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') || mime.includes('mpeg');
        })
        .sort((a: any, b: any) => {
          const aM4a = String(a.type || '').includes('mp4') ? 1 : 0;
          const bM4a = String(b.type || '').includes('mp4') ? 1 : 0;
          if (aM4a !== bM4a) return bM4a - aM4a;
          return Math.abs((Number(a.bitrate) || 0) - 128000) - Math.abs((Number(b.bitrate) || 0) - 128000);
        });
      if (audioOnly.length > 0) {
        const picked = audioOnly[0];
        const entry: StreamCacheEntry = {
          url: picked.url,
          mimeType: String(picked.type || 'audio/mp4').split(';')[0],
          instance: base,
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        };
        streamUrlCache.set(videoId, entry);
        markOk(base);
        return entry;
      }
    } catch {
      markYouTubeInstanceFail(base);
    }
  }

  return null;
}

export async function resolveYouTubeTrackMetadata(videoId: string): Promise<ApiTrack | null> {
  const extracted = await resolveYouTubeMetadataWithYtDlp(videoId);
  if (extracted) return extracted;

  // Try oEmbed first (fast, official, public, no API key required)
  try {
    const oembed = await fetchJsonWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      4000
    );
    if (oembed && oembed.title) {
      let duration = 0;
      const pipedList = sortByHealth(PIPED_INSTANCES);
      for (const base of pipedList.slice(0, 2)) {
        try {
          const d = await fetchJsonWithTimeout(`${base}/streams/${encodeURIComponent(videoId)}`, 3000);
          if (typeof d?.duration === 'number') {
            duration = d.duration;
            markOk(base);
            break;
          }
        } catch {
          markYouTubeInstanceFail(base);
        }
      }
      return {
        id: videoId,
        source: 'youtube',
        title: String(oembed.title).slice(0, 200),
        artist: String(oembed.author_name || 'YouTube Music').slice(0, 120),
        artworkUrl:
          typeof oembed.thumbnail_url === 'string' && isSafeHttpsUrl(oembed.thumbnail_url)
            ? oembed.thumbnail_url
            : ytThumb(videoId),
        duration,
        genre: 'YouTube Music',
        externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
      };
    }
  } catch {
    // Fall through to Piped / Invidious
  }

  const pipedList = sortByHealth(PIPED_INSTANCES);
  for (const base of pipedList.slice(0, 3)) {
    try {
      const data = await fetchJsonWithTimeout(`${base}/streams/${encodeURIComponent(videoId)}`, 4500);
      if (data?.title) {
        markOk(base);
        return {
          id: videoId,
          source: 'youtube',
          title: String(data.title).slice(0, 200),
          artist: String(data.uploader || 'YouTube Music').slice(0, 120),
          artworkUrl:
            typeof data.thumbnailUrl === 'string' && isSafeHttpsUrl(data.thumbnailUrl)
              ? data.thumbnailUrl
              : ytThumb(videoId),
          duration: Math.max(0, Number(data.duration) || 0),
          genre: 'YouTube Music',
          views: typeof data.views === 'number' ? data.views : undefined,
          externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
        };
      }
    } catch {
      markYouTubeInstanceFail(base);
    }
  }

  const invList = await getInvidiousInstances();
  for (const base of invList.slice(0, 3)) {
    try {
      const data = await fetchJsonWithTimeout(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`, 4500);
      if (data?.title) {
        markOk(base);
        return {
          id: videoId,
          source: 'youtube',
          title: String(data.title).slice(0, 200),
          artist: String(data.author || 'YouTube Music').slice(0, 120),
          artworkUrl: ytThumb(videoId),
          duration: Math.max(0, Number(data.lengthSeconds) || 0),
          genre: 'YouTube Music',
          views: typeof data.viewCount === 'number' ? data.viewCount : undefined,
          externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
        };
      }
    } catch {
      markYouTubeInstanceFail(base);
    }
  }

  return null;
}
