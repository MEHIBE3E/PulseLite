import {type Request, type Response} from 'express';
import fs from 'fs';
import {Readable} from 'stream';

const PRIVATE_HOST_RE =
  /^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i;

function isPrivateHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (PRIVATE_HOST_RE.test(h) || h === '::1' || h === '0.0.0.0') return true;
  if (h.startsWith('127.') || h.startsWith('10.') || h.startsWith('192.168.') || h.startsWith('169.254.')) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  return false;
}

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateHostname(parsed.hostname)) return false;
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
const PROXY_HEADER_TIMEOUT_MS = 25000;

export function applyAudioCorsHeaders(res: Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept, Origin');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges, Content-Type');
}

function capRange(range: string): string {
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) return range;
  const start = Number(match[1]);
  const last = start + MAX_RANGE_BYTES - 1;
  return `bytes=${start}-${match[2] ? Math.min(Number(match[2]), last) : last}`;
}

function parseContentRangeTotal(contentRange: string | null): number | null {
  if (!contentRange) return null;
  const match = /\/(\d+)\s*$/.exec(contentRange);
  if (!match) return null;
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

function normalizeAudioMime(raw: string | null, fallback: string): string {
  const mime = String(raw || fallback || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (mime === 'audio/mp3' || mime === 'audio/x-mp3') return 'audio/mpeg';
  if (mime === 'audio/m4a' || mime === 'audio/x-m4a' || mime === 'audio/aacp') return 'audio/mp4';
  if (mime === 'video/mp4' && fallback.startsWith('audio/')) return fallback;
  return mime || fallback;
}

async function fetchFollowingSafeRedirects(
  startUrl: string,
  init: RequestInit,
  hops = 0
): Promise<globalThis.Response> {
  if (!isSafeHttpsUrl(startUrl) || hops > 5) {
    throw new Error('Unsafe audio URL');
  }
  const upstream = await fetch(startUrl, {...init, redirect: 'manual'});
  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get('location');
    if (!location) throw new Error('Redirect missing Location');
    const next = new URL(location, startUrl).toString();
    return fetchFollowingSafeRedirects(next, init, hops + 1);
  }
  return upstream;
}

function abortWhenClientGone(req: Request, res: Response, controller: AbortController): void {
  const abort = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', abort);
  req.on('aborted', abort);
}

export async function proxyAudioStream(
  req: Request,
  res: Response,
  targetUrl: string,
  fallbackMime: string,
  options?: {throttleSafeRanges?: boolean}
): Promise<boolean> {
  if (!isSafeHttpsUrl(targetUrl)) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROXY_HEADER_TIMEOUT_MS);
  abortWhenClientGone(req, res, controller);

  try {
    const clientRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const throttleSafeRanges = Boolean(options?.throttleSafeRanges);
    const upstreamHeaders: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: '*/*',
    };

    // YouTube googlevideo throttles open-ended ranges; other origins can honor the client Range as-is.
    if (clientRange) {
      upstreamHeaders.Range = throttleSafeRanges ? capRange(clientRange) : clientRange;
    } else if (throttleSafeRanges) {
      upstreamHeaders.Range = `bytes=0-${MAX_RANGE_BYTES - 1}`;
    }

    const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
    let upstream = await fetchFollowingSafeRedirects(targetUrl, {
      method,
      signal: controller.signal,
      headers: upstreamHeaders,
    });

    // Some CDNs reject HEAD; fall back to GET for header probing.
    if (method === 'HEAD' && (!upstream.ok && upstream.status !== 206)) {
      upstream = await fetchFollowingSafeRedirects(targetUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: upstreamHeaders,
      });
    }
    clearTimeout(timeout);

    if (!upstream.ok && upstream.status !== 206) {
      return false;
    }

    applyAudioCorsHeaders(res);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', normalizeAudioMime(upstream.headers.get('content-type'), fallbackMime));
    res.setHeader('Cache-Control', 'no-store');

    const contentRange = upstream.headers.get('content-range');
    const contentLength = upstream.headers.get('content-length');
    const totalFromRange = parseContentRangeTotal(contentRange);

    if (clientRange) {
      res.status(upstream.status === 206 ? 206 : 200);
      if (contentRange) res.setHeader('Content-Range', contentRange);
      if (contentLength) res.setHeader('Content-Length', contentLength);
    } else if (upstream.status === 206 && throttleSafeRanges && totalFromRange) {
      // Client asked for the full resource. Stitch capped upstream ranges into a 200 body.
      res.status(200);
      res.setHeader('Content-Length', String(totalFromRange));
      if (req.method === 'HEAD') {
        res.end();
        return true;
      }
      await pipeFullResourceFromRanges(req, res, targetUrl, upstream, totalFromRange, controller);
      return true;
    } else {
      res.status(200);
      if (contentLength) res.setHeader('Content-Length', contentLength);
      else if (totalFromRange) res.setHeader('Content-Length', String(totalFromRange));
    }

    if (req.method === 'HEAD') {
      res.end();
      return true;
    }

    if (!upstream.body) {
      res.end();
      return true;
    }
    await pipeWebBody(upstream.body, res);
    return true;
  } catch {
    clearTimeout(timeout);
    return false;
  }
}

async function pipeWebBody(body: ReadableStream<Uint8Array>, res: Response): Promise<void> {
  const nodeStream = Readable.fromWeb(body as any);
  await new Promise<void>((resolve, reject) => {
    nodeStream.on('error', (err) => {
      if (!res.headersSent) res.status(502);
      res.destroy();
      reject(err);
    });
    res.on('close', () => nodeStream.destroy());
    nodeStream.pipe(res);
    res.on('finish', () => resolve());
    res.on('close', () => resolve());
  });
}

async function pipeFullResourceFromRanges(
  req: Request,
  res: Response,
  targetUrl: string,
  first: globalThis.Response,
  total: number,
  controller: AbortController
): Promise<void> {
  let offset = 0;
  let current: globalThis.Response | null = first;

  while (offset < total && !controller.signal.aborted && !res.destroyed) {
    if (!current?.body) break;
    const buf = Buffer.from(await current.arrayBuffer());
    if (buf.length === 0) break;
    const ok = res.write(buf);
    offset += buf.length;
    if (!ok) {
      await new Promise<void>((resolve) => res.once('drain', () => resolve()));
    }
    if (offset >= total) break;

    const end = Math.min(total - 1, offset + MAX_RANGE_BYTES - 1);
    current = await fetchFollowingSafeRedirects(targetUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*',
        Range: `bytes=${offset}-${end}`,
      },
    });
    if (!current.ok && current.status !== 206) break;
  }

  if (!res.writableEnded) res.end();
}

interface ByteRange {
  start: number;
  end: number;
}

export function parseByteRange(rangeHeader: string | undefined, size: number): ByteRange | 'unsatisfiable' | null {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return 'unsatisfiable';
  const hasStart = match[1] !== '';
  const hasEnd = match[2] !== '';
  if (!hasStart && !hasEnd) return 'unsatisfiable';

  let start: number;
  let end: number;
  if (!hasStart) {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = hasEnd ? Number(match[2]) : size - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
    return 'unsatisfiable';
  }
  return {start, end: Math.min(end, size - 1)};
}

export function serveLocalMediaFile(
  req: Request,
  res: Response,
  filePath: string,
  mimeType: string,
  options?: {kind?: 'audio' | 'video'}
): boolean {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size <= 0) return false;

  applyAudioCorsHeaders(res);
  res.setHeader('Accept-Ranges', 'bytes');
  const kind = options?.kind || (mimeType.startsWith('video/') ? 'video' : 'audio');
  res.setHeader(
    'Content-Type',
    kind === 'video' ? 'video/mp4' : normalizeAudioMime(mimeType, 'audio/mp4')
  );
  res.setHeader('Cache-Control', 'private, max-age=120');

  const range = parseByteRange(typeof req.headers.range === 'string' ? req.headers.range : undefined, stat.size);
  if (range === 'unsatisfiable') {
    res.status(416);
    res.setHeader('Content-Range', `bytes */${stat.size}`);
    res.end();
    return true;
  }

  const start = range ? range.start : 0;
  const end = range ? range.end : stat.size - 1;
  const chunkSize = end - start + 1;

  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
  } else {
    res.status(200);
  }
  res.setHeader('Content-Length', String(chunkSize));

  if (req.method === 'HEAD') {
    res.end();
    return true;
  }

  const stream = fs.createReadStream(filePath, {start, end});
  stream.on('error', () => {
    if (!res.headersSent) res.status(500);
    res.destroy();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
  return true;
}

export function serveLocalAudioFile(req: Request, res: Response, filePath: string, mimeType: string): boolean {
  return serveLocalMediaFile(req, res, filePath, mimeType, {kind: 'audio'});
}
