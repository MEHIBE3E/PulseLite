import express, {type Request, type Response, type Router} from 'express';
import {VALID_ID_RE, YOUTUBE_ID_RE} from '../config.ts';
import {applyAudioCorsHeaders, proxyAudioStream, serveLocalAudioFile, serveLocalMediaFile} from '../http.ts';
import {getAudiusStreamUrl, searchAudiusTracks, trendingAudiusTracks} from '../providers/audius.ts';
import {
  extractYouTubeId,
  getYouTubeProviderStatus,
  invalidateYouTubeStreamCache,
  markYouTubeInstanceFail,
  resolveYouTubeAudioStream,
  resolveYouTubeTrackMetadata,
  searchYouTubeTracks,
} from '../providers/youtube.ts';
import {ensureYouTubeAudioFile, ensureYouTubeVideoFile, parseVideoQuality} from '../providers/ytdlp.ts';

function isIosClient(req: Request): boolean {
  const ua = String(req.headers['user-agent'] || '').toLowerCase();
  return /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && ua.includes('mobile'));
}

function isIosPlayableMime(mime: string): boolean {
  const value = mime.toLowerCase();
  return (
    value.includes('mp4') ||
    value.includes('m4a') ||
    value.includes('aac') ||
    value.includes('mpeg') ||
    value.includes('mp3') ||
    value.includes('wav') ||
    value.includes('caf')
  );
}

async function handleAudioStream(req: Request, res: Response): Promise<void> {
  const source = String(req.params.source);
  const id = String(req.params.id);
  const retry = req.query.retry === '1';

  applyAudioCorsHeaders(res);

  if (!VALID_ID_RE.test(id)) {
    res.status(400).json({error: 'Invalid track ID.'});
    return;
  }

  if (source === 'audius') {
    const ok = await proxyAudioStream(req, res, getAudiusStreamUrl(id), 'audio/mpeg');
    if (!ok && !res.headersSent) {
      res.status(502).json({error: 'Audius audio stream unavailable.'});
    }
    return;
  }

  if (source === 'youtube') {
    if (!YOUTUBE_ID_RE.test(id)) {
      res.status(400).json({error: 'Invalid YouTube video ID.'});
      return;
    }

    const cached = await ensureYouTubeAudioFile(id, retry);
    if (cached) {
      if (isIosClient(req) && !isIosPlayableMime(cached.mimeType)) {
        res.status(415).json({
          error: 'This YouTube audio format cannot be played on iPhone or iPad.',
          code: 'YT_AUDIO_UNSUPPORTED',
          videoId: id,
        });
        return;
      }
      if (serveLocalAudioFile(req, res, cached.filePath, cached.mimeType)) return;
    }

    let streamInfo = await resolveYouTubeAudioStream(id, retry);
    if (streamInfo) {
      if (isIosClient(req) && !isIosPlayableMime(streamInfo.mimeType)) {
        invalidateYouTubeStreamCache(id);
        streamInfo = await resolveYouTubeAudioStream(id, true);
      }
    }
    if (streamInfo && (!isIosClient(req) || isIosPlayableMime(streamInfo.mimeType))) {
      const ok = await proxyAudioStream(req, res, streamInfo.url, streamInfo.mimeType, {
        throttleSafeRanges: true,
      });
      if (ok) return;
      invalidateYouTubeStreamCache(id);
      markYouTubeInstanceFail(streamInfo.instance);
      streamInfo = await resolveYouTubeAudioStream(id, true);
      if (streamInfo && (!isIosClient(req) || isIosPlayableMime(streamInfo.mimeType))) {
        const retryOk = await proxyAudioStream(req, res, streamInfo.url, streamInfo.mimeType, {
          throttleSafeRanges: true,
        });
        if (retryOk) return;
      }
    }

    if (!res.headersSent) {
      res.status(503).json({
        error: 'Background audio stream is temporarily unavailable on public YouTube Music relays.',
        code: 'YT_AUDIO_UNAVAILABLE',
        videoId: id,
      });
    }
    return;
  }

  res.status(400).json({error: 'Unsupported audio source.'});
}

export function createMusicRouter(): Router {
  const router = express.Router();

  router.use((req, res, next) => {
    if (req.path.startsWith('/stream/') || req.path.startsWith('/video/')) {
      applyAudioCorsHeaders(res);
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  router.get('/status', async (_req: Request, res: Response) => {
    const yt = await getYouTubeProviderStatus();
    res.json({
      youtubePipedCount: yt.pipedCount,
      youtubeInvidiousCount: yt.invidiousCount,
      audiusAvailable: true,
    });
  });

  router.get('/trending', async (req: Request, res: Response) => {
    const source = String(req.query.source || 'all');
    const genre = typeof req.query.genre === 'string' ? req.query.genre.slice(0, 60) : '';

    try {
      const [audius, youtube] = await Promise.all([
        source === 'youtube' ? Promise.resolve([]) : trendingAudiusTracks(genre),
        source === 'audius'
          ? Promise.resolve([])
          : searchYouTubeTracks(
              genre && genre.toLowerCase() !== 'all' ? `${genre} official audio song` : 'popular songs official audio'
            ),
      ]);

      const songLikeYoutube = youtube.filter((track) => track.duration === 0 || track.duration <= 12 * 60);

      res.json({
        youtube: songLikeYoutube.length > 0 ? songLikeYoutube : youtube,
        audius,
        fallbackUsed: source !== 'audius' && songLikeYoutube.length === 0 && audius.length > 0,
      });
    } catch {
      res.status(502).json({error: 'Unable to load music catalog right now.'});
    }
  });

  router.get('/search', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim().slice(0, 140);
    const source = String(req.query.source || 'youtube');
    if (!q) {
      res.json({tracks: [], youtubeCount: 0, audiusCount: 0});
      return;
    }

    const directId = extractYouTubeId(q);
    if (directId) {
      const resolved = await resolveYouTubeTrackMetadata(directId);
      res.json({
        tracks: resolved ? [resolved] : [],
        youtubeCount: resolved ? 1 : 0,
        audiusCount: 0,
        directUrlMatch: true,
      });
      return;
    }

    try {
      if (source === 'audius') {
        const tracks = await searchAudiusTracks(q);
        res.json({tracks, youtubeCount: 0, audiusCount: tracks.length});
        return;
      }

      if (source === 'youtube') {
        const yt = await searchYouTubeTracks(q);
        if (yt.length > 0) {
          res.json({tracks: yt, youtubeCount: yt.length, audiusCount: 0});
          return;
        }
        const backup = await searchAudiusTracks(q);
        res.json({tracks: backup, youtubeCount: 0, audiusCount: backup.length, fallbackUsed: true});
        return;
      }

      const [yt, audius] = await Promise.all([searchYouTubeTracks(q), searchAudiusTracks(q)]);
      res.json({
        tracks: [...yt, ...audius],
        youtubeCount: yt.length,
        audiusCount: audius.length,
      });
    } catch {
      res.status(502).json({error: 'Search failed. Please try again.'});
    }
  });

  router.get('/resolve', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim().slice(0, 400);
    const videoId = extractYouTubeId(rawUrl);
    if (!videoId) {
      res.status(400).json({error: 'Please enter a valid YouTube or YouTube Music link.'});
      return;
    }
    const track = await resolveYouTubeTrackMetadata(videoId);
    if (!track) {
      res.status(404).json({error: 'Could not find metadata for that video link.'});
      return;
    }
    res.json({track});
  });

  router.get('/stream/:source/:id', (req, res) => {
    void handleAudioStream(req, res);
  });
  router.head('/stream/:source/:id', (req, res) => {
    void handleAudioStream(req, res);
  });

  router.get('/video/:id/meta', (req, res) => {
    void handleVideoMeta(req, res);
  });
  router.get('/video/:id', (req, res) => {
    void handleVideoStream(req, res);
  });
  router.head('/video/:id', (req, res) => {
    void handleVideoStream(req, res);
  });

  return router;
}

async function handleVideoMeta(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  applyAudioCorsHeaders(res);
  if (!YOUTUBE_ID_RE.test(id)) {
    res.status(400).json({error: 'Invalid YouTube video ID.'});
    return;
  }
  const quality = parseVideoQuality(req.query.quality);
  const cached = await ensureYouTubeVideoFile(id, quality, req.query.retry === '1');
  if (!cached) {
    res.status(503).json({
      error: 'Music video is temporarily unavailable.',
      code: 'YT_VIDEO_UNAVAILABLE',
      videoId: id,
    });
    return;
  }
  res.json({
    videoId: id,
    quality: cached.quality,
    height: cached.height,
    bytes: cached.bytes,
    mimeType: cached.mimeType,
    dataSaver: cached.quality === 360,
    label: cached.quality === 360 ? '360p Data Saver' : `${cached.quality}p`,
  });
}

async function handleVideoStream(req: Request, res: Response): Promise<void> {
  const id = String(req.params.id);
  applyAudioCorsHeaders(res);
  if (!YOUTUBE_ID_RE.test(id)) {
    res.status(400).json({error: 'Invalid YouTube video ID.'});
    return;
  }

  const quality = parseVideoQuality(req.query.quality);
  const cached = await ensureYouTubeVideoFile(id, quality, req.query.retry === '1');
  if (cached && serveLocalMediaFile(req, res, cached.filePath, 'video/mp4', {kind: 'video'})) {
    return;
  }

  if (!res.headersSent) {
    res.status(503).json({
      error: 'Music video stream is temporarily unavailable.',
      code: 'YT_VIDEO_UNAVAILABLE',
      videoId: id,
    });
  }
}
