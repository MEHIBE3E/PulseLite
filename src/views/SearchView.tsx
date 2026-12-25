import {Link2, Play, RefreshCw, Search, X} from 'lucide-react';
import React, {useEffect, useRef, useState} from 'react';
import {Artwork} from '../components/Artwork';
import {TrackRow} from '../components/TrackRow';
import {useLibrary} from '../contexts/LibraryContext';
import {usePlayer} from '../contexts/PlayerContext';
import {
  extractYouTubeVideoId,
  resolveYouTubeLink,
  searchCatalogMusic,
} from '../lib/musicApi';
import type {Track} from '../types/music';

type SearchTab = 'youtube' | 'audius' | 'local';

interface SearchViewProps {
  query: string;
  initialTab?: SearchTab;
  onQueryChange: (q: string) => void;
  onAddToPlaylist: (track: Track) => void;
  onRequireAuth: () => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  query,
  initialTab = 'youtube',
  onQueryChange,
  onAddToPlaylist,
  onRequireAuth,
}) => {
  const {localTracks} = useLibrary();
  const {playTrack} = usePlayer();

  const [sourceTab, setSourceTab] = useState<SearchTab>(initialTab);
  const [results, setResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fallbackUsed, setFallbackUsed] = useState(false);

  const [urlInput, setUrlInput] = useState('');
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [resolvedTrack, setResolvedTrack] = useState<Track | null>(null);
  const searchGenRef = useRef(0);

  useEffect(() => {
    setSourceTab(initialTab);
  }, [initialTab]);

  const runSearch = async (term: string, tab: SearchTab) => {
    const generation = ++searchGenRef.current;
    const clean = term.trim();
    if (!clean) {
      setResults([]);
      setError('');
      setFallbackUsed(false);
      setLoading(false);
      return;
    }

    if (tab === 'local') {
      const lower = clean.toLowerCase();
      setResults(
        localTracks.filter(
          (t) => t.title.toLowerCase().includes(lower) || t.artist.toLowerCase().includes(lower)
        )
      );
      setFallbackUsed(false);
      setError('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    setFallbackUsed(false);
    try {
      const data = await searchCatalogMusic(clean, tab);
      if (generation !== searchGenRef.current) return;
      setResults(data.tracks || []);
      setFallbackUsed(Boolean(data.fallbackUsed));
    } catch {
      if (generation !== searchGenRef.current) return;
      setError('Search failed. Check your connection and try again.');
      setResults([]);
    } finally {
      if (generation === searchGenRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runSearch(query, sourceTab);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, sourceTab, localTracks]);

  const handleResolveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError('');
    setResolvedTrack(null);
    const trimmed = urlInput.trim();
    if (!extractYouTubeVideoId(trimmed)) {
      setUrlError('Paste a valid youtube.com, music.youtube.com, or youtu.be link.');
      return;
    }
    setResolvingUrl(true);
    try {
      const track = await resolveYouTubeLink(trimmed);
      setResolvedTrack(track);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Could not load that link.');
    } finally {
      setResolvingUrl(false);
    }
  };

  return (
    <div className="space-y-8 pb-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          Search & Paste Link
        </h1>
        <p className="mt-1 text-sm text-[#AAAAAA]">
          Find tracks on YouTube Music, Open Catalog, or your local MP3 files.
        </p>
      </div>

      {/* Inline search input for mobile convenience */}
      <div className="relative md:hidden">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#888888]" />
        <input
          type="search"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search songs, artists, or paste YouTube URL"
          className="h-11 w-full rounded-md border border-white/15 bg-[#121212] pl-10 pr-10 text-base text-white placeholder-[#666666] focus:border-[#FF0033] focus:outline-none md:text-sm"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#888888] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Source Tabs */}
      <div className="flex items-center gap-6 border-b border-white/10">
        {(
          [
            {id: 'youtube', label: 'YouTube Music'},
            {id: 'audius', label: 'Open Catalog'},
            {id: 'local', label: `Local MP3s (${localTracks.length})`},
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSourceTab(tab.id)}
            className={`relative whitespace-nowrap pb-3 text-sm font-medium transition ${
              sourceTab === tab.id ? 'text-white' : 'text-[#888888] hover:text-white'
            }`}
          >
            {tab.label}
            {sourceTab === tab.id && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#FF0033]" />
            )}
          </button>
        ))}
      </div>

      {/* Direct YouTube / YouTube Music Link Resolver */}
      <section className="border border-white/10 bg-[#0C0C0C] p-4 sm:p-5">
        <form onSubmit={(e) => void handleResolveUrl(e)} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#888888]" />
            <input
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://music.youtube.com/watch?v=..."
              className="h-11 w-full rounded-md border border-white/15 bg-[#161616] pl-10 pr-3 text-base text-white placeholder-[#666666] focus:border-[#FF0033] focus:outline-none md:text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={resolvingUrl}
            className="h-11 shrink-0 whitespace-nowrap rounded-md bg-white px-5 text-sm font-medium text-black transition hover:bg-white/90 disabled:opacity-50"
          >
            {resolvingUrl ? 'Loading...' : 'Play Link'}
          </button>
        </form>
        {urlError && <p className="mt-2 text-xs text-[#FF4D6A]">{urlError}</p>}

        {resolvedTrack && (
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-white/10 pt-4">
            <Artwork
              src={resolvedTrack.artworkUrl}
              alt={resolvedTrack.title}
              seed={resolvedTrack.id}
              className="h-14 w-14 shrink-0 rounded-sm"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{resolvedTrack.title}</p>
              <p className="truncate text-xs text-[#AAAAAA]">{resolvedTrack.artist} · YouTube Music</p>
            </div>
            <button
              type="button"
              onClick={() => playTrack(resolvedTrack, [resolvedTrack], 'audio')}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-[#FF0033] px-4 text-xs font-medium text-white transition hover:bg-[#FF2E57]"
            >
              <Play className="h-3.5 w-3.5 fill-white" />
              <span>Play Audio</span>
            </button>
            <button
              type="button"
              onClick={() => playTrack(resolvedTrack, [resolvedTrack], 'video')}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border border-white/15 px-4 text-xs font-medium text-white transition hover:bg-white/10"
            >
              <span>Play Video</span>
            </button>
          </div>
        )}
      </section>

      {/* Search Results */}
      <section>
        {fallbackUsed && (
          <p className="mb-3 text-xs text-amber-200/80">
            YouTube Music search relays are temporarily busy. Showing results from Open Catalog instead.
          </p>
        )}

        {!query.trim() ? (
          <div className="py-12 text-center">
            <p className="text-sm text-[#888888]">
              Start typing above to search songs, albums, or artists.
            </p>
          </div>
        ) : loading ? (
          <div className="space-y-1">
            {Array.from({length: 6}).map((_, i) => (
              <div key={i} className="flex h-[60px] items-center gap-3 border-b border-white/[0.06] px-2">
                <div className="h-11 w-11 shrink-0 animate-pulse rounded-sm bg-white/10" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-52 animate-pulse rounded bg-white/10" />
                  <div className="h-3 w-36 animate-pulse rounded bg-white/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="border border-white/10 bg-[#0F0F0F] p-6">
            <p className="text-sm text-[#CCCCCC]">{error}</p>
            <button
              type="button"
              onClick={() => void runSearch(query, sourceTab)}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-medium text-black"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : results.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm text-[#AAAAAA]">No tracks found for "{query}".</p>
            {sourceTab === 'youtube' && (
              <button
                type="button"
                onClick={() => setSourceTab('audius')}
                className="mt-4 rounded-md border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/10"
              >
                Search Open Catalog Instead
              </button>
            )}
          </div>
        ) : (
          <div>
            {results.map((track, idx) => (
              <TrackRow
                key={`${track.source}_${track.id}`}
                track={track}
                queue={results}
                index={idx}
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
