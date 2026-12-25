import {Headphones, Play, RefreshCw} from 'lucide-react';
import React, {useEffect, useRef, useState} from 'react';
import {Artwork} from '../components/Artwork';
import {TrackRow} from '../components/TrackRow';
import {useLibrary} from '../contexts/LibraryContext';
import {usePlayer} from '../contexts/PlayerContext';
import {fetchTrendingMusic, MIX_COVERS} from '../lib/musicApi';
import type {Track} from '../types/music';

interface CuratedMix {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  genre: string;
  cover: string;
}

const CURATED_MIXES: CuratedMix[] = [
  {
    id: 'night-drive',
    title: 'Night Drive',
    subtitle: 'Electronic · Late Synth',
    query: 'night drive synthwave mix',
    genre: 'Electronic',
    cover: MIX_COVERS.nightDrive,
  },
  {
    id: 'lofi-rain',
    title: 'Lo-Fi Study',
    subtitle: 'Beats · Rainy Focus',
    query: 'lofi hip hop study beats',
    genre: 'Lo-Fi',
    cover: MIX_COVERS.lofiRain,
  },
  {
    id: 'workout-bass',
    title: 'Deep Bass',
    subtitle: 'Workout · High Energy',
    query: 'deep bass workout mix',
    genre: 'Hip-Hop',
    cover: MIX_COVERS.workoutBass,
  },
  {
    id: 'deep-ambient',
    title: 'Quiet Horizon',
    subtitle: 'Ambient · Sleep Audio',
    query: 'deep ambient sleep music',
    genre: 'Ambient',
    cover: MIX_COVERS.deepAmbient,
  },
  {
    id: 'acoustic-chill',
    title: 'Warm Analog',
    subtitle: 'Acoustic · Evening',
    query: 'acoustic chill evening songs',
    genre: 'Folk',
    cover: MIX_COVERS.acousticChill,
  },
];

const GENRES = ['All', 'Electronic', 'Hip-Hop', 'Rock', 'Pop', 'Ambient', 'Lo-Fi'];

interface HomeViewProps {
  onSelectMix: (query: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onRequireAuth: () => void;
  onOpenUploads: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onSelectMix,
  onAddToPlaylist,
  onRequireAuth,
  onOpenUploads,
}) => {
  const {historyTracks, localTracks} = useLibrary();
  const {playTrack, setAudioOnly, audioOnly} = usePlayer();

  const [genre, setGenre] = useState('All');
  const [ytTracks, setYtTracks] = useState<Track[]>([]);
  const [audiusTracks, setAudiusTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const loadGenRef = useRef(0);

  const loadTrending = async (selectedGenre: string) => {
    const generation = ++loadGenRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await fetchTrendingMusic('all', selectedGenre);
      if (generation !== loadGenRef.current) return;
      setYtTracks(data.youtube || []);
      setAudiusTracks(data.audius || []);
    } catch {
      if (generation !== loadGenRef.current) return;
      setError('Could not reach the music catalog right now.');
    } finally {
      if (generation === loadGenRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    void loadTrending(genre);
  }, [genre]);

  const primaryQueue = ytTracks.length > 0 ? ytTracks : audiusTracks;

  return (
    <div className="space-y-10 pb-8">
      {/* Compact Hero / Genre Bar */}
      <section className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white md:text-3xl">
            Listen Without Interruptions
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-[#AAAAAA]">
            Ad-free background audio from YouTube Music, Open Catalog, and your local MP3s with lock-screen controls.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAudioOnly(!audioOnly)}
          className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 self-start whitespace-nowrap rounded-md border px-3.5 text-xs font-medium transition sm:self-auto ${
            audioOnly
              ? 'border-[#FF0033]/50 bg-[#FF0033]/10 text-white'
              : 'border-white/15 bg-white/[0.04] text-[#CCCCCC] hover:bg-white/10'
          }`}
        >
          <Headphones className="h-4 w-4 text-[#FF0033]" />
          <span>{audioOnly ? 'Audio Only On' : 'Audio Only Off'}</span>
        </button>
      </section>

      {/* Genre filter buttons */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {GENRES.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setGenre(g)}
            className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-md px-4 text-xs font-medium transition ${
              genre === g
                ? 'bg-white text-black'
                : 'bg-white/[0.07] text-[#CCCCCC] hover:bg-white/[0.14] hover:text-white'
            }`}
          >
            {g}
          </button>
        ))}
      </div>

      {/* Listen Again (only when user has history) */}
      {historyTracks.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Listen Again</h2>
          </div>
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2">
            {historyTracks.slice(0, 12).map((track) => (
              <button
                key={`hist_${track.source}_${track.id}`}
                type="button"
                onClick={() => playTrack(track, historyTracks)}
                className="group w-[148px] shrink-0 text-left"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-md bg-[#121212]">
                  <Artwork src={track.artworkUrl} alt={track.title} seed={track.id} className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]" />
                  <div className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/80 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    <Play className="h-4 w-4 fill-white translate-x-[1px]" />
                  </div>
                </div>
                <p className="mt-2 truncate text-sm font-medium text-white">{track.title}</p>
                <p className="truncate text-xs text-[#888888]">{track.artist}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Curated Mood Mixes */}
      <section>
        <h2 className="mb-4 font-display text-lg font-semibold text-white">Featured Mixes</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {CURATED_MIXES.map((mix) => (
            <button
              key={mix.id}
              type="button"
              onClick={() => onSelectMix(mix.query)}
              className="group text-left"
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-md bg-[#141414]">
                <img
                  src={mix.cover}
                  alt={mix.title}
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.04]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                <div className="absolute bottom-2.5 right-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#FF0033] text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                  <Play className="h-4 w-4 fill-white translate-x-[1px]" />
                </div>
              </div>
              <p className="mt-2.5 truncate text-sm font-semibold text-white">{mix.title}</p>
              <p className="truncate text-xs text-[#888888]">{mix.subtitle}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Trending / Quick Picks */}
      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              {ytTracks.length > 0 ? 'Quick Picks · YouTube Music' : 'Quick Picks · Open Catalog'}
            </h2>
            {!loading && ytTracks.length === 0 && audiusTracks.length > 0 && (
              <p className="mt-0.5 text-xs text-[#888888]">
                Showing ad-free streams from Open Catalog while YouTube Music relays refresh.
              </p>
            )}
          </div>
          {primaryQueue.length > 0 && (
            <button
              type="button"
              onClick={() => playTrack(primaryQueue[0], primaryQueue)}
              className="whitespace-nowrap rounded-md border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/10"
            >
              Play All
            </button>
          )}
        </div>

        {loading ? (
          <div className="space-y-1">
            {Array.from({length: 6}).map((_, i) => (
              <div key={i} className="flex h-[60px] items-center gap-3 border-b border-white/[0.06] px-2">
                <div className="h-11 w-11 shrink-0 animate-pulse rounded-sm bg-white/10" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-48 animate-pulse rounded bg-white/10" />
                  <div className="h-3 w-32 animate-pulse rounded bg-white/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="border border-white/10 bg-[#0F0F0F] p-6">
            <p className="text-sm text-[#CCCCCC]">{error}</p>
            <button
              type="button"
              onClick={() => void loadTrending(genre)}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-medium text-black hover:bg-white/90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <div>
            {primaryQueue.slice(0, 10).map((track, idx) => (
              <TrackRow
                key={`${track.source}_${track.id}`}
                track={track}
                queue={primaryQueue}
                index={idx}
                showIndex
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
              />
            ))}
          </div>
        )}
      </section>

      {/* Secondary Open Catalog shelf when YouTube Music is populated */}
      {!loading && ytTracks.length > 0 && audiusTracks.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Trending on Open Catalog</h2>
              <p className="mt-0.5 text-xs text-[#888888]">
                Direct full-track streams optimized for reliable lock-screen playback.
              </p>
            </div>
            <button
              type="button"
              onClick={() => playTrack(audiusTracks[0], audiusTracks)}
              className="whitespace-nowrap rounded-md border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/10"
            >
              Play All
            </button>
          </div>
          <div>
            {audiusTracks.slice(0, 8).map((track, idx) => (
              <TrackRow
                key={`aud_${track.id}`}
                track={track}
                queue={audiusTracks}
                index={idx}
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
              />
            ))}
          </div>
        </section>
      )}

      {/* Quiet shortcut to local MP3 library */}
      {localTracks.length === 0 && (
        <section className="flex flex-col items-start justify-between gap-4 border-t border-white/[0.08] pt-8 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Play Your Own MP3 Files Offline</h3>
            <p className="mt-1 text-xs text-[#888888]">
              Upload MP3, M4A, WAV, or FLAC files directly into your device storage for uninterrupted playback without data usage.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUploads}
            className="whitespace-nowrap rounded-md bg-white px-4 py-2.5 text-xs font-medium text-black transition hover:bg-white/90"
          >
            Add MP3 Files
          </button>
        </section>
      )}
    </div>
  );
};
