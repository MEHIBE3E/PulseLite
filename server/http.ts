import {type Request, type Response} from 'express';
import {Readable} from 'stream';

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block localhost/private IP ranges to avoid SSRF
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PulseLiteMusic/1.0 (+https://example.local)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const MAX_RANGE_BYTES = 10 * 1024 * 1024;

// YouTube throttles open-ended and very large ranges. Players ask for the rest after a shorter 206.
function capRange(range: string): string {
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return range;
  const start = Number(match[1]);
  const last = start + MAX_RANGE_BYTES - 1;
  return `bytes=${start}-${match[2] ? Math.min(Number(match[2]), last) : last}`;
}

export async function proxyAudioStream(
  req: Request,
  res: Response,
  targetUrl: string,
  fallbackMime: string
): Promise<boolean> {
  if (!isSafeHttpsUrl(targetUrl)) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  req.on('close', () => controller.abort());

  try {
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (compatible; PulseLiteMusic/1.0)',
    };
    // YouTube throttles requests without a Range header to a trickle, so always send one.
    const clientRange = typeof req.headers.range === 'string' ? req.headers.range : '';
    upstreamHeaders['Range'] = clientRange ? capRange(clientRange) : 'bytes=0-';

    const upstream = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: upstreamHeaders,
    });
    clearTimeout(timeout);

    if (!upstream.ok && upstream.status !== 206) {
      return false;
    }

    res.status(!clientRange && upstream.status === 206 ? 200 : upstream.status);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Content-Type', upstream.headers.get('content-type') || fallbackMime);
    res.setHeader('Cache-Control', 'no-store');

    const contentRange = upstream.headers.get('content-range');
    if (contentRange && clientRange) res.setHeader('Content-Range', contentRange);
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);

    if (!upstream.body) {
      res.end();
      return true;
    }
    const nodeStream = Readable.fromWeb(upstream.body as any);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    nodeStream.pipe(res);
    return true;
  } catch {
    clearTimeout(timeout);
    return false;
  }
}
