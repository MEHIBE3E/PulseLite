import {isSafeHttpsUrl} from './http.ts';

function parseInstanceEnv(envValue: string | undefined, fallback: string[]): string[] {
  if (!envValue) return [...fallback];
  const parsed = envValue
    .split(',')
    .map((entry) => entry.trim().replace(/\/$/, ''))
    .filter((entry) => entry.length > 0 && isSafeHttpsUrl(entry));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...fallback];
}

export const PORT = Number(process.env.PORT || 3000);
export const IS_PROD = process.env.NODE_ENV === 'production';

export const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,80}$/;
export const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export const AUDIUS_APP_NAME = 'pulselite_music';
export const STREAM_CACHE_TTL_MS = 1000 * 60 * 25;
export const INVIDIOUS_REFRESH_TTL_MS = 1000 * 60 * 15;

const DEFAULT_PIPED_LIST: string[] = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
  'https://pipedapi.tokhmi.xyz',
  'https://pipedapi.in.projectsegfau.lt',
  'https://pipedapi.moomoo.me',
];

const DEFAULT_INVIDIOUS_LIST: string[] = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
  'https://invidious.f5.si',
  'https://iv.ggtyler.dev',
];

export const PIPED_INSTANCES: string[] = parseInstanceEnv(process.env.PIPED_INSTANCES, DEFAULT_PIPED_LIST);
export const DEFAULT_INVIDIOUS_INSTANCES: string[] = parseInstanceEnv(
  process.env.INVIDIOUS_INSTANCES,
  DEFAULT_INVIDIOUS_LIST
);
