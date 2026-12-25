import {
  ChevronUp,
  Headphones,
  Heart,
  Loader2,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React from 'react';
import {useLibrary} from '../contexts/LibraryContext';
import {usePlayer} from '../contexts/PlayerContext';
import {formatDuration, formatSourceLabel} from '../lib/musicApi';
import {Artwork} from './Artwork';

interface PlayerBarProps {
  onRequireAuth: () => void;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({onRequireAuth}) => {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    isMuted,
    playbackMode,
    playbackRate,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    setVolume,
    toggleMute,
    setOledMode,
    setNowPlayingOpen,
    setPlayerTab,
    setPlaybackMode,
  } = usePlayer();
  const {isLiked, toggleLike} = useLibrary();

  if (!currentTrack) return null;

  const liked = isLiked(currentTrack);
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await toggleLike(currentTrack);
    if (!ok && !liked) onRequireAuth();
  };

  return (
    <div className="relative border-t border-white/10 bg-[#0A0A0A]/95 backdrop-blur-md">
      {/* Slim progress scrub bar along top edge */}
      <div className="absolute -top-[3px] left-0 right-0 h-[6px] group">
        <div className="h-[2px] w-full bg-white/15">
          <div className="h-full bg-[#FF0033]" style={{width: `${pct}%`}} />
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(duration, 1)}
          step={0.5}
          value={Math.min(currentTime, Math.max(duration, 1))}
          onChange={(e) => seekTo(Number(e.target.value))}
          aria-label="Seek track position"
          className="music-slider absolute inset-0 h-full w-full opacity-0 group-hover:opacity-100"
        />
      </div>

      <div className="flex h-[60px] items-center justify-between gap-2 px-3 md:h-[74px] md:gap-4 md:px-5">
        {/* Left: Playback controls + time on desktop */}
        <div className="hidden items-center gap-1 md:flex md:w-[220px] md:shrink-0">
          <button
            type="button"
            onClick={playPrevious}
            aria-label="Previous track"
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/10"
          >
            <SkipBack className="h-4 w-4 fill-current" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
          >
            {isBuffering ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current translate-x-[1px]" />
            )}
          </button>
          <button
            type="button"
            onClick={playNext}
            aria-label="Next track"
            className="flex h-10 w-10 items-center justify-center rounded-full text-white transition hover:bg-white/10"
          >
            <SkipForward className="h-4 w-4 fill-current" />
          </button>
          <span className="ml-2 whitespace-nowrap font-mono text-xs tabular-nums text-[#888888]">
            {`${formatDuration(currentTime)} / ${formatDuration(duration)}`}
          </span>
        </div>

        {/* Center: Track info (clickable to expand Now Playing) */}
        <button
          type="button"
          onClick={() => setNowPlayingOpen(true)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left md:justify-center"
        >
          <Artwork
            src={currentTrack.artworkUrl}
            alt={currentTrack.title}
            seed={currentTrack.id}
            size="sm"
            className="h-10 w-10 shrink-0 rounded-sm md:h-11 md:w-11"
          />
          <div className="min-w-0 max-w-[360px]">
            <p className="truncate text-sm font-medium text-white">{currentTrack.title}</p>
            <p className="truncate text-xs text-[#AAAAAA]">
              {currentTrack.artist} · {formatSourceLabel(currentTrack.source)}
              {playbackRate !== 1 ? ` · ${playbackRate}x` : ''}
            </p>
          </div>
        </button>

        {/* Mobile compact play + next */}
        <div className="flex shrink-0 items-center gap-1 md:hidden">
          {currentTrack.source === 'youtube' && (
            <button
              type="button"
              onClick={() => setPlaybackMode(playbackMode === 'video' ? 'audio' : 'video')}
              aria-label={playbackMode === 'video' ? 'Switch to audio' : 'Switch to video'}
              className={`flex h-11 w-11 items-center justify-center rounded-full ${
                playbackMode === 'video' ? 'text-[#FF0033]' : 'text-[#AAAAAA]'
              }`}
            >
              {playbackMode === 'video' ? <Video className="h-5 w-5" /> : <Headphones className="h-5 w-5" />}
            </button>
          )}
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white"
          >
            {isBuffering ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current translate-x-[1px]" />
            )}
          </button>
          <button
            type="button"
            onClick={playNext}
            aria-label="Next track"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#AAAAAA] hover:text-white"
          >
            <SkipForward className="h-5 w-5 fill-current" />
          </button>
        </div>

        {/* Right: Actions + volume on desktop */}
        <div className="hidden items-center justify-end gap-1 md:flex md:w-[290px] md:shrink-0">
          <button
            type="button"
            onClick={(e) => void handleLike(e)}
            aria-label={liked ? 'Remove from Liked Songs' : 'Like song'}
            className={`flex h-9 w-9 items-center justify-center rounded-md transition ${
              liked ? 'text-[#FF0033]' : 'text-[#AAAAAA] hover:bg-white/10 hover:text-white'
            }`}
          >
            <Heart className={`h-4 w-4 ${liked ? 'fill-[#FF0033]' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setPlayerTab('equalizer');
              setNowPlayingOpen(true);
            }}
            aria-label="Equalizer and playback speed"
            title="Equalizer & Speed"
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#AAAAAA] transition hover:bg-white/10 hover:text-white"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          {currentTrack.source === 'youtube' && (
            <button
              type="button"
              onClick={() => setPlaybackMode(playbackMode === 'video' ? 'audio' : 'video')}
              aria-label={playbackMode === 'video' ? 'Switch to audio' : 'Switch to video'}
              title={playbackMode === 'video' ? 'Audio mode' : 'Video mode'}
              className={`flex h-9 w-9 items-center justify-center rounded-md transition hover:bg-white/10 ${
                playbackMode === 'video' ? 'text-[#FF0033]' : 'text-[#AAAAAA] hover:text-white'
              }`}
            >
              {playbackMode === 'video' ? <Video className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setOledMode(true)}
            aria-label="OLED Battery Saver mode"
            title="OLED Lock & Save"
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#AAAAAA] transition hover:bg-white/10 hover:text-white"
          >
            <Moon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
            className="flex h-9 w-9 items-center justify-center rounded-md text-[#AAAAAA] transition hover:bg-white/10 hover:text-white"
          >
            {isMuted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={isMuted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            aria-label="Volume"
            className="music-slider w-20 accent-[#FF0033]"
          />

          <button
            type="button"
            onClick={() => setNowPlayingOpen(true)}
            aria-label="Expand Now Playing"
            title="Expand player"
            className="ml-1 flex h-9 w-9 items-center justify-center rounded-md text-[#AAAAAA] transition hover:bg-white/10 hover:text-white"
          >
            {playbackMode === 'audio' ? <Headphones className="h-4 w-4" /> : <ChevronUp className="h-5 w-5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
