import type {DocumentData, QueryDocumentSnapshot} from 'firebase/firestore';
import {ArrowLeft, Play, Plus, RefreshCw, Shuffle, Trash2} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Artwork} from '../components/Artwork';
import {GoogleSignInButton} from '../components/GoogleSignInButton';
import {TrackRow} from '../components/TrackRow';
import {useAuth} from '../contexts/AuthContext';
import {useLibrary} from '../contexts/LibraryContext';
import {usePlayer} from '../contexts/PlayerContext';
import {getTrackKey, type Playlist, type Track} from '../types/music';

type LibraryTab = 'youtube' | 'liked' | 'playlists' | 'history';

interface LibraryViewProps {
  onNewPlaylist: () => void;
  onAddToPlaylist: (track: Track) => void;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  onNewPlaylist,
  onAddToPlaylist,
  onRequireAuth,
  onNotify,
}) => {
  const {user, isSigningIn, signInWithGoogle, reconnectYouTube, signOut} = useAuth();
  const {
    likedTracks,
    playlists,
    historyTracks,
    ytPlaylists,
    ytLikedTracks,
    ytLoading,
    ytError,
    ytNeedsReconnect,
    libraryLoading,
    hasMoreLiked,
    loadingMoreLiked,
    hasMorePlaylists,
    loadingMorePlaylists,
    hasMoreHistory,
    loadingMoreHistory,
    loadMoreLiked,
    loadMorePlaylists,
    loadMoreHistory,
    refreshYouTubeLibrary,
    loadYouTubePlaylistTracks,
    getPlaylistTracks,
    removeTrackFromPlaylist,
    deletePlaylist,
  } = useLibrary();
  const {playTrack} = usePlayer();

  const [tab, setTab] = useState<LibraryTab>('youtube');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [loadingMorePlaylistTracks, setLoadingMorePlaylistTracks] = useState(false);
  const [hasMorePlaylistTracks, setHasMorePlaylistTracks] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const playlistTracksCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const combinedLiked = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of [...ytLikedTracks, ...likedTracks]) {
      const k = getTrackKey(t);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(t);
      }
    }
    return out;
  }, [ytLikedTracks, likedTracks]);

  useEffect(() => {
    if (!selectedPlaylist) return;
    let cancelled = false;
    setLoadingTracks(true);
    setPlaylistError(null);
    setHasMorePlaylistTracks(false);
    playlistTracksCursorRef.current = null;

    if (selectedPlaylist.origin === 'youtube') {
      void loadYouTubePlaylistTracks(selectedPlaylist.id)
        .then((tracks) => {
          if (!cancelled) setPlaylistTracks(tracks);
        })
        .catch((err) => {
          if (cancelled) return;
          setPlaylistTracks([]);
          setPlaylistError(err instanceof Error ? err.message : 'Could not load playlist tracks.');
        })
        .finally(() => {
          if (!cancelled) setLoadingTracks(false);
        });
      return () => {
        cancelled = true;
      };
    }

    void getPlaylistTracks(selectedPlaylist.id)
      .then((page) => {
        if (cancelled) return;
        setPlaylistTracks(page.tracks);
        playlistTracksCursorRef.current = page.nextCursor;
        setHasMorePlaylistTracks(page.hasMore);
      })
      .catch((err) => {
        if (cancelled) return;
        setPlaylistTracks([]);
        setPlaylistError(err instanceof Error ? err.message : 'Could not load playlist tracks.');
      })
      .finally(() => {
        if (!cancelled) setLoadingTracks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlaylist?.id, selectedPlaylist?.origin, getPlaylistTracks, loadYouTubePlaylistTracks]);

  const handleLoadMorePlaylistTracks = async () => {
    if (
      !selectedPlaylist ||
      selectedPlaylist.origin === 'youtube' ||
      loadingMorePlaylistTracks ||
      !hasMorePlaylistTracks ||
      !playlistTracksCursorRef.current
    ) {
      return;
    }
    setLoadingMorePlaylistTracks(true);
    try {
      const page = await getPlaylistTracks(selectedPlaylist.id, playlistTracksCursorRef.current);
      setPlaylistTracks((prev) => [...prev, ...page.tracks]);
      playlistTracksCursorRef.current = page.nextCursor;
      setHasMorePlaylistTracks(page.hasMore);
    } catch (err) {
      setPlaylistError(err instanceof Error ? err.message : 'Could not load more tracks.');
    } finally {
      setLoadingMorePlaylistTracks(false);
    }
  };

  const handleDeletePlaylist = async (pl: Playlist) => {
    if (pl.origin === 'youtube') return;
    await deletePlaylist(pl.id);
    setSelectedPlaylist(null);
    setPlaylistTracks([]);
    onNotify(`Deleted "${pl.name}"`);
  };

  const handleRemoveTrack = async (track: Track) => {
    if (!selectedPlaylist || selectedPlaylist.origin === 'youtube') return;
    await removeTrackFromPlaylist(selectedPlaylist.id, track);
    setPlaylistTracks((prev) => prev.filter((t) => !(t.id === track.id && t.source === track.source)));
    onNotify('Removed from playlist');
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-white">Load Your YouTube Library</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#AAAAAA]">
          Sign in with Google to load your YouTube and YouTube Music playlists and liked tracks, and sync your PulseLite playlists and equalizer settings across devices.
        </p>
        <div className="mt-6 flex justify-center">
          <GoogleSignInButton onClick={() => void signInWithGoogle()} disabled={isSigningIn} />
        </div>
      </div>
    );
  }

  if (selectedPlaylist) {
    const isYouTube = selectedPlaylist.origin === 'youtube';
    return (
      <div className="space-y-6 pb-8">
        <button
          type="button"
          onClick={() => setSelectedPlaylist(null)}
          className="inline-flex items-center gap-2 text-sm text-[#AAAAAA] transition hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Library</span>
        </button>

        <div className="flex flex-col gap-6 border-b border-white/10 pb-8 sm:flex-row sm:items-end">
          <Artwork
            src={selectedPlaylist.coverUrl}
            alt={selectedPlaylist.name}
            seed={selectedPlaylist.id}
            size="lg"
            className="h-40 w-40 shrink-0 rounded-md"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#888888]">
              {isYouTube ? 'YouTube Playlist' : 'PulseLite Playlist'}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white md:text-3xl">
              {selectedPlaylist.name}
            </h1>
            {selectedPlaylist.description && (
              <p className="mt-1.5 text-sm text-[#AAAAAA]">{selectedPlaylist.description}</p>
            )}
            <p className="mt-2 text-xs tabular-nums text-[#888888]">
              {loadingTracks ? 'Loading...' : `${playlistTracks.length} songs`}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {playlistTracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => playTrack(playlistTracks[0], playlistTracks)}
                    className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-[#FF0033] px-5 text-sm font-medium text-white transition hover:bg-[#FF2E57]"
                  >
                    <Play className="h-4 w-4 fill-white" />
                    <span>Play</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...playlistTracks].sort(() => Math.random() - 0.5);
                      playTrack(shuffled[0], shuffled);
                    }}
                    className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border border-white/15 px-4 text-sm font-medium text-white transition hover:bg-white/10"
                  >
                    <Shuffle className="h-4 w-4" />
                    <span>Shuffle</span>
                  </button>
                </>
              )}
              {!isYouTube && (
                <button
                  type="button"
                  onClick={() => void handleDeletePlaylist(selectedPlaylist)}
                  className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border border-white/10 px-4 text-xs font-medium text-[#AAAAAA] transition hover:border-[#FF4D6A]/40 hover:text-[#FF4D6A]"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Delete Playlist</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {loadingTracks ? (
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
        ) : playlistError ? (
          <div className="border border-white/10 bg-[#0F0F0F] p-6">
            <p className="text-sm text-[#CCCCCC]">{playlistError}</p>
            {ytNeedsReconnect && (
              <div className="mt-4">
                <GoogleSignInButton
                  onClick={() => void reconnectYouTube()}
                  disabled={isSigningIn}
                  label="Reconnect YouTube"
                  compact
                />
              </div>
            )}
          </div>
        ) : playlistTracks.length === 0 ? (
          <p className="py-10 text-sm text-[#888888]">
            This playlist has no playable tracks yet.
          </p>
        ) : (
          <div>
            {playlistTracks.map((track, idx) => (
              <TrackRow
                key={`${track.source}_${track.id}_${idx}`}
                track={track}
                queue={playlistTracks}
                index={idx}
                showIndex
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
                onRemove={isYouTube ? undefined : (t) => void handleRemoveTrack(t)}
                removeLabel="Remove from playlist"
              />
            ))}
            {!isYouTube && hasMorePlaylistTracks && (
              <div className="pt-5 text-center">
                <button
                  type="button"
                  disabled={loadingMorePlaylistTracks}
                  onClick={() => void handleLoadMorePlaylistTracks()}
                  className="min-h-[40px] rounded-md border border-white/15 px-5 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
                >
                  {loadingMorePlaylistTracks ? 'Loading...' : 'Load more tracks'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Library</h1>
          <p className="mt-1 text-xs text-[#888888]">
            Signed in as {user.displayName || user.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!ytNeedsReconnect && (
            <button
              type="button"
              disabled={ytLoading}
              onClick={() => void refreshYouTubeLibrary()}
              className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-md border border-white/15 px-3.5 text-xs font-medium text-[#CCCCCC] transition hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${ytLoading ? 'animate-spin' : ''}`} />
              <span>Refresh YouTube</span>
            </button>
          )}
          <button
            type="button"
            onClick={onNewPlaylist}
            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap rounded-md bg-white px-4 text-xs font-medium text-black transition hover:bg-white/90"
          >
            <Plus className="h-4 w-4" />
            <span>New Playlist</span>
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="min-h-[40px] whitespace-nowrap rounded-md border border-white/15 px-3.5 text-xs font-medium text-[#CCCCCC] transition hover:bg-white/10 hover:text-white"
          >
            Sign Out
          </button>
        </div>
      </div>

      {/* Reconnect banner if page reloaded (in-memory YouTube token cleared) */}
      {ytNeedsReconnect && (
        <div className="flex flex-col items-start justify-between gap-4 border border-white/10 bg-[#0D0D0D] p-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium text-white">Reconnect YouTube Library</p>
            <p className="mt-0.5 text-xs text-[#888888]">
              Re-confirm your Google session to refresh your YouTube and YouTube Music playlists and liked songs.
            </p>
          </div>
          <GoogleSignInButton
            onClick={() => void reconnectYouTube()}
            disabled={isSigningIn}
            label="Reconnect YouTube"
            compact
          />
        </div>
      )}

      {ytError && !ytNeedsReconnect && (
        <div className="border border-amber-400/25 bg-[#191408] p-4 text-xs text-amber-100">
          {ytError}
        </div>
      )}

      {/* Tabs */}
      <div className="no-scrollbar flex items-center gap-6 overflow-x-auto border-b border-white/10">
        {(
          [
            {id: 'youtube', label: `YouTube Playlists (${ytPlaylists.length})`},
            {id: 'liked', label: `Liked Music (${combinedLiked.length})`},
            {id: 'playlists', label: `My Playlists (${playlists.length})`},
            {id: 'history', label: `History (${historyTracks.length})`},
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`relative shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition ${
              tab === item.id ? 'text-white' : 'text-[#888888] hover:text-white'
            }`}
          >
            {item.label}
            {tab === item.id && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#FF0033]" />
            )}
          </button>
        ))}
      </div>

      {/* YouTube Playlists Tab */}
      {tab === 'youtube' && (
        ytLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({length: 8}).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="aspect-square w-full animate-pulse rounded-md bg-white/10" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/10" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-white/[0.06]" />
              </div>
            ))}
          </div>
        ) : ytPlaylists.length === 0 ? (
          <div className="border border-white/10 bg-[#0C0C0C] p-8 text-center">
            <p className="text-sm text-[#AAAAAA]">
              {ytNeedsReconnect
                ? 'Connect your YouTube session above to load your playlists.'
                : 'No YouTube playlists found on this account.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {ytPlaylists.map((pl) => (
              <button
                key={`yt_${pl.id}`}
                type="button"
                onClick={() => setSelectedPlaylist(pl)}
                className="group text-left"
              >
                <div className="aspect-square w-full overflow-hidden rounded-md bg-[#141414]">
                  <Artwork
                    src={pl.coverUrl}
                    alt={pl.name}
                    seed={pl.id}
                    className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                </div>
                <p className="mt-2 truncate text-sm font-semibold text-white">{pl.name}</p>
                <p className="text-xs tabular-nums text-[#888888]">
                  YouTube · {pl.trackCount} videos
                </p>
              </button>
            ))}
          </div>
        )
      )}

      {/* Combined Liked Music Tab */}
      {tab === 'liked' && (
        ytLoading || libraryLoading ? (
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
        ) : combinedLiked.length === 0 ? (
          <p className="py-10 text-sm text-[#888888]">
            No liked songs yet. Like music on YouTube or tap the heart icon inside PulseLite.
          </p>
        ) : (
          <div>
            {combinedLiked.map((track, idx) => (
              <TrackRow
                key={`${track.source}_${track.id}`}
                track={track}
                queue={combinedLiked}
                index={idx}
                showIndex
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
              />
            ))}
            {hasMoreLiked && (
              <div className="pt-5 text-center">
                <button
                  type="button"
                  disabled={loadingMoreLiked}
                  onClick={() => void loadMoreLiked()}
                  className="min-h-[40px] rounded-md border border-white/15 px-5 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
                >
                  {loadingMoreLiked ? 'Loading...' : 'Load more liked songs'}
                </button>
              </div>
            )}
          </div>
        )
      )}

      {/* PulseLite Firestore Playlists Tab */}
      {tab === 'playlists' && (
        libraryLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({length: 4}).map((_, i) => (
              <div key={i} className="space-y-2">
                <div className="aspect-square w-full animate-pulse rounded-md bg-white/10" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/10" />
              </div>
            ))}
          </div>
        ) : playlists.length === 0 ? (
          <div className="border border-white/10 bg-[#0C0C0C] p-8 text-center">
            <p className="text-sm text-[#AAAAAA]">No PulseLite playlists yet.</p>
            <button
              type="button"
              onClick={onNewPlaylist}
              className="mt-4 inline-flex items-center gap-2 rounded-md bg-[#FF0033] px-4 py-2 text-xs font-medium text-white hover:bg-[#FF2E57]"
            >
              <Plus className="h-4 w-4" />
              <span>Create Your First Playlist</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setSelectedPlaylist(pl)}
                  className="group text-left"
                >
                  <div className="aspect-square w-full overflow-hidden rounded-md bg-[#141414]">
                    <Artwork
                      src={pl.coverUrl}
                      alt={pl.name}
                      seed={pl.id}
                      className="h-full w-full transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </div>
                  <p className="mt-2 truncate text-sm font-semibold text-white">{pl.name}</p>
                  <p className="text-xs tabular-nums text-[#888888]">{pl.trackCount} songs</p>
                </button>
              ))}
            </div>
            {hasMorePlaylists && (
              <div className="text-center">
                <button
                  type="button"
                  disabled={loadingMorePlaylists}
                  onClick={() => void loadMorePlaylists()}
                  className="min-h-[40px] rounded-md border border-white/15 px-5 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
                >
                  {loadingMorePlaylists ? 'Loading...' : 'Load more playlists'}
                </button>
              </div>
            )}
          </div>
        )
      )}

      {/* History Tab */}
      {tab === 'history' && (
        historyTracks.length === 0 ? (
          <p className="py-10 text-sm text-[#888888]">
            Songs you play will appear here automatically.
          </p>
        ) : (
          <div>
            {historyTracks.map((track, idx) => (
              <TrackRow
                key={`h_${track.source}_${track.id}`}
                track={track}
                queue={historyTracks}
                index={idx}
                onAddToPlaylist={onAddToPlaylist}
                onRequireAuth={onRequireAuth}
              />
            ))}
            {hasMoreHistory && (
              <div className="pt-5 text-center">
                <button
                  type="button"
                  disabled={loadingMoreHistory}
                  onClick={() => void loadMoreHistory()}
                  className="min-h-[40px] rounded-md border border-white/15 px-5 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
                >
                  {loadingMoreHistory ? 'Loading...' : 'Load more history'}
                </button>
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
};
