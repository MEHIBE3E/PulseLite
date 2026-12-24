import {Plus, X} from 'lucide-react';
import React, {useState} from 'react';
import {useAuth} from '../contexts/AuthContext';
import {useLibrary} from '../contexts/LibraryContext';
import type {Track} from '../types/music';
import {Artwork} from './Artwork';
import {GoogleSignInButton} from './GoogleSignInButton';

interface PlaylistModalProps {
  open: boolean;
  track: Track | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const PlaylistModal: React.FC<PlaylistModalProps> = ({open, track, onClose, onNotify}) => {
  const {user, signInWithGoogle} = useAuth();
  const {playlists, createPlaylist, addTrackToPlaylist} = useLibrary();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const clean = name.trim();
    if (!clean) {
      setError('Enter a playlist name.');
      return;
    }
    setBusy(true);
    try {
      const playlistId = await createPlaylist(clean, description);
      if (playlistId && track) {
        await addTrackToPlaylist(playlistId, track);
        onNotify(`Added to "${clean}"`);
      } else if (playlistId) {
        onNotify(`Created "${clean}"`);
      }
      setName('');
      setDescription('');
      onClose();
    } catch {
      setError('Could not create playlist. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handlePickPlaylist = async (playlistId: string, playlistName: string) => {
    if (!track) return;
    setBusy(true);
    try {
      const added = await addTrackToPlaylist(playlistId, track);
      onNotify(added ? `Added to "${playlistName}"` : `Already in "${playlistName}"`);
      onClose();
    } catch {
      setError('Could not add song to playlist.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md border border-white/10 bg-[#0F0F0F] p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-white">
              {track ? 'Save to Playlist' : 'New Playlist'}
            </h2>
            {track && (
              <p className="mt-0.5 truncate text-xs text-[#AAAAAA]">
                {track.title} · {track.artist}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded-md text-[#AAAAAA] hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!user ? (
          <div className="mt-5 border-t border-white/10 pt-5">
            <p className="text-sm text-[#CCCCCC]">
              Sign in with Google to save playlists and sync your library across devices.
            </p>
            <div className="mt-4 flex justify-center">
              <GoogleSignInButton onClick={() => void signInWithGoogle()} />
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {track && playlists.length > 0 && (
              <div className="max-h-52 space-y-1 overflow-y-auto border-b border-white/10 pb-4">
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePickPlaylist(pl.id, pl.name)}
                    className="flex min-h-[52px] w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition hover:bg-white/10 disabled:opacity-50"
                  >
                    <Artwork src={pl.coverUrl} alt={pl.name} seed={pl.id} size="sm" className="h-9 w-9 rounded-sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{pl.name}</p>
                      <p className="text-xs tabular-nums text-[#888888]">{pl.trackCount} songs</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
              <div>
                <label htmlFor="playlist-name" className="block text-xs font-medium text-[#AAAAAA]">
                  Playlist Name
                </label>
                <input
                  id="playlist-name"
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Night Drive Mix"
                  className="mt-1.5 w-full rounded-md border border-white/15 bg-[#161616] px-3 py-2.5 text-base text-white placeholder-[#666666] focus:border-[#FF0033] focus:outline-none md:text-sm"
                />
              </div>
              <div>
                <label htmlFor="playlist-desc" className="block text-xs font-medium text-[#AAAAAA]">
                  Description (optional)
                </label>
                <input
                  id="playlist-desc"
                  type="text"
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Background listening for late evenings"
                  className="mt-1.5 w-full rounded-md border border-white/15 bg-[#161616] px-3 py-2.5 text-base text-white placeholder-[#666666] focus:border-[#FF0033] focus:outline-none md:text-sm"
                />
              </div>
              {error && <p className="text-xs text-[#FF4D6A]">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#FF0033] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#FF2E57] disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>{track ? 'Create & Add Song' : 'Create Playlist'}</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
