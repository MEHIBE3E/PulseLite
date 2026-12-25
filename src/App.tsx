import {
  HardDrive,
  Home,
  Library,
  Search,
  User,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useState} from 'react';
import {ErrorBoundary} from './components/ErrorBoundary';
import {GoogleSignInButton} from './components/GoogleSignInButton';
import {NowPlayingOverlay} from './components/NowPlayingOverlay';
import {OfflineIndicator} from './components/OfflineIndicator';
import {OledSaverOverlay} from './components/OledSaverOverlay';
import {PlayerBar} from './components/PlayerBar';
import {PlaylistModal} from './components/PlaylistModal';
import {PWAInstallButton} from './components/PWAInstallButton';
import {AuthProvider, useAuth} from './contexts/AuthContext';
import {LibraryProvider} from './contexts/LibraryContext';
import {PlayerProvider, usePlayer} from './contexts/PlayerContext';
import type {AppView, Track} from './types/music';
import {HomeView} from './views/HomeView';
import {LibraryView} from './views/LibraryView';
import {SearchView} from './views/SearchView';
import {UploadsView} from './views/UploadsView';

const NAV_ITEMS: Array<{id: AppView; label: string; icon: React.ComponentType<{className?: string}>}> = [
  {id: 'home', label: 'Home', icon: Home},
  {id: 'search', label: 'Search', icon: Search},
  {id: 'library', label: 'Library', icon: Library},
  {id: 'uploads', label: 'Uploads', icon: HardDrive},
];

const MusicAppShell: React.FC = () => {
  const {user, authError, isSigningIn, signInWithGoogle} = useAuth();
  const {currentTrack} = usePlayer();

  const [view, setView] = useState<AppView>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTab, setSearchTab] = useState<'youtube' | 'audius' | 'local'>('youtube');
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (authError) notify(authError);
  }, [authError, notify]);

  const handleSignIn = async () => {
    const ok = await signInWithGoogle();
    if (ok) {
      setView('library');
      notify('Signed in — loading your library...');
    }
  };

  const openAddToPlaylist = (track: Track) => {
    setPlaylistModalTrack(track);
    setPlaylistModalOpen(true);
  };

  const openNewPlaylist = () => {
    setPlaylistModalTrack(null);
    setPlaylistModalOpen(true);
  };

  const handleRequireAuth = () => {
    notify('Sign in with Google to save favorites and playlists.');
  };

  const handleSelectMix = (q: string) => {
    setSearchQuery(q);
    setSearchTab('youtube');
    setView('search');
  };

  const handleJumpSearchOpenCatalog = (q: string) => {
    setSearchQuery(q);
    setSearchTab('audius');
    setView('search');
  };

  return (
    <div className="flex min-h-dvh bg-[#030303] text-white">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-white/[0.08] bg-[#030303] px-3 py-4 lg:flex">
        <button
          type="button"
          onClick={() => setView('home')}
          className="flex items-center gap-2.5 px-3 py-2 text-left whitespace-nowrap shrink-0"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#FF0033] bg-[#0F0F0F]">
            <span className="ml-[2px] h-0 w-0 border-y-[5px] border-l-[8px] border-y-transparent border-l-white" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-white">PulseLite</span>
        </button>

        <nav className="mt-6 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`flex min-h-[44px] w-full items-center gap-3.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition ${
                  active ? 'bg-white/[0.1] text-white' : 'text-[#AAAAAA] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-3 border-t border-white/[0.08] pt-4">
          <PWAInstallButton />
          <p className="px-2 text-[11px] leading-relaxed text-[#666666]">
            Lock screen controls work for audio, local MP3s, and music videos after the screen locks.
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col lg:pl-[232px]">
        {/* Top Header */}
        <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#030303]/95 backdrop-blur-md pt-safe">
          <div className="flex h-[54px] items-center justify-between gap-4 px-4 md:h-16 md:px-8">
          {/* Mobile Brand Mark */}
          <button
            type="button"
            onClick={() => setView('home')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 lg:hidden"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#FF0033] bg-[#0F0F0F]">
              <span className="ml-[1px] h-0 w-0 border-y-[4px] border-l-[6px] border-y-transparent border-l-white" />
            </span>
            <span className="font-display text-base font-bold tracking-tight text-white">PulseLite</span>
          </button>

          {/* Desktop Search Bar */}
          <div className="relative hidden max-w-md flex-1 md:block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#888888]" />
            <input
              type="text"
              value={searchQuery}
              onFocus={() => {
                if (view !== 'search') setView('search');
              }}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (view !== 'search') setView('search');
              }}
              placeholder="Search YouTube Music or paste URL..."
              className="h-10 w-full rounded-md border border-white/10 bg-[#121212] pl-10 pr-9 text-sm text-white placeholder-[#777777] transition focus:border-white/30 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#888888] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Right Action (Single Primary) */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => setView('library')}
                className="inline-flex min-h-[38px] items-center gap-2 whitespace-nowrap rounded-md border border-white/15 bg-white/[0.06] px-3 text-xs font-medium text-white transition hover:bg-white/15"
              >
                <User className="h-4 w-4 shrink-0" />
                <span className="max-w-[110px] truncate">{user.displayName?.split(' ')[0] || 'Library'}</span>
              </button>
            ) : (
              <GoogleSignInButton
                onClick={() => void handleSignIn()}
                disabled={isSigningIn}
                label="Sign In"
                compact
              />
            )}
          </div>
          </div>
        </header>

        {/* Active View */}
        <main
          className={`mx-auto w-full max-w-6xl flex-1 px-4 pt-6 md:px-8 md:pt-8 ${
            currentTrack
              ? 'pb-[calc(132px+env(safe-area-inset-bottom,0px))] lg:pb-[96px]'
              : 'pb-[calc(76px+env(safe-area-inset-bottom,0px))] lg:pb-10'
          }`}
        >
          {view === 'home' && (
            <HomeView
              onSelectMix={handleSelectMix}
              onAddToPlaylist={openAddToPlaylist}
              onRequireAuth={handleRequireAuth}
              onOpenUploads={() => setView('uploads')}
            />
          )}
          {view === 'search' && (
            <SearchView
              query={searchQuery}
              initialTab={searchTab}
              onQueryChange={setSearchQuery}
              onAddToPlaylist={openAddToPlaylist}
              onRequireAuth={handleRequireAuth}
            />
          )}
          {view === 'library' && (
            <LibraryView
              onNewPlaylist={openNewPlaylist}
              onAddToPlaylist={openAddToPlaylist}
              onRequireAuth={handleRequireAuth}
              onNotify={notify}
            />
          )}
          {view === 'uploads' && (
            <UploadsView
              onAddToPlaylist={openAddToPlaylist}
              onRequireAuth={handleRequireAuth}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Persistent Fixed Bottom Stack (Mini-Player + Mobile Tab Bar) */}
      <div className="fixed bottom-0 left-0 right-0 z-40 lg:left-[232px]">
        <PlayerBar onRequireAuth={handleRequireAuth} />

        {/* Mobile Bottom Tab Bar */}
        <nav
          aria-label="Primary Navigation"
          className="border-t border-white/[0.08] bg-[#060606]/95 backdrop-blur-md pb-safe lg:hidden"
        >
          <div className="grid h-[56px] grid-cols-4 items-center">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition ${
                    active ? 'text-white' : 'text-[#777777]'
                  }`}
                >
                  <Icon className={`h-5 w-5 ${active ? 'text-[#FF0033]' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Overlays & Modals */}
      <NowPlayingOverlay
        onAddToPlaylist={openAddToPlaylist}
        onRequireAuth={handleRequireAuth}
        onJumpSearchOpenCatalog={handleJumpSearchOpenCatalog}
      />
      <OledSaverOverlay />
      <PlaylistModal
        open={playlistModalOpen}
        track={playlistModalTrack}
        onClose={() => setPlaylistModalOpen(false)}
        onNotify={notify}
      />
      <OfflineIndicator />

      {/* Subtle Toast */}
      {toast && (
        <div
          role="status"
          className="fixed left-1/2 top-[calc(4.5rem+env(safe-area-inset-top,0px))] z-[85] max-w-[90vw] -translate-x-1/2 truncate border border-white/15 bg-[#1A1A1A] px-4 py-2 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <LibraryProvider>
          <PlayerProvider>
            <MusicAppShell />
          </PlayerProvider>
        </LibraryProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
