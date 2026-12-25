import {Pause, Play, SkipBack, SkipForward, Timer, X} from 'lucide-react';
import React, {useEffect, useState} from 'react';
import {usePlayer} from '../contexts/PlayerContext';
import {formatDuration, formatSourceLabel} from '../lib/musicApi';

export const OledSaverOverlay: React.FC = () => {
  const {
    oledMode,
    setOledMode,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    playbackRate,
    sleepTimerEnd,
    togglePlayPause,
    playNext,
    playPrevious,
    setPlaybackMode,
    playbackMode,
  } = usePlayer();
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    if (!oledMode) return;
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [oledMode]);

  useEffect(() => {
    if (oledMode && playbackMode === 'video') {
      setPlaybackMode('audio');
    }
  }, [oledMode, playbackMode, setPlaybackMode]);

  if (!oledMode) return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const remainingSec = sleepTimerEnd ? Math.max(0, Math.round((sleepTimerEnd - Date.now()) / 1000)) : null;

  return (
    <div className="fixed inset-0 z-[80] flex flex-col justify-between bg-black px-6 pt-[max(2rem,env(safe-area-inset-top,0px))] pb-[max(2rem,env(safe-area-inset-bottom,0px))] text-white select-none">
      {/* Top row: minimal clock & exit */}
      <div className="flex items-center justify-between">
        <span className="font-mono text-sm tabular-nums text-white/50">
          {clock.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
        </span>
        <button
          type="button"
          onClick={() => setOledMode(false)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-white/15 px-4 text-xs font-medium text-white/70 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
          <span>Exit Saver</span>
        </button>
      </div>

      {/* Center: ultra-low-energy typography */}
      <div className="mx-auto flex w-full max-w-md flex-col items-center text-center">
        <p className="text-xs text-white/40">
          Audio Only · Battery Saver
          {currentTrack ? ` · ${formatSourceLabel(currentTrack.source)}` : ''}
        </p>
        <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight text-white/90 sm:text-3xl">
          {currentTrack ? currentTrack.title : 'Nothing playing'}
        </h2>
        <p className="mt-2 text-sm text-white/50">
          {currentTrack ? currentTrack.artist : 'Choose a song to begin'}
          {playbackRate !== 1 ? ` · ${playbackRate}x` : ''}
        </p>

        {/* Minimal hairline progress */}
        <div className="mt-10 w-full">
          <div className="h-[2px] w-full bg-white/15">
            <div className="h-full bg-[#FF0033]" style={{width: `${pct}%`}} />
          </div>
          <div className="mt-2 flex justify-between font-mono text-xs tabular-nums text-white/40">
            <span>{formatDuration(currentTime)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        {/* Large thumb-friendly controls */}
        <div className="mt-10 flex items-center justify-center gap-8">
          <button
            type="button"
            onClick={playPrevious}
            aria-label="Previous track"
            className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 text-white/80 transition hover:bg-white/10"
          >
            <SkipBack className="h-6 w-6 fill-current" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-20 w-20 items-center justify-center rounded-full bg-white/90 text-black transition hover:bg-white"
          >
            {isPlaying ? (
              <Pause className="h-8 w-8 fill-current" />
            ) : (
              <Play className="h-8 w-8 fill-current translate-x-[2px]" />
            )}
          </button>
          <button
            type="button"
            onClick={playNext}
            aria-label="Next track"
            className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 text-white/80 transition hover:bg-white/10"
          >
            <SkipForward className="h-6 w-6 fill-current" />
          </button>
        </div>
      </div>

      {/* Bottom: sleep timer readout */}
      <div className="flex items-center justify-center text-xs text-white/40">
        {remainingSec !== null ? (
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Timer className="h-3.5 w-3.5" />
            Sleep in {formatDuration(remainingSec)}
          </span>
        ) : (
          <span>Lock screen keeps playback running on mobile</span>
        )}
      </div>
    </div>
  );
};
