import {execFile} from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {promisify} from 'util';
import {YOUTUBE_ID_RE} from '../config.ts';
import {isSafeHttpsUrl} from '../http.ts';
import {type ApiTrack} from '../types.ts';

const run = promisify(execFile);
const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
const MAX_PARALLEL = 3;
const CACHE_DIR = path.join(os.tmpdir(), 'pulselite-yt-audio');
const CACHE_TTL_MS = 1000 * 60 * 30;
const IOS_AUDIO_FORMAT = 'bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio[ext=mp4]/bestaudio';

const VIDEO_CACHE_DIR = path.join(os.tmpdir(), 'pulselite-yt-video');
const VIDEO_CACHE_TTL_MS = 1000 * 60 * 30;
const VIDEO_QUALITIES = [360, 480, 720] as const;

const pendingUrl = new Map<string, Promise<string | null>>();
const pendingFile = new Map<string, Promise<CachedAudioFile | null>>();
const pendingVideo = new Map<string, Promise<CachedVideoFile | null>>();
let activeJobs = 0;
const waitQueue: Array<() => void> = [];

export type VideoQuality = (typeof VIDEO_QUALITIES)[number];

export interface CachedAudioFile {
  filePath: string;
  mimeType: string;
  ext: string;
}

export interface CachedVideoFile {
  filePath: string;
  mimeType: 'video/mp4';
  quality: VideoQuality;
  bytes: number;
  height: number;
}

function ytThumb(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeJobs >= MAX_PARALLEL) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeJobs += 1;
  try {
    return await fn();
  } finally {
    activeJobs -= 1;
    const next = waitQueue.shift();
    if (next) next();
  }
}

function ensureCacheDir(): void {
  fs.mkdirSync(CACHE_DIR, {recursive: true});
}

function mimeFromExt(ext: string): string {
  if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') return 'audio/mp4';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'webm' || ext === 'opus') return 'audio/webm';
  if (ext === 'ogg' || ext === 'oga') return 'audio/ogg';
  if (ext === 'wav') return 'audio/wav';
  return 'application/octet-stream';
}

function findCachedFile(videoId: string): CachedAudioFile | null {
  ensureCacheDir();
  const now = Date.now();
  for (const ext of ['m4a', 'mp4', 'aac', 'mp3', 'webm', 'opus', 'ogg']) {
    const filePath = path.join(CACHE_DIR, `${videoId}.${ext}`);
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size < 1024) continue;
      if (now - stat.mtimeMs > CACHE_TTL_MS) {
        fs.unlinkSync(filePath);
        continue;
      }
      return {filePath, mimeType: mimeFromExt(ext), ext};
    } catch {
      // missing
    }
  }
  return null;
}

function sweepCache(): void {
  try {
    ensureCacheDir();
    const now = Date.now();
    for (const name of fs.readdirSync(CACHE_DIR)) {
      const filePath = path.join(CACHE_DIR, name);
      try {
        const stat = fs.statSync(filePath);
        if (now - stat.mtimeMs > CACHE_TTL_MS) fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

async function extract(videoId: string, retries = 1): Promise<string | null> {
  try {
    const {stdout} = await run(
      YTDLP_PATH,
      [
        '--ignore-config',
        '--no-playlist',
        '--no-warnings',
        '--js-runtimes',
        'node',
        '-f',
        IOS_AUDIO_FORMAT,
        '--get-url',
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      {timeout: 25000, maxBuffer: 2 * 1024 * 1024}
    );
    const url = stdout.trim().split('\n')[0] || '';
    return isSafeHttpsUrl(url) ? url : null;
  } catch (error) {
    const stderr = (error as {stderr?: string}).stderr || (error as Error).message;
    console.warn(`yt-dlp failed for ${videoId}: ${stderr.trim().split('\n').pop()}`);
    return retries > 0 ? extract(videoId, retries - 1) : null;
  }
}

export function extractAudioUrl(videoId: string): Promise<string | null> {
  const existing = pendingUrl.get(videoId);
  if (existing) return existing;
  const job = withSlot(() => extract(videoId)).finally(() => pendingUrl.delete(videoId));
  pendingUrl.set(videoId, job);
  return job;
}

async function downloadAudioFile(videoId: string, retries = 1): Promise<CachedAudioFile | null> {
  const cached = findCachedFile(videoId);
  if (cached) return cached;

  sweepCache();
  ensureCacheDir();
  const outputTemplate = path.join(CACHE_DIR, `${videoId}.%(ext)s`);

  try {
    await run(
      YTDLP_PATH,
      [
        '--ignore-config',
        '--no-playlist',
        '--no-warnings',
        '--js-runtimes',
        'node',
        '--no-mtime',
        '-f',
        IOS_AUDIO_FORMAT,
        '-o',
        outputTemplate,
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      {timeout: 60000, maxBuffer: 4 * 1024 * 1024}
    );
    return findCachedFile(videoId);
  } catch (error) {
    const stderr = (error as {stderr?: string}).stderr || (error as Error).message;
    console.warn(`yt-dlp download failed for ${videoId}: ${stderr.trim().split('\n').pop()}`);
    return retries > 0 ? downloadAudioFile(videoId, retries - 1) : null;
  }
}

export function ensureYouTubeAudioFile(videoId: string, force = false): Promise<CachedAudioFile | null> {
  if (!YOUTUBE_ID_RE.test(videoId)) return Promise.resolve(null);
  if (!force) {
    const cached = findCachedFile(videoId);
    if (cached) return Promise.resolve(cached);
  } else {
    try {
      for (const ext of ['m4a', 'mp4', 'webm', 'opus', 'mp3']) {
        const filePath = path.join(CACHE_DIR, `${videoId}.${ext}`);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
    } catch {
      // ignore
    }
  }

  const existing = pendingFile.get(videoId);
  if (existing) return existing;
  const job = withSlot(() => downloadAudioFile(videoId)).finally(() => pendingFile.delete(videoId));
  pendingFile.set(videoId, job);
  return job;
}

function mapSearchEntry(item: any): ApiTrack | null {
  const id = typeof item?.id === 'string' ? item.id : '';
  if (!YOUTUBE_ID_RE.test(id)) return null;
  const title = String(item.title || item.fulltitle || 'Untitled').slice(0, 200);
  if (!title || title === '[Deleted video]' || title === '[Private video]') return null;
  const artist = String(item.channel || item.uploader || item.creator || 'YouTube Music')
    .replace(/\s*-\s*Topic$/i, '')
    .slice(0, 120);
  const duration = Math.max(0, Number(item.duration) || 0);
  const thumb =
    typeof item.thumbnail === 'string' && isSafeHttpsUrl(item.thumbnail)
      ? item.thumbnail
      : Array.isArray(item.thumbnails) && typeof item.thumbnails.at(-1)?.url === 'string'
        ? item.thumbnails.at(-1).url
        : ytThumb(id);
  return {
    id,
    source: 'youtube',
    title,
    artist,
    artworkUrl: isSafeHttpsUrl(thumb) ? thumb : ytThumb(id),
    duration,
    genre: 'YouTube Music',
    views: typeof item.view_count === 'number' ? item.view_count : undefined,
    externalUrl: `https://music.youtube.com/watch?v=${id}`,
  };
}

export async function searchYouTubeWithYtDlp(query: string, limit = 20): Promise<ApiTrack[]> {
  const clean = query.trim().slice(0, 140);
  if (!clean) return [];
  try {
    const {stdout} = await withSlot(() =>
      run(
        YTDLP_PATH,
        [
          '--ignore-config',
          '--flat-playlist',
          '--skip-download',
          '--no-warnings',
          '--dump-json',
          `ytsearch${Math.max(1, Math.min(limit, 25))}:${clean}`,
        ],
        {timeout: 25000, maxBuffer: 8 * 1024 * 1024}
      )
    );
    const tracks: ApiTrack[] = [];
    for (const line of stdout.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const mapped = mapSearchEntry(JSON.parse(trimmed));
        if (mapped) tracks.push(mapped);
      } catch {
        // skip malformed line
      }
      if (tracks.length >= limit) break;
    }
    return tracks;
  } catch (error) {
    const stderr = (error as {stderr?: string}).stderr || (error as Error).message;
    console.warn(`yt-dlp search failed: ${String(stderr).trim().split('\n').pop()}`);
    return [];
  }
}

export function parseVideoQuality(raw: unknown): VideoQuality {
  const value = Number(raw);
  if (value === 480 || value === 720) return value;
  return 360;
}

function videoCacheKey(videoId: string, quality: VideoQuality): string {
  return `${videoId}_${quality}`;
}

function videoFormatSelector(quality: VideoQuality): string {
  // Prefer H.264 + AAC MP4 so iPhone Safari / Home Screen PWAs can play natively.
  // 360p often has progressive itag 18. 480p/720p are usually DASH and need an ffmpeg merge.
  // Do not use a loose `height<=N` muxed match for 480/720: that would pick 360p itag 18.
  if (quality === 360) {
    return [
      '18',
      'best[height<=360][ext=mp4][vcodec^=avc1][acodec^=mp4a]',
      'bv*[height<=360][vcodec^=avc1][ext=mp4]+ba[ext=m4a]',
      'best[height<=360][ext=mp4]',
    ].join('/');
  }
  const lowerBound = quality === 720 ? 481 : 361;
  return [
    `best[height<=${quality}][height>=${lowerBound}][ext=mp4][vcodec^=avc1][acodec^=mp4a]`,
    `bv*[height<=${quality}][height>=${lowerBound}][vcodec^=avc1][ext=mp4]+ba[ext=m4a]`,
    `bv*[height<=${quality}][height>=${lowerBound}][vcodec^=avc1]+ba[acodec^=mp4a]`,
    `bv*[height<=${quality}][vcodec^=avc1][ext=mp4]+ba[ext=m4a]`,
    `best[height<=${quality}][ext=mp4]`,
    '18',
  ].join('/');
}

function ensureVideoCacheDir(): void {
  fs.mkdirSync(VIDEO_CACHE_DIR, {recursive: true});
}

function findCachedVideo(videoId: string, quality: VideoQuality): CachedVideoFile | null {
  ensureVideoCacheDir();
  const filePath = path.join(VIDEO_CACHE_DIR, `${videoCacheKey(videoId, quality)}.mp4`);
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 8_192) return null;
    if (Date.now() - stat.mtimeMs > VIDEO_CACHE_TTL_MS) {
      fs.unlinkSync(filePath);
      return null;
    }
    return {
      filePath,
      mimeType: 'video/mp4',
      quality,
      bytes: stat.size,
      height: quality,
    };
  } catch {
    return null;
  }
}

function sweepVideoCache(): void {
  try {
    ensureVideoCacheDir();
    const now = Date.now();
    for (const name of fs.readdirSync(VIDEO_CACHE_DIR)) {
      const filePath = path.join(VIDEO_CACHE_DIR, name);
      try {
        const stat = fs.statSync(filePath);
        if (now - stat.mtimeMs > VIDEO_CACHE_TTL_MS) fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

async function remuxFastStart(filePath: string): Promise<void> {
  const tmpPath = `${filePath}.faststart.mp4`;
  try {
    await run(
      'ffmpeg',
      ['-y', '-i', filePath, '-c', 'copy', '-movflags', '+faststart', tmpPath],
      {timeout: 60000, maxBuffer: 2 * 1024 * 1024}
    );
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // keep original file if remux is unavailable
    }
  }
}

async function downloadVideoFile(
  videoId: string,
  quality: VideoQuality,
  retries = 1
): Promise<CachedVideoFile | null> {
  const cached = findCachedVideo(videoId, quality);
  if (cached) return cached;

  sweepVideoCache();
  ensureVideoCacheDir();
  const outputTemplate = path.join(VIDEO_CACHE_DIR, `${videoCacheKey(videoId, quality)}.%(ext)s`);
  const timeout = quality >= 720 ? 180000 : 120000;

  try {
    await run(
      YTDLP_PATH,
      [
        '--ignore-config',
        '--no-playlist',
        '--no-warnings',
        '--js-runtimes',
        'node',
        '--no-mtime',
        '-f',
        videoFormatSelector(quality),
        '--merge-output-format',
        'mp4',
        '-o',
        outputTemplate,
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      {timeout, maxBuffer: 4 * 1024 * 1024}
    );

    const downloaded = findCachedVideo(videoId, quality);
    if (!downloaded) {
      // yt-dlp may keep a non-mp4 extension if merge was skipped.
      for (const ext of ['mp4', 'mkv', 'webm']) {
        const candidate = path.join(VIDEO_CACHE_DIR, `${videoCacheKey(videoId, quality)}.${ext}`);
        if (fs.existsSync(candidate) && ext !== 'mp4') {
          const mp4Path = path.join(VIDEO_CACHE_DIR, `${videoCacheKey(videoId, quality)}.mp4`);
          try {
            await run('ffmpeg', ['-y', '-i', candidate, '-c', 'copy', '-movflags', '+faststart', mp4Path], {
              timeout: 60000,
              maxBuffer: 2 * 1024 * 1024,
            });
            fs.unlinkSync(candidate);
          } catch {
            // ignore and fall through
          }
        }
      }
    }

    const ready = findCachedVideo(videoId, quality);
    if (ready) {
      await remuxFastStart(ready.filePath);
      return findCachedVideo(videoId, quality);
    }
    return retries > 0 ? downloadVideoFile(videoId, quality, retries - 1) : null;
  } catch (error) {
    const stderr = (error as {stderr?: string}).stderr || (error as Error).message;
    console.warn(`yt-dlp video download failed for ${videoId} ${quality}p: ${stderr.trim().split('\n').pop()}`);
    return retries > 0 ? downloadVideoFile(videoId, quality, retries - 1) : null;
  }
}

export function ensureYouTubeVideoFile(
  videoId: string,
  quality: VideoQuality = 360,
  force = false
): Promise<CachedVideoFile | null> {
  if (!YOUTUBE_ID_RE.test(videoId)) return Promise.resolve(null);
  const key = videoCacheKey(videoId, quality);
  if (!force) {
    const cached = findCachedVideo(videoId, quality);
    if (cached) return Promise.resolve(cached);
  } else {
    try {
      const filePath = path.join(VIDEO_CACHE_DIR, `${key}.mp4`);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
  }

  const existing = pendingVideo.get(key);
  if (existing) return existing;
  const job = withSlot(() => downloadVideoFile(videoId, quality)).finally(() => pendingVideo.delete(key));
  pendingVideo.set(key, job);
  return job;
}

export async function resolveYouTubeMetadataWithYtDlp(videoId: string): Promise<ApiTrack | null> {
  if (!YOUTUBE_ID_RE.test(videoId)) return null;
  try {
    const {stdout} = await withSlot(() =>
      run(
        YTDLP_PATH,
        [
          '--ignore-config',
          '--no-playlist',
          '--skip-download',
          '--no-warnings',
          '--dump-json',
          `https://www.youtube.com/watch?v=${videoId}`,
        ],
        {timeout: 25000, maxBuffer: 8 * 1024 * 1024}
      )
    );
    const data = JSON.parse(stdout);
    return mapSearchEntry({
      ...data,
      id: videoId,
      channel: data.channel || data.uploader,
    });
  } catch {
    return null;
  }
}
