import express, {type Request, type Response, type Router} from 'express';
import {VALID_ID_RE, YOUTUBE_ID_RE} from '../config.ts';
import {proxyAudioStream} from '../http.ts';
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

export function createMusicRouter(): Router {
  const router = express.Router();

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
          : searchYouTubeTracks(genre && genre.toLowerCase() !== 'all' ? `${genre} music mix` : 'top music hits 2026'),
      ]);

      res.json({
        youtube,
        audius,
        fallbackUsed: source === 'youtube' && youtube.length === 0,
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

    // If user pasted a YouTube URL into search, resolve directly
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

  router.get('/stream/:source/:id', async (req: Request, res: Response) => {
    const source = String(req.params.source);
    const id = String(req.params.id);
    const retry = req.query.retry === '1';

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

      let streamInfo = await resolveYouTubeAudioStream(id, retry);
      if (streamInfo) {
        const ok = await proxyAudioStream(req, res, streamInfo.url, streamInfo.mimeType);
        if (ok) return;
        // Cached URL may have expired — retry once skipping cache
        invalidateYouTubeStreamCache(id);
        markYouTubeInstanceFail(streamInfo.instance);
        streamInfo = await resolveYouTubeAudioStream(id, true);
        if (streamInfo) {
          const retryOk = await proxyAudioStream(req, res, streamInfo.url, streamInfo.mimeType);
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
  });

  return router;
}
