import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {EQ_BANDS, EQ_PRESETS} from '../lib/eqPresets';
import {getLocalAudioBlobUrl} from '../lib/localAudioDb';
import {getFallbackArtwork, getStreamUrl} from '../lib/musicApi';
import {
  getTrackKey,
  type EqPresetId,
  type PlaybackMode,
  type PlayerTab,
  type RepeatMode,
  type StreamErrorState,
  type Track,
} from '../types/music';
import {useLibrary} from './LibraryContext';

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
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua) || (ua.includes('macintosh') && navigator.maxTouchPoints > 1);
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

  const audioRef = useRef<HTMLAudioElement | null>(null);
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

  currentTrackRef.current = currentTrack;
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;
  sleepTimerMinutesRef.current = sleepTimerMinutes;
  playbackModeRef.current = playbackMode;
  streamErrorRef.current = streamError;

  const unlockIosAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || iosUnlockedRef.current || !isIOSDevice()) return;
    iosUnlockedRef.current = true;
    // A silent play() during the first user gesture unlocks later programmatic playback.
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
    // Routing <audio> through AudioContext breaks iOS background / lock-screen playback.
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

  // Keep iOS playback on the native media element so lock-screen audio continues.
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

  // Apply playback rate with pitch preservation
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = prefs.playbackRate;
    const pitchAware = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    if ('preservesPitch' in pitchAware) pitchAware.preservesPitch = true;
    if ('webkitPreservesPitch' in pitchAware) pitchAware.webkitPreservesPitch = true;
    if ('mozPreservesPitch' in pitchAware) pitchAware.mozPreservesPitch = true;
  }, [prefs.playbackRate]);

  // Apply volume & mute
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = isMuted ? 0 : volume;
  }, [volume, isMuted]);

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

  const loadAndPlayAudio = useCallback(
    async (track: Track, retry = false) => {
      const audio = audioRef.current;
      if (!audio) return;

      const generation = ++playGenerationRef.current;
      setStreamError(null);
      setIsBuffering(true);
      setCurrentTime(0);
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
      audio.playbackRate = prefs.playbackRate;
      audio.load();

      try {
        await audio.play();
        if (generation !== playGenerationRef.current) return;
        setIsPlaying(true);
        setIsBuffering(false);
      } catch (err) {
        if (generation !== playGenerationRef.current) return;
        const errName = (err as {name?: string})?.name;
        // Ignore abort errors triggered by rapid track switching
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
    [ensureAudioGraph, prefs.eqBands, prefs.playbackRate, unlockIosAudio]
  );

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

      setCurrentTrack(track);
      setPlaybackModeState(track.source === 'youtube' ? mode : 'audio');
      void recordPlayHistory(track);

      if (track.source === 'youtube' && mode === 'video') {
        audioRef.current?.pause();
        setIsPlaying(true);
        setIsBuffering(false);
        setStreamError(null);
      } else {
        void loadAndPlayAudio(track, false);
      }
    },
    [loadAndPlayAudio, prefs.audioOnlyMode, recordPlayHistory]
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
    void recordPlayHistory(nextTrack);
    if (nextTrack.source === 'youtube' && playbackModeRef.current === 'video') {
      audioRef.current?.pause();
      setIsPlaying(true);
      setStreamError(null);
    } else {
      setPlaybackModeState('audio');
      void loadAndPlayAudio(nextTrack, false);
    }
  }, [loadAndPlayAudio, recordPlayHistory]);

  const playPrevious = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const q = queueRef.current;
    if (q.length === 0) return;
    const prevIdx = queueIndexRef.current <= 0 ? q.length - 1 : queueIndexRef.current - 1;
    const prevTrack = q[prevIdx];
    setQueueIndex(prevIdx);
    setCurrentTrack(prevTrack);
    void recordPlayHistory(prevTrack);
    if (prevTrack.source === 'youtube' && playbackModeRef.current === 'video') {
      audioRef.current?.pause();
      setIsPlaying(true);
      setStreamError(null);
    } else {
      setPlaybackModeState('audio');
      void loadAndPlayAudio(prevTrack, false);
    }
  }, [loadAndPlayAudio, recordPlayHistory]);

  const togglePlayPause = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track) return;
    if (playbackModeRef.current === 'video' && track.source === 'youtube') {
      setIsPlaying((p) => !p);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
      if (!audio.src || streamErrorRef.current) {
        void loadAndPlayAudio(track, Boolean(streamErrorRef.current));
      } else {
        void audio.play().then(() => setIsPlaying(true)).catch(() => undefined);
      }
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [loadAndPlayAudio]);

  const seekTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || playbackModeRef.current === 'video') return;
      const clamped = Math.max(0, Math.min(duration || audio.duration || 0, seconds));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      updateMediaSessionPosition(clamped, duration || audio.duration || 0, prefs.playbackRate);
    },
    [duration, prefs.playbackRate, updateMediaSessionPosition]
  );

  // Set up persistent HTML5 <audio> element once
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

    const unlock = () => unlockIosAudio();
    window.addEventListener('pointerdown', unlock, {passive: true});
    window.addEventListener('touchend', unlock, {passive: true});

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
        updateMediaSessionPosition(audio.currentTime, audio.duration, audio.playbackRate);
      }
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onWaiting = () => setIsBuffering(true);
    const onPlaying = () => {
      setIsBuffering(false);
      setIsPlaying(true);
      setStreamError(null);
    };
    const onPause = () => {
      if (playbackModeRef.current === 'audio') {
        setIsPlaying(false);
      }
    };
    const onEnded = () => {
      if (sleepTimerMinutesRef.current === -1) {
        setSleepTimerMinutes(0);
        setSleepTimerEnd(null);
        setIsPlaying(false);
        return;
      }
      if (repeatRef.current === 'one') {
        audio.currentTime = 0;
        void audio.play().catch(() => undefined);
        return;
      }
      playNext();
    };
    const onError = () => {
      const track = currentTrackRef.current;
      if (!track || playbackModeRef.current === 'video') return;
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

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchend', unlock);
      document.removeEventListener('visibilitychange', onVisibility);
      audio.remove();
      if (activeBlobUrlRef.current) URL.revokeObjectURL(activeBlobUrlRef.current);
    };
  }, [playNext, unlockIosAudio, updateMediaSessionPosition]);

  // Lock-screen & Control Center Media Session API registration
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
      const audio = audioRef.current;
      if (!audio) return;
      if (playbackModeRef.current === 'video') {
        setIsPlaying(true);
        return;
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
      void audio.play().then(() => setIsPlaying(true)).catch(() => undefined);
    });
    safeSet('pause', () => {
      if (playbackModeRef.current === 'video') {
        setIsPlaying(false);
        return;
      }
      audioRef.current?.pause();
      setIsPlaying(false);
    });
    safeSet('nexttrack', () => playNext());
    safeSet('previoustrack', () => playPrevious());
    safeSet('seekbackward', (details) => {
      seekTo((audioRef.current?.currentTime || 0) - (details.seekOffset || 10));
    });
    safeSet('seekforward', (details) => {
      seekTo((audioRef.current?.currentTime || 0) + (details.seekOffset || 10));
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') seekTo(details.seekTime);
    });
  }, [currentTrack, isPlaying, playNext, playPrevious, seekTo, togglePlayPause]);

  // Sleep timer countdown enforcement
  useEffect(() => {
    if (!sleepTimerEnd) return;
    const interval = window.setInterval(() => {
      if (Date.now() >= sleepTimerEnd) {
        audioRef.current?.pause();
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
          setIsPlaying(false);
        } else {
          const nextIdx = Math.min(index, next.length - 1);
          setQueueIndex(nextIdx);
          setCurrentTrack(next[nextIdx]);
        }
      }
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    audioRef.current?.pause();
    setQueue([]);
    setQueueIndex(-1);
    setCurrentTrack(null);
    setIsPlaying(false);
    setStreamError(null);
  }, []);

  const setPlaybackMode = useCallback(
    (mode: PlaybackMode) => {
      const track = currentTrackRef.current;
      if (!track) return;
      if (mode === 'video' && track.source !== 'youtube') return;
      setPlaybackModeState(mode);
      if (mode === 'video') {
        audioRef.current?.pause();
        setStreamError(null);
        setIsPlaying(true);
      } else {
        void loadAndPlayAudio(track, false);
      }
    },
    [loadAndPlayAudio]
  );

  const retryStream = useCallback(() => {
    const track = currentTrackRef.current;
    if (!track || track.source === 'local') return;
    setPlaybackModeState('audio');
    void loadAndPlayAudio(track, true);
  }, [loadAndPlayAudio]);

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
        setPlaybackModeState('audio');
        void loadAndPlayAudio(currentTrackRef.current, false);
      }
    },
    [loadAndPlayAudio, updatePrefs]
  );

  const setOledMode = useCallback(
    (enabled: boolean) => updatePrefs({oledSaverMode: enabled}),
    [updatePrefs]
  );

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
        setNowPlayingOpen,
        setPlayerTab,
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
