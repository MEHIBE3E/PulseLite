import {Heart, ListPlus, Pause, Play, Trash2, Video} from 'lucide-react';
import React from 'react';
import {useLibrary} from '../contexts/LibraryContext';
import {usePlayer} from '../contexts/PlayerContext';
import {formatCompactViews, formatDuration, formatSourceLabel} from '../lib/musicApi';
import {getTrackKey, type Track} from '../types/music';
import {Artwork} from './Artwork';

interface TrackRowProps {
  track: Track;
  queue?: Track[];
  index?: number;
  showIndex?: boolean;
  onAddToPlaylist?: (track: Track) => void;
  onRequireAuth?: () => void;
  onRemove?: (track: Track) => void;
  removeLabel?: string;
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  queue,
  index,
  showIndex = false,
  onAddToPlaylist,
  onRequireAuth,
  onRemove,
  removeLabel = 'Remove',
}) => {
  const {currentTrack, isPlaying, playTrack, togglePlayPause, setPlaybackMode, setNowPlayingOpen} = usePlayer();
  const {isLiked, toggleLike} = useLibrary();

  const isCurrent = currentTrack && getTrackKey(currentTrack) === getTrackKey(track);
  const liked = isLiked(track);
  const viewsText = formatCompactViews(track.views);

  const handlePlay = () => {
    if (isCurrent) togglePlayPause();
    else playTrack(track, queue);
  };

  const handleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await toggleLike(track);
    if (ok === false && onRequireAuth && !liked) {
      onRequireAuth();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handlePlay}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePlay();
        }
      }}
      className={`group flex min-h-[60px] w-full items-center gap-3 border-b border-white/[0.06] px-2 py-2 text-left transition-colors duration-150 cursor-pointer md:gap-4 md:px-3 ${
        isCurrent ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'
      }`}
    >
      {showIndex && typeof index === 'number' && (
        <span className="hidden w-6 shrink-0 text-right font-mono text-xs tabular-nums text-[#888888] sm:inline">
          {index + 1}
        </span>
      )}

      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-sm bg-[#141414]">
        <Artwork src={track.artworkUrl} alt={track.title} seed={track.id} size="sm" className="h-full w-full" />
        <div
          className={`absolute inset-0 flex items-center justify-center bg-black/60 transition-opacity duration-150 ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="h-4 w-4 fill-white text-white" />
          ) : (
            <Play className="h-4 w-4 fill-white text-white translate-x-[1px]" />
          )}
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-medium ${isCurrent ? 'text-[#FF2E57]' : 'text-white'}`}>
          {track.title}
        </p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-[#AAAAAA]">
          <span className="truncate">{track.artist}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{formatSourceLabel(track.source)}</span>
          {viewsText && (
            <>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span className="hidden shrink-0 sm:inline">{viewsText}</span>
            </>
          )}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1 md:gap-2">
        <span className="mr-1 font-mono text-xs tabular-nums text-[#888888] hidden sm:inline">
          {track.duration > 0 ? formatDuration(track.duration) : '--:--'}
        </span>

        {track.source === 'youtube' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (isCurrent) {
                setPlaybackMode('video');
                setNowPlayingOpen(true);
              } else {
                playTrack(track, queue, 'video');
              }
            }}
            aria-label={`Play video for ${track.title}`}
            className="flex h-10 w-10 items-center justify-center rounded-md text-[#888888] transition hover:bg-white/10 hover:text-white"
          >
            <Video className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => void handleLike(e)}
          aria-label={liked ? 'Remove from Liked Songs' : 'Like song'}
          className={`flex h-10 w-10 items-center justify-center rounded-md transition ${
            liked ? 'text-[#FF0033]' : 'text-[#888888] hover:bg-white/10 hover:text-white'
          }`}
        >
          <Heart className={`h-4 w-4 ${liked ? 'fill-[#FF0033]' : ''}`} />
        </button>

        {onAddToPlaylist && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAddToPlaylist(track);
            }}
            aria-label="Add to playlist"
            className="flex h-10 w-10 items-center justify-center rounded-md text-[#888888] transition hover:bg-white/10 hover:text-white"
          >
            <ListPlus className="h-4 w-4" />
          </button>
        )}

        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(track);
            }}
            aria-label={removeLabel}
            className="flex h-10 w-10 items-center justify-center rounded-md text-[#888888] transition hover:bg-white/10 hover:text-[#FF4D6A]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};
