import {execFile} from 'child_process';
import {promisify} from 'util';
import {isSafeHttpsUrl} from '../http.ts';

const run = promisify(execFile);
const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
const MAX_PARALLEL = 3;

// Safari requests the same track several times, so share one extraction per video.
const pending = new Map<string, Promise<string | null>>();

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
        // AAC in MP4 is the audio format every iPhone can play.
        '-f',
        'bestaudio[ext=m4a]',
        '--get-url',
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      {timeout: 25000}
    );
    const url = stdout.trim().split('\n')[0] || '';
    return isSafeHttpsUrl(url) ? url : null;
  } catch (error) {
    const stderr = (error as {stderr?: string}).stderr || (error as Error).message;
    console.warn(`yt-dlp failed for ${videoId}: ${stderr.trim().split('\n').pop()}`);
    // YouTube's "not a bot" check is intermittent, so a second attempt often passes.
    return retries > 0 ? extract(videoId, retries - 1) : null;
  }
}

export function extractAudioUrl(videoId: string): Promise<string | null> {
  const existing = pending.get(videoId);
  if (existing) return existing;
  if (pending.size >= MAX_PARALLEL) return Promise.resolve(null);
  const job = extract(videoId).finally(() => pending.delete(videoId));
  pending.set(videoId, job);
  return job;
}
