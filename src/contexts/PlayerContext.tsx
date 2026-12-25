import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {EQ_BANDS, EQ_PRESETS} from '../lib/eqPresets';
import {getLocalAudioBlobUrl} from '../lib/localAudioDb';
import {fetchVideoMeta, getFallbackArtwork, getStreamUrl, getVideoStreamUrl} from '../lib/musicApi';
import {
  getTrackKey,
  type EqPresetId,
  type PlaybackMode,
  type PlayerTab,
  type RepeatMode,
  type StreamErrorState,
  type Track,
  type VideoQuality,
} from '../types/music';
import {useLibrary} from './LibraryContext';

const VIDEO_QUALITY_KEY = 'pulselite_video_quality_v1';

interface LoadAudioOptions {
  startAt?: number;
  autoplay?: boolean;
}

interface PlayerContextValue {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackMode: PlaybackMode;
  playbackRate: number;
  eqBands: [number, number, number, number, number];
  eqPreset: EqPresetId;
  audioOnly: boolean;
  oledMode: boolean;
  sleepTimerMinutes: number;
  sleepTimerEnd: number | null;
  streamError: StreamErrorState | null;
  nowPlayingOpen: boolean;
  playerTab: PlayerTab;
  eqAvailable: boolean;
  videoQuality: VideoQuality;
  videoEngineActive: boolean;
  videoBackgroundAudio: boolean;
  videoNeedsGesture: boolean;
  videoBytes: number | null;
  pipSupported: boolean;
  playTrack: (track: Track, newQueue?: Track[], startMode?: PlaybackMode) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  togglePlayPause: () => void;
  playNext: () => void;
  playPrevious: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setPlaybackMode: (mode: PlaybackMode) => void;
  setPlaybackRate: (rate: number) => void;
  setEqBand: (index: number, gainDb: number) => void;
  applyEqPreset: (presetId: Exclude<EqPresetId, 'custom'>) => void;
  setAudioOnly: (enabled: boolean) => void;
  setOledMode: (enabled: boolean) => void;
  setSleepTimer: (minutes: number) => void;
  retryStream: () => void;
  setNowPlayingOpen: (open: boolean) => void;
  setPlayerTab: (tab: PlayerTab) => void;
  setVideoQuality: (quality: VideoQuality) => void;
  setVideoStage: (el: HTMLElement | null) => void;
  togglePictureInPicture: () => void;
  resumeVideoFromGesture: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && navigator.maxTouchPoints > 1);
}

function readStoredVideoQuality(): VideoQuality {
  try {
    const raw = Number(localStorage.getItem(VIDEO_QUALITY_KEY));
    if (raw === 480 || raw === 720) return raw;
  } catch {
    // ignore
  }
  return 360;
}

function applyPitchPreservation(media: HTMLMediaElement): void {
  const pitchAware = media as HTMLMediaElement & {
    preservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
    mozPreservesPitch?: boolean;
  };
  if ('preservesPitch' in pitchAware) pitchAware.preservesPitch = true;
  if ('webkitPreservesPitch' in pitchAware) pitchAware.webkitPreservesPitch = true;
  if ('mozPreservesPitch' in pitchAware) pitchAware.mozPreservesPitch = true;
}

export const PlayerProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const {prefs, updatePrefs, recordPlayHistory} = useLibrary();

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [playbackMode, setPlaybackModeState] = useState<PlaybackMode>('audio');
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState(0);
  const [sleepTimerEnd, setSleepTimerEnd] = useState<number | null>(null);
  const [streamError, setStreamError] = useState<StreamErrorState | null>(null);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [playerTab, setPlayerTab] = useState<PlayerTab>('upNext');
  const [eqAvailable, setEqAvailable] = useState(true);
  const [videoQuality, setVideoQualityState] = useState<VideoQuality>(() =>
    typeof localStorage === 'undefined' ? 360 : readStoredVideoQuality()
  );
  const [videoEngineActive, setVideoEngineActive] = useState(false);
  const [videoBackgroundAudio, setVideoBackgroundAudio] = useState(false);
  const [videoNeedsGesture, setVideoNeedsGesture] = useState(false);
  const [videoBytes, setVideoBytes] = useState<number | null>(null);
  const [pipSupported, setPipSupported] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoStageRef = useRef<HTMLElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const activeBlobUrlRef = useRef<string | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  const queueRef = useRef<Track[]>([]);
  const queueIndexRef = useRef<number>(-1);
  const shuffleRef = useRef(false);
  const repeatRef = useRef<RepeatMode>('off');
  const sleepTimerMinutesRef = useRef(0);
  const playbackModeRef = useRef<PlaybackMode>('audio');
  const streamErrorRef = useRef<StreamErrorState | null>(null);
  const playGenerationRef = useRef(0);
  const iosUnlockedRef = useRef(false);
  const videoQualityRef = useRef<VideoQuality>(videoQuality);
  const videoEngineActiveRef = useRef(false);
  const nowPlayingOpenRef = useRef(false);
  const oledModeRef = useRef(prefs.oledSaverMode);
  const isPlayingRef = useRef(false);
  const pipActiveRef = useRef(false);
  const volumeRef = useRef(0.9);
  const mutedRef = useRef(false);
  const playbackRateRef = useRef(prefs.playbackRate);
  const syncingEngineRef = useRef(false);
  const playNextRef = useRef<() => void>(() => undefined);
  const syncPlaybackEngineRef = useRef<() => Promise<void>>(async () => undefined);

  currentTrackRef.current = currentTrack;
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;
  sleepTimerMinutesRef.current = sleepTimerMinutes;
  playbackModeRef.current = playbackMode;
  streamErrorRef.current = streamError;
  videoQualityRef.current = videoQuality;
  videoEngineActiveRef.current = videoEngineActive;
  nowPlayingOpenRef.current = nowPlayingOpen;
  oledModeRef.current = prefs.oledSaverMode;
  isPlayingRef.current = isPlaying;
  volumeRef.current = volume;
  mutedRef.current = isMuted;
  playbackRateRef.current = prefs.playbackRate;

  const unlockIosAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || iosUnlockedRef.current || !isIOSDevice()) return;
    iosUnlockedRef.current = true;
    if (!audio.getAttribute('src')) {
      audio.src =
        'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
    }
    const playAttempt = audio.play();
    if (playAttempt) {
      void playAttempt
        .then(() => {
          if (!currentTrackRef.current && audio.src.startsWith('data:audio/wav')) audio.pause();
        })
        .catch(() => {
          iosUnlockedRef.current = false;
        });
    }
  }, []);

  const ensureAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || audioCtxRef.current) return;
    if (isIOSDevice()) {
      setEqAvailable(false);
      return;
    }
    try {
      const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!Ctx) {
        setEqAvailable(false);
        return;
      }
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(audio);
      const filters = EQ_BANDS.map((band, idx) => {
        const filter = ctx.createBiquadFilter();
        if (idx === 0) filter.type = 'lowshelf';
        else if (idx === EQ_BANDS.length - 1) filter.type = 'highshelf';
        else filter.type = 'peaking';
        filter.frequency.value = band.freq;
        filter.Q.value = idx === 0 || idx === EQ_BANDS.length - 1 ? 0.7 : 1.1;
        filter.gain.value = prefs.eqBands[idx] || 0;
        return filter;
      });
      let node: AudioNode = source;
      for (const f of filters) {
        node.connect(f);
        node = f;
      }
      node.connect(ctx.destination);
      audioCtxRef.current = ctx;
      filtersRef.current = filters;
      setEqAvailable(true);
    } catch {
      setEqAvailable(false);
    }
  }, [prefs.eqBands]);

  useEffect(() => {
    if (isIOSDevice()) {
      setEqAvailable(false);
      return;
    }
    const hasCustomEq = prefs.eqBands.some((gain) => Math.abs(gain) > 0.01);
    if (hasCustomEq && !audioCtxRef.current) {
      ensureAudioGraph();
    }
    filtersRef.current.forEach((filter, idx) => {
      filter.gain.value = prefs.eqBands[idx] || 0;
    });
  }, [ensureAudioGraph, prefs.eqBands]);

  const updateMediaSessionPosition = useCallback((pos: number, dur: number, rate: number) => {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    if (!Number.isFinite(dur) || dur <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: rate,
        position: Math.max(0, Math.min(dur, pos)),
      });
    } catch {
      // Ignore position clamping errors on some browsers
    }
  }, []);

  const getActiveMedia = useCallback((): HTMLMediaElement | null => {
    if (videoEngineActiveRef.current && videoRef.current) return videoRef.current;
    return audioRef.current;
  }, []);

  const readCurrentTime = useCallback((): number => {
    const media = getActiveMedia();
    if (media && Number.isFinite(media.currentTime)) return media.currentTime;
    return 0;
  }, [getActiveMedia]);

  const mountVideoElement = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const stage = videoStageRef.current;
    const showOnStage = Boolean(stage && playbackModeRef.current === 'video' && nowPlayingOpenRef.current);
    if (showOnStage && stage) {
      video.className = '';
      video.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;';
      if (video.parentElement !== stage) stage.appendChild(video);
      return;
    }
    video.className = '';
    video.style.cssText =
      'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0.01;pointer-events:none;';
    if (video.parentElement !== document.body) document.body.appendChild(video);
  }, []);

  const unloadVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.removeAttribute('src');
    video.removeAttribute('srcObject');
    video.load();
    videoEngineActiveRef.current = false;
    setVideoEngineActive(false);
  }, []);

  const canUseVideoEngine = useCallback((): boolean => {
    const track = currentTrackRef.current;
    if (!track || track.source !== 'youtube') return false;
    if (playbackModeRef.current !== 'video') return false;
    if (oledModeRef.current) return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible' && !pipActiveRef.current) {
      return false;
    }
    if (!nowPlayingOpenRef.current && !pipActiveRef.current) return false;
    return true;
  }, []);

  const loadAndPlayAudio = useCallback(
    async (track: Track, retry = false, options: LoadAudioOptions = {}) => {
      const audio = audioRef.current;
      if (!audio) return;

      const startAt = Math.max(0, options.startAt || 0);
      const autoplay = options.autoplay !== false;
      const generation = ++playGenerationRef.current;
      setStreamError(null);
      setIsBuffering(autoplay);
      if (startAt <= 0) setCurrentTime(0);
      else setCurrentTime(startAt);
      setDuration(track.duration || 0);

      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }

      let srcUrl = '';
      if (track.source === 'local') {
        const blobUrl = await getLocalAudioBlobUrl(track.id);
        if (generation !== playGenerationRef.current) return;
        if (!blobUrl) {
          setIsBuffering(false);
          setIsPlaying(false);
          setStreamError({
            trackKey: getTrackKey(track),
            message: 'This local MP3 file is not stored on this device.',
            canRetry: false,
            canSwitchVideo: false,
          });
          return;
        }
        activeBlobUrlRef.current = blobUrl;
        srcUrl = blobUrl;
      } else {
        srcUrl = getStreamUrl(track, retry);
      }

      if (!isIOSDevice()) {
        const hasCustomEq = prefs.eqBands.some((gain) => Math.abs(gain) > 0.01);
        if (hasCustomEq) ensureAudioGraph();
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => undefined);
        }
        audio.crossOrigin = track.source === 'local' ? null : 'anonymous';
      } else {
        audio.removeAttribute('crossorigin');
      }

      audio.src = srcUrl;
      audio.playbackRate = playbackRateRef.current;
      audio.volume = mutedRef.current ? 0 : volumeRef.current;
      applyPitchPreservation(audio);
      audio.load();

      const applyStart = () => {
        if (startAt > 0 && Number.isFinite(audio.duration)) {
          audio.currentTime = Math.min(startAt, Math.max(0, audio.duration - 0.25));
        } else if (startAt > 0) {
          audio.currentTime = startAt;
        }
      };
      if (audio.readyState >= 1) applyStart();
      else audio.addEventListener('loadedmetadata', applyStart, {once: true});

      if (!autoplay) {
        setIsBuffering(false);
        return;
      }

      try {
        await audio.play();
        if (generation !== playGenerationRef.current) return;
        setIsPlaying(true);
        setIsBuffering(false);
      } catch (err) {
        if (generation !== playGenerationRef.current) return;
        const errName = (err as {name?: string})?.name;
        if (errName === 'AbortError') return;
        setIsBuffering(false);
        setIsPlaying(false);
        setStreamError({
          trackKey: getTrackKey(track),
          message:
            errName === 'NotAllowedError'
              ? 'Tap Play to start audio playback on iPhone Safari.'
              : track.source === 'youtube'
                ? 'Public YouTube Music audio relays are busy for this track right now.'
                : 'Unable to play this audio stream right now.',
          canRetry: track.source !== 'local',
          canSwitchVideo: track.source === 'youtube',
        });
      }
    },
    [ensureAudioGraph, prefs.eqBands]
  );

  const startVideoEngine = useCallback(
    async (track: Track, startAt: number, autoplay: boolean, retry = false) => {
      const video = videoRef.current;
      if (!video || track.source !== 'youtube') return false;

      const generation = ++playGenerationRef.current;
      audioRef.current?.pause();
      setStreamError(null);
      setIsBuffering(autoplay);
      setVideoNeedsGesture(false);
      setCurrentTime(startAt);
      mountVideoElement();

      const src = getVideoStreamUrl(track.id, videoQualityRef.current, retry);
      if (video.getAttribute('src') !== src) {
        video.src = src;
        video.load();
      }
      video.playbackRate = playbackRateRef.current;
      video.volume = mutedRef.current ? 0 : volumeRef.current;
      video.muted = mutedRef.current;
      applyPitchPreservation(video);

      const applyStart = () => {
        if (startAt > 0) {
          const max = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.25) : startAt;
          video.currentTime = Math.min(startAt, max || startAt);
        }
      };
      if (video.readyState >= 1) applyStart();
      else video.addEventListener('loadedmetadata', applyStart, {once: true});

      videoEngineActiveRef.current = true;
      setVideoEngineActive(true);
      setVideoBackgroundAudio(false);

      void fetchVideoMeta(track.id, videoQualityRef.current).then((meta) => {
        if (meta && currentTrackRef.current?.id === track.id) setVideoBytes(meta.bytes);
      });

      if (!autoplay) {
        setIsBuffering(false);
        return true;
      }

      try {
        await video.play();
        if (generation !== playGenerationRef.current) return true;
        setIsPlaying(true);
        setIsBuffering(false);
        return true;
      } catch (err) {
        if (generation !== playGenerationRef.current) return false;
        const errName = (err as {name?: string})?.name;
        if (errName === 'AbortError') return false;
        if (errName === 'NotAllowedError') {
          setVideoNeedsGesture(true);
          setIsBuffering(false);
          return false;
        }
        setIsBuffering(false);
        setStreamError({
          trackKey: getTrackKey(track),
          message: 'This music video could not be loaded. Audio playback is still available.',
          canRetry: true,
          canSwitchVideo: false,
        });
        return false;
      }
    },
    [mountVideoElement]
  );

  const fallbackToAudio = useCallback(
    async (reason: 'background' | 'oled' | 'closed' | 'audio') => {
      const track = currentTrackRef.current;
      const startAt = readCurrentTime();
      const shouldPlay = isPlayingRef.current;
      unloadVideo();
      setVideoBackgroundAudio(reason === 'background' || reason === 'oled' || reason === 'closed');
      setVideoNeedsGesture(false);
      if (!track) return;
      await loadAndPlayAudio(track, false, {startAt, autoplay: shouldPlay});
    },
    [loadAndPlayAudio, readCurrentTime, unloadVideo]
  );

  const syncPlaybackEngine = useCallback(async () => {
    if (syncingEngineRef.current) return;
    const track = currentTrackRef.current;
    if (!track) return;
    syncingEngineRef.current = true;
    try {
      if (canUseVideoEngine()) {
        if (!videoEngineActiveRef.current) {
          const startAt = audioRef.current?.currentTime || 0;
          const ok = await startVideoEngine(track, startAt, isPlayingRef.current);
          if (!ok && !videoNeedsGesture) {
            await fallbackToAudio('audio');
            setPlaybackModeState('audio');
          }
        } else {
          mountVideoElement();
        }
        return;
      }

      if (videoEngineActiveRef.current || (playbackModeRef.current === 'video' && track.source === 'youtube')) {
        const hidden = typeof document !== 'undefined' && document.visibilityState !== 'visible';
        const reason = oledModeRef.current ? 'oled' : hidden ? 'background' : nowPlayingOpenRef.current ? 'audio' : 'closed';
        if (videoEngineActiveRef.current || !audioRef.current?.src) {
          await fallbackToAudio(playbackModeRef.current === 'video' ? reason : 'audio');
        }
      }
    } finally {
      syncingEngineRef.current = false;
    }
  }, [canUseVideoEngine, fallbackToAudio, mountVideoElement, startVideoEngine, videoNeedsGesture]);

  const playTrack = useCallback(
    (track: Track, newQueue?: Track[], startMode?: PlaybackMode) => {
      const mode: PlaybackMode =
        startMode ?? (track.source === 'youtube' && !prefs.audioOnlyMode ? 'video' : 'audio');

      if (newQueue && newQueue.length > 0) {
        const idx = newQueue.findIndex((t) => getTrackKey(t) === getTrackKey(track));
        setQueue(newQueue);
        setQueueIndex(idx >= 0 ? idx : 0);
      } else {
        const existingIdx = queueRef.current.findIndex((t) => getTrackKey(t) === getTrackKey(track));
        if (existingIdx >= 0) {
          setQueueIndex(existingIdx);
        } else {
          setQueue([track]);
          setQueueIndex(0);
        }
      }

      unloadVideo();
      setVideoBytes(null);
      setCurrentTrack(track);
      const nextMode = track.source === 'youtube' ? mode : 'audio';
      setPlaybackModeState(nextMode);
      playbackModeRef.current = nextMode;
      void recordPlayHistory(track);

      if (track.source === 'youtube' && nextMode === 'video') {
        setNowPlayingOpen(true);
        nowPlayingOpenRef.current = true;
        audioRef.current?.pause();
        setStreamError(null);
        if (canUseVideoEngine() || nowPlayingOpenRef.current) {
          void startVideoEngine(track, 0, true).then((ok) => {
            if (!ok) void loadAndPlayAudio(track, false);
          });
        } else {
          void loadAndPlayAudio(track, false);
        }
      } else {
        setVideoBackgroundAudio(false);
        void loadAndPlayAudio(track, false);
      }
    },
    [canUseVideoEngine, loadAndPlayAudio, prefs.audioOnlyMode, recordPlayHistory, startVideoEngine, unloadVideo]
  );

  const playNext = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    let nextIdx = queueIndexRef.current + 1;
    if (shuffleRef.current && q.length > 1) {
      let candidate = queueIndexRef.current;
      while (candidate === queueIndexRef.current) {
        candidate = Math.floor(Math.random() * q.length);
      }
      nextIdx = candidate;
    } else if (nextIdx >= q.length) {
      if (repeatRef.current === 'all') nextIdx = 0;
      else {
        setIsPlaying(false);
        return;
      }
    }
    const nextTrack = q[nextIdx];
    setQueueIndex(nextIdx);
    setCurrentTrack(nextTrack);
    currentTrackRef.current = nextTrack;
    void recordPlayHistory(nextTrack);
    unloadVideo();
    setVideoBytes(null);
    if (nextTrack.source === 'youtube' && playbackModeRef.current === 'video') {
      audioRef.current?.pause();
      setStreamError(null);
      if (canUseVideoEngine()) {
        void startVideoEngine(nextTrack, 0, true).then((ok) => {
          if (!ok) void loadAndPlayAudio(nextTrack, false);
        });
      } else {
        setVideoBackgroundAudio(true);
        void loadAndPlayAudio(nextTrack, false);
      }
    } else {
      setPlaybackModeState('audio');
      playbackModeRef.current = 'audio';
      setVideoBackgroundAudio(false);
      void loadAndPlayAudio(nextTrack, false);
    }
  }, [canUseVideoEngine, loadAndPlayAudio, recordPlayHistory, startVideoEngine, unloadVideo]);

  const playPrevious = useCallback(() => {
    const media = getActiveMedia();
    if (media && media.currentTime > 3) {
      media.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const q = queueRef.current;
    if (q.length === 0) return;
    const prevIdx = queueIndexRef.current <= 0 ? q.length - 1 : queueIndexRef.current - 1;
    const prevTrack = q[prevIdx];
    setQueueIndex(prevIdx);
    setCurrentTrack(prevTrack);
    currentTrackRef.current = prevTrack;
    void recordPlayHistory(prevTrack);
    unloadVideo();
    setVideoBytes(null);
    if (prevTrack.source === 'youtube' && playbackModeRef.current === 'video') {
      audioRef.current?.pause();
      setStreamError(null);
      if (canUseVideoEngine()) {
        void startVideoEngine(prevTrack, 0, true).then((ok) => {
          if (!ok) void loadAndPlayAudio(prevTrack, false);
        });
      } else {
        setVideoBackgroundAudio(true);
        void loadAndPlayAudio(prevTrack, false);
      }
    } else {
      setPlaybackModeState('audio');
      playbackModeRef.current = 'audio';
      setVideoBackgroundAudio(false);
      void loadAndPlayAudio(prevTrack, false);
    }
  }, [canUseVideoEngine, getActiveMedia, loadAndPlayAudio, recordPlayHistory, startVideoEngine, unloadVideo]);

  playNextRef.current = playNext;
  syncPlaybackEngineRef.current = syncPlaybackEngine;

  const togglePlayPause = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track) return;
    if (videoEngineActiveRef.current) {
      const video = videoRef.current;
      if (!video) return;
      if (video.paused) {
        void video.play().then(() => setIsPlaying(true)).catch(() => undefined);
      } else {
        video.pause();
        setIsPlaying(false);
      }
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
      if (!audio.src || streamErrorRef.current) {
        void loadAndPlayAudio(track, Boolean(streamErrorRef.current), {startAt: currentTime});
      } else {
        void audio.play().then(() => setIsPlaying(true)).catch(() => undefined);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTime, loadAndPlayAudio]);

  const seekTo = useCallback(
    (seconds: number) => {
      const media = getActiveMedia();
      if (!media) return;
      const clamped = Math.max(0, Math.min(duration || media.duration || 0, seconds));
      media.currentTime = clamped;
      setCurrentTime(clamped);
      updateMediaSessionPosition(clamped, duration || media.duration || 0, prefs.playbackRate);
    },
    [duration, getActiveMedia, prefs.playbackRate, updateMediaSessionPosition]
  );

  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.setAttribute('x-webkit-airplay', 'allow');
    (audio as HTMLAudioElement & {playsInline?: boolean}).playsInline = true;
    audio.style.display = 'none';
    document.body.appendChild(audio);
    audioRef.current = audio;

    const video = document.createElement('video');
    video.preload = 'none';
    video.playsInline = true;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.setAttribute('x-webkit-airplay', 'allow');
    video.setAttribute('disablepictureinpicture', 'false');
    video.controls = false;
    videoRef.current = video;
    mountVideoElement();
    setPipSupported(
      Boolean(
        document.pictureInPictureEnabled ||
          (video as HTMLVideoElement & {webkitSupportsPresentationMode?: (mode: string) => boolean})
            .webkitSupportsPresentationMode?.('picture-in-picture')
      )
    );

    const unlock = () => unlockIosAudio();
    window.addEventListener('pointerdown', unlock, {passive: true});
    window.addEventListener('touchend', unlock, {passive: true});

    const bindMedia = (media: HTMLMediaElement, kind: 'audio' | 'video') => {
      const onTimeUpdate = () => {
        if (kind === 'video' && !videoEngineActiveRef.current) return;
        if (kind === 'audio' && videoEngineActiveRef.current) return;
        setCurrentTime(media.currentTime || 0);
        if (Number.isFinite(media.duration) && media.duration > 0) {
          setDuration(media.duration);
          updateMediaSessionPosition(media.currentTime, media.duration, media.playbackRate);
        }
      };
      const onLoadedMetadata = () => {
        if (kind === 'video' && !videoEngineActiveRef.current) return;
        if (kind === 'audio' && videoEngineActiveRef.current) return;
        if (Number.isFinite(media.duration) && media.duration > 0) {
          setDuration(media.duration);
        }
      };
      const onWaiting = () => {
        if (kind === 'video' && !videoEngineActiveRef.current) return;
        if (kind === 'audio' && videoEngineActiveRef.current) return;
        setIsBuffering(true);
      };
      const onPlaying = () => {
        if (kind === 'video' && !videoEngineActiveRef.current) return;
        if (kind === 'audio' && videoEngineActiveRef.current) return;
        setIsBuffering(false);
        setIsPlaying(true);
        setStreamError(null);
      };
      const onPause = () => {
        if (kind === 'video') {
          if (!videoEngineActiveRef.current) return;
          if (document.visibilityState !== 'visible' && !pipActiveRef.current) return;
          setIsPlaying(false);
          return;
        }
        if (!videoEngineActiveRef.current) setIsPlaying(false);
      };
      const onEnded = () => {
        if (kind === 'video' && !videoEngineActiveRef.current) return;
        if (kind === 'audio' && videoEngineActiveRef.current) return;
        if (sleepTimerMinutesRef.current === -1) {
          setSleepTimerMinutes(0);
          setSleepTimerEnd(null);
          setIsPlaying(false);
          return;
        }
        if (repeatRef.current === 'one') {
          media.currentTime = 0;
          void media.play().catch(() => undefined);
          return;
        }
        playNextRef.current();
      };
      const onError = () => {
        const track = currentTrackRef.current;
        if (!track) return;
        if (kind === 'video') {
          if (!videoEngineActiveRef.current) return;
          setIsBuffering(false);
          setStreamError({
            trackKey: getTrackKey(track),
            message: 'This music video could not be loaded. Switch back to Audio to keep listening.',
            canRetry: true,
            canSwitchVideo: false,
          });
          return;
        }
        if (videoEngineActiveRef.current) return;
        setIsBuffering(false);
        setIsPlaying(false);
        setStreamError({
          trackKey: getTrackKey(track),
          message:
            track.source === 'youtube'
              ? 'Public YouTube Music audio relays are busy for this track right now.'
              : 'Audio stream could not be loaded.',
          canRetry: track.source !== 'local',
          canSwitchVideo: track.source === 'youtube',
        });
      };

      media.addEventListener('timeupdate', onTimeUpdate);
      media.addEventListener('loadedmetadata', onLoadedMetadata);
      media.addEventListener('waiting', onWaiting);
      media.addEventListener('playing', onPlaying);
      media.addEventListener('pause', onPause);
      media.addEventListener('ended', onEnded);
      media.addEventListener('error', onError);
      return () => {
        media.removeEventListener('timeupdate', onTimeUpdate);
        media.removeEventListener('loadedmetadata', onLoadedMetadata);
        media.removeEventListener('waiting', onWaiting);
        media.removeEventListener('playing', onPlaying);
        media.removeEventListener('pause', onPause);
        media.removeEventListener('ended', onEnded);
        media.removeEventListener('error', onError);
      };
    };

    const unbindAudio = bindMedia(audio, 'audio');
    const unbindVideo = bindMedia(video, 'video');

    const onPipEnter = () => {
      pipActiveRef.current = true;
    };
    const onPipLeave = () => {
      pipActiveRef.current = false;
      void syncPlaybackEngineRef.current();
    };
    video.addEventListener('enterpictureinpicture', onPipEnter);
    video.addEventListener('leavepictureinpicture', onPipLeave);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
      void syncPlaybackEngineRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onVisibility);
    window.addEventListener('pageshow', onVisibility);

    return () => {
      unbindAudio();
      unbindVideo();
      audio.pause();
      video.pause();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchend', unlock);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onVisibility);
      window.removeEventListener('pageshow', onVisibility);
      video.removeEventListener('enterpictureinpicture', onPipEnter);
      video.removeEventListener('leavepictureinpicture', onPipLeave);
      audio.remove();
      video.remove();
      if (activeBlobUrlRef.current) URL.revokeObjectURL(activeBlobUrlRef.current);
    };
    // Media elements must survive timeupdate re-renders; bind them once.
  }, []);

  useEffect(() => {
    void syncPlaybackEngineRef.current();
  }, [nowPlayingOpen, playbackMode, prefs.oledSaverMode, currentTrack]);

  useEffect(() => {
    const audio = audioRef.current;
    const video = videoRef.current;
    if (audio) {
      audio.playbackRate = prefs.playbackRate;
      applyPitchPreservation(audio);
    }
    if (video) {
      video.playbackRate = prefs.playbackRate;
      applyPitchPreservation(video);
    }
  }, [prefs.playbackRate]);

  useEffect(() => {
    const audio = audioRef.current;
    const video = videoRef.current;
    const nextVolume = isMuted ? 0 : volume;
    if (audio) audio.volume = nextVolume;
    if (video) {
      video.volume = nextVolume;
      video.muted = isMuted;
    }
  }, [volume, isMuted]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    const artSrc = currentTrack.artworkUrl || getFallbackArtwork(currentTrack.id);
    const absoluteArt = artSrc.startsWith('http') ? artSrc : `${window.location.origin}${artSrc}`;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.source === 'youtube' ? 'YouTube Music · PulseLite' : 'PulseLite Music',
        artwork: [
          {src: absoluteArt, sizes: '96x96'},
          {src: absoluteArt, sizes: '256x256'},
          {src: absoluteArt, sizes: '512x512'},
        ],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // Some older browsers ignore invalid artwork sizes
    }

    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Unsupported action on current platform
      }
    };

    safeSet('play', () => {
      const media = getActiveMedia();
      if (!media) return;
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
      void media.play().then(() => setIsPlaying(true)).catch(() => undefined);
    });
    safeSet('pause', () => {
      getActiveMedia()?.pause();
      setIsPlaying(false);
    });
    safeSet('nexttrack', () => playNext());
    safeSet('previoustrack', () => playPrevious());
    safeSet('seekbackward', (details) => {
      seekTo((getActiveMedia()?.currentTime || 0) - (details.seekOffset || 10));
    });
    safeSet('seekforward', (details) => {
      seekTo((getActiveMedia()?.currentTime || 0) + (details.seekOffset || 10));
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') seekTo(details.seekTime);
    });
  }, [currentTrack, getActiveMedia, isPlaying, playNext, playPrevious, seekTo]);

  useEffect(() => {
    if (!sleepTimerEnd) return;
    const interval = window.setInterval(() => {
      if (Date.now() >= sleepTimerEnd) {
        audioRef.current?.pause();
        videoRef.current?.pause();
        setIsPlaying(false);
        setSleepTimerEnd(null);
        setSleepTimerMinutes(0);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [sleepTimerEnd]);

  const setSleepTimer = useCallback((minutes: number) => {
    setSleepTimerMinutes(minutes);
    if (minutes > 0) {
      setSleepTimerEnd(Date.now() + minutes * 60 * 1000);
    } else {
      setSleepTimerEnd(null);
    }
  }, []);

  const addToQueue = useCallback((track: Track) => {
    setQueue((prev) => {
      if (prev.length === 0) {
        setCurrentTrack(track);
        setQueueIndex(0);
        return [track];
      }
      return [...prev, track];
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      const next = prev.filter((_, i) => i !== index);
      if (index < queueIndexRef.current) {
        setQueueIndex((i) => Math.max(0, i - 1));
      } else if (index === queueIndexRef.current) {
        if (next.length === 0) {
          setQueueIndex(-1);
          setCurrentTrack(null);
          audioRef.current?.pause();
          unloadVideo();
          setIsPlaying(false);
        } else {
          const nextIdx = Math.min(index, next.length - 1);
          setQueueIndex(nextIdx);
          setCurrentTrack(next[nextIdx]);
        }
      }
      return next;
    });
  }, [unloadVideo]);

  const clearQueue = useCallback(() => {
    audioRef.current?.pause();
    unloadVideo();
    setQueue([]);
    setQueueIndex(-1);
    setCurrentTrack(null);
    setIsPlaying(false);
    setStreamError(null);
    setVideoBackgroundAudio(false);
  }, [unloadVideo]);

  const setPlaybackMode = useCallback(
    (mode: PlaybackMode) => {
      const track = currentTrackRef.current;
      if (!track) return;
      if (mode === 'video' && track.source !== 'youtube') return;
      const startAt = readCurrentTime();
      const shouldPlay = isPlayingRef.current || Boolean(getActiveMedia() && !getActiveMedia()?.paused);
      setPlaybackModeState(mode);
      playbackModeRef.current = mode;
      if (mode === 'video') {
        setNowPlayingOpen(true);
        nowPlayingOpenRef.current = true;
        setStreamError(null);
        if (prefs.audioOnlyMode) updatePrefs({audioOnlyMode: false});
        void startVideoEngine(track, startAt, shouldPlay).then((ok) => {
          if (!ok) void loadAndPlayAudio(track, false, {startAt, autoplay: shouldPlay});
        });
      } else {
        setVideoBackgroundAudio(false);
        unloadVideo();
        void loadAndPlayAudio(track, false, {startAt, autoplay: shouldPlay});
      }
    },
    [getActiveMedia, loadAndPlayAudio, prefs.audioOnlyMode, readCurrentTime, startVideoEngine, unloadVideo, updatePrefs]
  );

  const retryStream = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track || track.source === 'local') return;
    const startAt = readCurrentTime();
    if (playbackModeRef.current === 'video' && canUseVideoEngine()) {
      void startVideoEngine(track, startAt, true, true);
      return;
    }
    setPlaybackModeState('audio');
    playbackModeRef.current = 'audio';
    void loadAndPlayAudio(track, true, {startAt, autoplay: true});
  }, [canUseVideoEngine, loadAndPlayAudio, readCurrentTime, startVideoEngine]);

  const setVolume = useCallback((value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => setIsMuted((m) => !m), []);
  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(() => {
    setRepeatMode((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  }, []);

  const setPlaybackRate = useCallback(
    (rate: number) => updatePrefs({playbackRate: rate}),
    [updatePrefs]
  );

  const setEqBand = useCallback(
    (index: number, gainDb: number) => {
      const next = [...prefs.eqBands] as [number, number, number, number, number];
      next[index] = Math.max(-12, Math.min(12, gainDb));
      updatePrefs({eqBands: next, eqPreset: 'custom'});
    },
    [prefs.eqBands, updatePrefs]
  );

  const applyEqPreset = useCallback(
    (presetId: Exclude<EqPresetId, 'custom'>) => {
      const found = EQ_PRESETS.find((p) => p.id === presetId);
      if (!found) return;
      updatePrefs({eqPreset: presetId, eqBands: [...found.gains] as [number, number, number, number, number]});
    },
    [updatePrefs]
  );

  const setAudioOnly = useCallback(
    (enabled: boolean) => {
      updatePrefs({audioOnlyMode: enabled});
      if (enabled && playbackModeRef.current === 'video' && currentTrackRef.current) {
        const startAt = readCurrentTime();
        const shouldPlay = isPlayingRef.current;
        setPlaybackModeState('audio');
        playbackModeRef.current = 'audio';
        setVideoBackgroundAudio(false);
        unloadVideo();
        void loadAndPlayAudio(currentTrackRef.current, false, {startAt, autoplay: shouldPlay});
      }
    },
    [loadAndPlayAudio, readCurrentTime, unloadVideo, updatePrefs]
  );

  const setOledMode = useCallback(
    (enabled: boolean) => {
      updatePrefs({oledSaverMode: enabled});
      oledModeRef.current = enabled;
    },
    [updatePrefs]
  );

  const setVideoQuality = useCallback(
    (quality: VideoQuality) => {
      setVideoQualityState(quality);
      videoQualityRef.current = quality;
      try {
        localStorage.setItem(VIDEO_QUALITY_KEY, String(quality));
      } catch {
        // ignore
      }
      const track = currentTrackRef.current;
      if (track && videoEngineActiveRef.current) {
        const startAt = readCurrentTime();
        void startVideoEngine(track, startAt, isPlayingRef.current, false);
      }
    },
    [readCurrentTime, startVideoEngine]
  );

  const setVideoStage = useCallback(
    (el: HTMLElement | null) => {
      videoStageRef.current = el;
      mountVideoElement();
    },
    [mountVideoElement]
  );

  const togglePictureInPicture = useCallback(() => {
    const video = videoRef.current;
    if (!video || !videoEngineActiveRef.current) return;
    const webkitVideo = video as HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
      webkitPresentationMode?: string;
    };
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => undefined);
      return;
    }
    if (document.pictureInPictureEnabled) {
      void video.requestPictureInPicture().catch(() => undefined);
      return;
    }
    if (webkitVideo.webkitSupportsPresentationMode?.('picture-in-picture')) {
      const next = webkitVideo.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
      webkitVideo.webkitSetPresentationMode?.(next);
    }
  }, []);

  const resumeVideoFromGesture = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track) return;
    setVideoNeedsGesture(false);
    void startVideoEngine(track, readCurrentTime(), true);
  }, [readCurrentTime, startVideoEngine]);

  const handleNowPlayingOpen = useCallback((open: boolean) => {
    setNowPlayingOpen(open);
    nowPlayingOpenRef.current = open;
  }, []);

  return (
    <PlayerContext.Provider
      value={{
        currentTrack,
        queue,
        queueIndex,
        isPlaying,
        isBuffering,
        currentTime,
        duration,
        volume,
        isMuted,
        shuffle,
        repeatMode,
        playbackMode,
        playbackRate: prefs.playbackRate,
        eqBands: prefs.eqBands,
        eqPreset: prefs.eqPreset,
        audioOnly: prefs.audioOnlyMode,
        oledMode: prefs.oledSaverMode,
        sleepTimerMinutes,
        sleepTimerEnd,
        streamError,
        nowPlayingOpen,
        playerTab,
        eqAvailable,
        videoQuality,
        videoEngineActive,
        videoBackgroundAudio,
        videoNeedsGesture,
        videoBytes,
        pipSupported,
        playTrack,
        addToQueue,
        removeFromQueue,
        clearQueue,
        togglePlayPause,
        playNext,
        playPrevious,
        seekTo,
        setVolume,
        toggleMute,
        toggleShuffle,
        cycleRepeat,
        setPlaybackMode,
        setPlaybackRate,
        setEqBand,
        applyEqPreset,
        setAudioOnly,
        setOledMode,
        setSleepTimer,
        retryStream,
        setNowPlayingOpen: handleNowPlayingOpen,
        setPlayerTab,
        setVideoQuality,
        setVideoStage,
        togglePictureInPicture,
        resumeVideoFromGesture,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}
