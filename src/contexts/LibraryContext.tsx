import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {
  deleteLocalAudioTrack,
  listLocalAudioTracks,
  saveLocalAudioFile,
} from '../lib/localAudioDb';
import {getFallbackArtwork} from '../lib/musicApi';
import {
  fetchUserYouTubeLikedTracks,
  fetchUserYouTubePlaylists,
  fetchYouTubePlaylistTracks,
  YouTubeAuthError,
} from '../lib/youtubeLibrary';
import {
  getTrackKey,
  type Playlist,
  type Track,
  type UserAudioPrefs,
} from '../types/music';
import {useAuth} from './AuthContext';

const LOCAL_PREFS_KEY = 'pulselite_audio_prefs_v1';
const LIKED_PAGE_SIZE = 30;
const PLAYLISTS_PAGE_SIZE = 24;
const HISTORY_PAGE_SIZE = 20;
const PLAYLIST_TRACKS_PAGE_SIZE = 30;
const DELETE_BATCH_SIZE = 450;
const HISTORY_DEDUP_MS = 60_000;

export const DEFAULT_PREFS: UserAudioPrefs = {
  audioOnlyMode: true,
  oledSaverMode: false,
  playbackRate: 1,
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0],
  preferredSource: 'youtube',
};

function sanitizeUrlForFirestore(raw: string | undefined, fallback: string, maxLen: number): string {
  const candidate = (raw || '').trim();
  if (/^https?:\/\//i.test(candidate) || /^\/[^/]/.test(candidate)) {
    return candidate.slice(0, maxLen);
  }
  if (/^https?:\/\//i.test(fallback) || /^\/[^/]/.test(fallback)) {
    return fallback.slice(0, maxLen);
  }
  return '';
}

function sanitizeTrackPayload(ownerId: string, track: Track) {
  const safeTrackId = track.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100) || 'track';
  const payload: Record<string, unknown> = {
    ownerId,
    trackId: safeTrackId,
    source: track.source,
    title: (track.title || 'Untitled').slice(0, 200),
    artist: (track.artist || 'Unknown Artist').slice(0, 120),
    artworkUrl: sanitizeUrlForFirestore(track.artworkUrl, getFallbackArtwork(track.id), 500),
    duration: Math.max(0, Math.min(86400, Number(track.duration) || 0)),
  };
  if (track.genre) payload.genre = track.genre.slice(0, 60);
  if (track.externalUrl && /^https?:\/\//i.test(track.externalUrl)) {
    payload.externalUrl = track.externalUrl.slice(0, 400);
  }
  return payload;
}

function mapDocToTrack(data: Record<string, unknown>, tsField: 'addedAt' | 'playedAt'): Track {
  const ts = data[tsField] as {toMillis?: () => number} | undefined;
  return {
    id: String(data.trackId || ''),
    source:
      data.source === 'youtube' || data.source === 'audius' || data.source === 'local'
        ? data.source
        : 'youtube',
    title: String(data.title || 'Untitled'),
    artist: String(data.artist || 'Unknown Artist'),
    artworkUrl: String(data.artworkUrl || ''),
    duration: Number(data.duration) || 0,
    genre: typeof data.genre === 'string' ? data.genre : undefined,
    externalUrl: typeof data.externalUrl === 'string' ? data.externalUrl : undefined,
    addedAtMs: ts?.toMillis ? ts.toMillis() : 0,
  };
}

function mapDocToPlaylist(d: QueryDocumentSnapshot<DocumentData>, fallbackOwnerId: string): Playlist {
  const data = d.data();
  return {
    id: d.id,
    ownerId: String(data.ownerId || fallbackOwnerId),
    name: String(data.name || 'Untitled Playlist'),
    description: String(data.description || ''),
    coverUrl: String(data.coverUrl || getFallbackArtwork(d.id)),
    trackCount: Number(data.trackCount) || 0,
    createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
    updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
    origin: 'pulselite' as const,
  };
}

function mergeByKey<T>(firstPage: T[], extraPages: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of firstPage) {
    const key = keyOf(item);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  for (const item of extraPages) {
    const key = keyOf(item);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function arePrefsEqual(a: UserAudioPrefs, b: UserAudioPrefs): boolean {
  return (
    a.audioOnlyMode === b.audioOnlyMode &&
    a.oledSaverMode === b.oledSaverMode &&
    a.playbackRate === b.playbackRate &&
    a.eqPreset === b.eqPreset &&
    a.preferredSource === b.preferredSource &&
    a.eqBands.every((v, i) => v === b.eqBands[i])
  );
}

function readLocalPrefs(): UserAudioPrefs {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<UserAudioPrefs>;
    const bands =
      Array.isArray(parsed.eqBands) && parsed.eqBands.length === 5
        ? (parsed.eqBands.map((v) => Math.max(-12, Math.min(12, Number(v) || 0))) as [
            number,
            number,
            number,
            number,
            number,
          ])
        : DEFAULT_PREFS.eqBands;
    return {
      audioOnlyMode: typeof parsed.audioOnlyMode === 'boolean' ? parsed.audioOnlyMode : true,
      oledSaverMode: typeof parsed.oledSaverMode === 'boolean' ? parsed.oledSaverMode : false,
      playbackRate: Math.max(0.5, Math.min(2.0, Number(parsed.playbackRate) || 1)),
      eqPreset: parsed.eqPreset || 'flat',
      eqBands: bands,
      preferredSource: parsed.preferredSource === 'audius' ? 'audius' : 'youtube',
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export interface PlaylistTracksPage {
  tracks: Track[];
  nextCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

interface LibraryContextValue {
  likedTracks: Track[];
  playlists: Playlist[];
  historyTracks: Track[];
  localTracks: Track[];
  ytPlaylists: Playlist[];
  ytLikedTracks: Track[];
  ytLoading: boolean;
  ytError: string | null;
  ytNeedsReconnect: boolean;
  prefs: UserAudioPrefs;
  syncing: boolean;
  libraryLoading: boolean;
  hasMoreLiked: boolean;
  loadingMoreLiked: boolean;
  hasMorePlaylists: boolean;
  loadingMorePlaylists: boolean;
  hasMoreHistory: boolean;
  loadingMoreHistory: boolean;
  loadMoreLiked: () => Promise<void>;
  loadMorePlaylists: () => Promise<void>;
  loadMoreHistory: () => Promise<void>;
  refreshYouTubeLibrary: () => Promise<void>;
  loadYouTubePlaylistTracks: (playlistId: string) => Promise<Track[]>;
  isLiked: (track: Track) => boolean;
  toggleLike: (track: Track) => Promise<boolean>;
  recordPlayHistory: (track: Track) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<string | null>;
  renamePlaylist: (playlistId: string, name: string, description?: string) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  getPlaylistTracks: (
    playlistId: string,
    cursor?: QueryDocumentSnapshot<DocumentData> | null
  ) => Promise<PlaylistTracksPage>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<boolean>;
  removeTrackFromPlaylist: (playlistId: string, track: Track) => Promise<void>;
  uploadLocalFiles: (files: FileList | File[]) => Promise<Track[]>;
  removeLocalTrack: (trackId: string) => Promise<void>;
  updatePrefs: (patch: Partial<UserAudioPrefs>) => void;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export const LibraryProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const {user, authReady, youtubeAccessToken, clearYouTubeToken} = useAuth();

  // Page 1 live snapshots (bounded reads) + cursor-loaded older pages
  const [likedPage1, setLikedPage1] = useState<Track[]>([]);
  const [likedExtra, setLikedExtra] = useState<Track[]>([]);
  const [hasMoreLiked, setHasMoreLiked] = useState(false);
  const [loadingMoreLiked, setLoadingMoreLiked] = useState(false);
  const likedCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [playlistsPage1, setPlaylistsPage1] = useState<Playlist[]>([]);
  const [playlistsExtra, setPlaylistsExtra] = useState<Playlist[]>([]);
  const [hasMorePlaylists, setHasMorePlaylists] = useState(false);
  const [loadingMorePlaylists, setLoadingMorePlaylists] = useState(false);
  const playlistsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [historyPage1, setHistoryPage1] = useState<Track[]>([]);
  const [historyExtra, setHistoryExtra] = useState<Track[]>([]);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const historyCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const hasLoadedExtraLikedRef = useRef(false);
  const hasLoadedExtraPlaylistsRef = useRef(false);
  const hasLoadedExtraHistoryRef = useRef(false);

  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [ytPlaylists, setYtPlaylists] = useState<Playlist[]>([]);
  const [ytLikedTracks, setYtLikedTracks] = useState<Track[]>([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<UserAudioPrefs>(() => readLocalPrefs());
  const [syncing, setSyncing] = useState(false);
  const [likedLoaded, setLikedLoaded] = useState(false);
  const [playlistsLoaded, setPlaylistsLoaded] = useState(false);

  const profileCreatedRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const latestPrefsRef = useRef<UserAudioPrefs>(prefs);
  const lastHistoryWriteRef = useRef<{key: string; at: number} | null>(null);
  latestPrefsRef.current = prefs;

  const likedTracks = useMemo(
    () => mergeByKey(likedPage1, likedExtra, getTrackKey),
    [likedPage1, likedExtra]
  );
  const playlists = useMemo(
    () => mergeByKey(playlistsPage1, playlistsExtra, (p) => p.id),
    [playlistsPage1, playlistsExtra]
  );
  const historyTracks = useMemo(
    () => mergeByKey(historyPage1, historyExtra, getTrackKey),
    [historyPage1, historyExtra]
  );
  const likedKeySet = useMemo(
    () => new Set(likedTracks.map((t) => getTrackKey(t))),
    [likedTracks]
  );

  // Load local MP3 library from IndexedDB on boot
  useEffect(() => {
    void listLocalAudioTracks().then(setLocalTracks);
  }, []);

  const refreshYouTubeLibrary = useCallback(async () => {
    if (!user || !youtubeAccessToken) return;
    setYtLoading(true);
    setYtError(null);
    try {
      const [pls, liked] = await Promise.all([
        fetchUserYouTubePlaylists(youtubeAccessToken, user.uid),
        fetchUserYouTubeLikedTracks(youtubeAccessToken),
      ]);
      setYtPlaylists(pls);
      setYtLikedTracks(liked);
    } catch (err) {
      if (err instanceof YouTubeAuthError) {
        clearYouTubeToken();
        setYtError(err.message);
      } else {
        setYtError(err instanceof Error ? err.message : 'Could not load YouTube library.');
      }
    } finally {
      setYtLoading(false);
    }
  }, [user, youtubeAccessToken, clearYouTubeToken]);

  const loadYouTubePlaylistTracks = useCallback(
    async (playlistId: string): Promise<Track[]> => {
      if (!youtubeAccessToken) {
        throw new YouTubeAuthError('Please reconnect your YouTube account to open this playlist.', 401);
      }
      try {
        return await fetchYouTubePlaylistTracks(playlistId, youtubeAccessToken);
      } catch (err) {
        if (err instanceof YouTubeAuthError) {
          clearYouTubeToken();
        }
        throw err;
      }
    },
    [youtubeAccessToken, clearYouTubeToken]
  );

  // Automatically fetch user's YouTube playlists & liked music right after sign-in
  useEffect(() => {
    if (!user) {
      setYtPlaylists([]);
      setYtLikedTracks([]);
      setYtError(null);
      setYtLoading(false);
      return;
    }
    if (!youtubeAccessToken) return;
    void refreshYouTubeLibrary();
  }, [user?.uid, youtubeAccessToken, refreshYouTubeLibrary]);

  // Subscribe strictly to page 1 of each user collection with server-side ordering
  // and deterministic documentId() tie-breaking (backed by firestore.indexes.json).
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setLikedPage1([]);
      setLikedExtra([]);
      setHasMoreLiked(false);
      likedCursorRef.current = null;
      hasLoadedExtraLikedRef.current = false;
      setPlaylistsPage1([]);
      setPlaylistsExtra([]);
      setHasMorePlaylists(false);
      playlistsCursorRef.current = null;
      hasLoadedExtraPlaylistsRef.current = false;
      setHistoryPage1([]);
      setHistoryExtra([]);
      setHasMoreHistory(false);
      historyCursorRef.current = null;
      hasLoadedExtraHistoryRef.current = false;
      setLikedLoaded(true);
      setPlaylistsLoaded(true);
      profileCreatedRef.current = null;
      lastHistoryWriteRef.current = null;
      return;
    }

    const uid = user.uid;
    setSyncing(true);
    setLikedLoaded(false);
    setPlaylistsLoaded(false);
    setLikedExtra([]);
    setPlaylistsExtra([]);
    setHistoryExtra([]);
    hasLoadedExtraLikedRef.current = false;
    hasLoadedExtraPlaylistsRef.current = false;
    hasLoadedExtraHistoryRef.current = false;

    // Ensure profile exists and pull preferences once
    const profilePath = `users/${uid}`;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, profilePath));
        if (snap.exists()) {
          const data = snap.data();
          const bands =
            Array.isArray(data.eqBands) && data.eqBands.length === 5
              ? (data.eqBands.map((v: unknown) => Math.max(-12, Math.min(12, Number(v) || 0))) as [
                  number,
                  number,
                  number,
                  number,
                  number,
                ])
              : DEFAULT_PREFS.eqBands;
          const loaded: UserAudioPrefs = {
            audioOnlyMode: typeof data.audioOnlyMode === 'boolean' ? data.audioOnlyMode : true,
            oledSaverMode: typeof data.oledSaverMode === 'boolean' ? data.oledSaverMode : false,
            playbackRate: Math.max(0.5, Math.min(2.0, Number(data.playbackRate) || 1)),
            eqPreset: data.eqPreset || 'flat',
            eqBands: bands,
            preferredSource: data.preferredSource === 'audius' ? 'audius' : 'youtube',
          };
          setPrefs(loaded);
          localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(loaded));
        } else {
          const current = latestPrefsRef.current;
          await setDoc(doc(db, profilePath), {
            uid,
            displayName: (user.displayName || 'Listener').slice(0, 100),
            audioOnlyMode: current.audioOnlyMode,
            oledSaverMode: current.oledSaverMode,
            playbackRate: current.playbackRate,
            eqPreset: current.eqPreset,
            eqBands: current.eqBands,
            preferredSource: current.preferredSource,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        profileCreatedRef.current = uid;
      } catch (err) {
        console.error('Profile sync error:', err);
      } finally {
        setSyncing(false);
      }
    })();

    const likedPath = `users/${uid}/liked`;
    const likedUnsub = onSnapshot(
      query(
        collection(db, likedPath),
        where('ownerId', '==', uid),
        orderBy('addedAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(LIKED_PAGE_SIZE)
      ),
      (snap) => {
        setLikedPage1(snap.docs.map((d) => mapDocToTrack(d.data(), 'addedAt')));
        // Keep cursor at end of page 1 until extra pages are explicitly loaded
        if (!hasLoadedExtraLikedRef.current) {
          likedCursorRef.current = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
          setHasMoreLiked(snap.docs.length === LIKED_PAGE_SIZE);
        }
        setLikedLoaded(true);
      },
      (err) => {
        setLikedLoaded(true);
        handleFirestoreError(err, OperationType.LIST, likedPath);
      }
    );

    const playlistsPath = `users/${uid}/playlists`;
    const playlistsUnsub = onSnapshot(
      query(
        collection(db, playlistsPath),
        where('ownerId', '==', uid),
        orderBy('updatedAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(PLAYLISTS_PAGE_SIZE)
      ),
      (snap) => {
        setPlaylistsPage1(snap.docs.map((d) => mapDocToPlaylist(d, uid)));
        if (!hasLoadedExtraPlaylistsRef.current) {
          playlistsCursorRef.current = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
          setHasMorePlaylists(snap.docs.length === PLAYLISTS_PAGE_SIZE);
        }
        setPlaylistsLoaded(true);
      },
      (err) => {
        setPlaylistsLoaded(true);
        handleFirestoreError(err, OperationType.LIST, playlistsPath);
      }
    );

    const historyPath = `users/${uid}/history`;
    const historyUnsub = onSnapshot(
      query(
        collection(db, historyPath),
        where('ownerId', '==', uid),
        orderBy('playedAt', 'desc'),
        orderBy(documentId(), 'desc'),
        limit(HISTORY_PAGE_SIZE)
      ),
      (snap) => {
        setHistoryPage1(snap.docs.map((d) => mapDocToTrack(d.data(), 'playedAt')));
        if (!hasLoadedExtraHistoryRef.current) {
          historyCursorRef.current = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
          setHasMoreHistory(snap.docs.length === HISTORY_PAGE_SIZE);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, historyPath)
    );

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      likedUnsub();
      playlistsUnsub();
      historyUnsub();
    };
  }, [authReady, user?.uid]);

  const loadMoreLiked = useCallback(async () => {
    if (!user || loadingMoreLiked || !hasMoreLiked || !likedCursorRef.current) return;
    const likedPath = `users/${user.uid}/liked`;
    setLoadingMoreLiked(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, likedPath),
          where('ownerId', '==', user.uid),
          orderBy('addedAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(likedCursorRef.current),
          limit(LIKED_PAGE_SIZE)
        )
      );
      if (snap.docs.length > 0) {
        hasLoadedExtraLikedRef.current = true;
        likedCursorRef.current = snap.docs[snap.docs.length - 1];
        setLikedExtra((prev) => [
          ...prev,
          ...snap.docs.map((d) => mapDocToTrack(d.data(), 'addedAt')),
        ]);
      }
      setHasMoreLiked(snap.docs.length === LIKED_PAGE_SIZE);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, likedPath);
    } finally {
      setLoadingMoreLiked(false);
    }
  }, [user, loadingMoreLiked, hasMoreLiked]);

  const loadMorePlaylists = useCallback(async () => {
    if (!user || loadingMorePlaylists || !hasMorePlaylists || !playlistsCursorRef.current) return;
    const playlistsPath = `users/${user.uid}/playlists`;
    setLoadingMorePlaylists(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, playlistsPath),
          where('ownerId', '==', user.uid),
          orderBy('updatedAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(playlistsCursorRef.current),
          limit(PLAYLISTS_PAGE_SIZE)
        )
      );
      if (snap.docs.length > 0) {
        hasLoadedExtraPlaylistsRef.current = true;
        playlistsCursorRef.current = snap.docs[snap.docs.length - 1];
        setPlaylistsExtra((prev) => [
          ...prev,
          ...snap.docs.map((d) => mapDocToPlaylist(d, user.uid)),
        ]);
      }
      setHasMorePlaylists(snap.docs.length === PLAYLISTS_PAGE_SIZE);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, playlistsPath);
    } finally {
      setLoadingMorePlaylists(false);
    }
  }, [user, loadingMorePlaylists, hasMorePlaylists]);

  const loadMoreHistory = useCallback(async () => {
    if (!user || loadingMoreHistory || !hasMoreHistory || !historyCursorRef.current) return;
    const historyPath = `users/${user.uid}/history`;
    setLoadingMoreHistory(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, historyPath),
          where('ownerId', '==', user.uid),
          orderBy('playedAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(historyCursorRef.current),
          limit(HISTORY_PAGE_SIZE)
        )
      );
      if (snap.docs.length > 0) {
        hasLoadedExtraHistoryRef.current = true;
        historyCursorRef.current = snap.docs[snap.docs.length - 1];
        setHistoryExtra((prev) => [
          ...prev,
          ...snap.docs.map((d) => mapDocToTrack(d.data(), 'playedAt')),
        ]);
      }
      setHasMoreHistory(snap.docs.length === HISTORY_PAGE_SIZE);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, historyPath);
    } finally {
      setLoadingMoreHistory(false);
    }
  }, [user, loadingMoreHistory, hasMoreHistory]);

  const updatePrefs = useCallback(
    (patch: Partial<UserAudioPrefs>) => {
      setPrefs((prev) => {
        const next: UserAudioPrefs = {
          ...prev,
          ...patch,
          playbackRate:
            patch.playbackRate !== undefined
              ? Math.max(0.5, Math.min(2.0, patch.playbackRate))
              : prev.playbackRate,
          eqBands:
            patch.eqBands !== undefined
              ? (patch.eqBands.map((v) => Math.max(-12, Math.min(12, Math.round(v * 2) / 2))) as [
                  number,
                  number,
                  number,
                  number,
                  number,
                ])
              : prev.eqBands,
        };
        if (arePrefsEqual(prev, next)) return prev;

        localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(next));

        if (user && profileCreatedRef.current === user.uid) {
          const uid = user.uid;
          if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = window.setTimeout(() => {
            saveTimerRef.current = null;
            const path = `users/${uid}`;
            void updateDoc(doc(db, path), {
              audioOnlyMode: next.audioOnlyMode,
              oledSaverMode: next.oledSaverMode,
              playbackRate: next.playbackRate,
              eqPreset: next.eqPreset,
              eqBands: next.eqBands,
              preferredSource: next.preferredSource,
              updatedAt: serverTimestamp(),
            }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, path));
          }, 1200);
        }
        return next;
      });
    },
    [user]
  );

  const isLiked = useCallback((track: Track) => likedKeySet.has(getTrackKey(track)), [likedKeySet]);

  const toggleLike = useCallback(
    async (track: Track): Promise<boolean> => {
      if (!user) return false;
      const key = getTrackKey(track);
      const path = `users/${user.uid}/liked/${key}`;
      let exists = likedKeySet.has(key);
      try {
        // Avoid pagination blind spot: only issue an extra getDoc when older liked pages exist.
        if (!exists && hasMoreLiked) {
          const snap = await getDoc(doc(db, path));
          exists = snap.exists();
        }
        if (exists) {
          await deleteDoc(doc(db, path));
          setLikedExtra((prev) => prev.filter((t) => getTrackKey(t) !== key));
          return false;
        }
        await setDoc(doc(db, path), {
          ...sanitizeTrackPayload(user.uid, track),
          addedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        handleFirestoreError(err, exists ? OperationType.DELETE : OperationType.CREATE, path);
      }
    },
    [user, likedKeySet, hasMoreLiked]
  );

  const recordPlayHistory = useCallback(
    async (track: Track) => {
      if (!user) return;
      const key = getTrackKey(track);
      const now = Date.now();
      // Skip duplicate writes when replaying the same track within 60 seconds.
      if (lastHistoryWriteRef.current && lastHistoryWriteRef.current.key === key && now - lastHistoryWriteRef.current.at < HISTORY_DEDUP_MS) {
        return;
      }
      lastHistoryWriteRef.current = {key, at: now};

      const path = `users/${user.uid}/history/${key}`;
      try {
        // Single direct setDoc replaces prior getDoc + conditional updateDoc/setDoc (50% fewer ops).
        await setDoc(doc(db, path), {
          ...sanitizeTrackPayload(user.uid, track),
          playedAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('History write skipped:', err);
      }
    },
    [user]
  );

  const createPlaylist = useCallback(
    async (name: string, description = ''): Promise<string | null> => {
      if (!user) return null;
      const cleanName = name.trim().slice(0, 80);
      if (!cleanName) return null;
      const playlistId = `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const path = `users/${user.uid}/playlists/${playlistId}`;
      try {
        await setDoc(doc(db, path), {
          ownerId: user.uid,
          name: cleanName,
          description: description.trim().slice(0, 240),
          coverUrl: getFallbackArtwork(playlistId),
          trackCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return playlistId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const renamePlaylist = useCallback(
    async (playlistId: string, name: string, description = '') => {
      if (!user) return;
      const cleanName = name.trim().slice(0, 80);
      if (!cleanName) return;
      const path = `users/${user.uid}/playlists/${playlistId}`;
      try {
        await updateDoc(doc(db, path), {
          name: cleanName,
          description: description.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      if (!user) return;
      const tracksPath = `users/${user.uid}/playlists/${playlistId}/tracks`;
      const playlistPath = `users/${user.uid}/playlists/${playlistId}`;
      const playlistRef = doc(db, playlistPath);
      try {
        // Chunk deletions safely below Firestore's 500-operation writeBatch limit.
        while (true) {
          const tracksSnap = await getDocs(
            query(collection(db, tracksPath), where('ownerId', '==', user.uid), limit(DELETE_BATCH_SIZE))
          );
          const batch = writeBatch(db);
          tracksSnap.docs.forEach((d) => batch.delete(d.ref));

          if (tracksSnap.docs.length < DELETE_BATCH_SIZE) {
            batch.delete(playlistRef);
            await batch.commit();
            break;
          }

          // Intermediate chunk: decrement trackCount atomically to satisfy rules.
          batch.update(playlistRef, {
            trackCount: increment(-tracksSnap.docs.length),
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
        }
        setPlaylistsExtra((prev) => prev.filter((p) => p.id !== playlistId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, playlistPath);
      }
    },
    [user]
  );

  const getPlaylistTracks = useCallback(
    async (
      playlistId: string,
      cursor: QueryDocumentSnapshot<DocumentData> | null = null
    ): Promise<PlaylistTracksPage> => {
      if (!user) return {tracks: [], nextCursor: null, hasMore: false};
      const path = `users/${user.uid}/playlists/${playlistId}/tracks`;
      try {
        const constraints = [
          where('ownerId', '==', user.uid),
          orderBy('addedAt', 'desc'),
          orderBy(documentId(), 'desc'),
          ...(cursor ? [startAfter(cursor)] : []),
          limit(PLAYLIST_TRACKS_PAGE_SIZE),
        ];
        const snap = await getDocs(query(collection(db, path), ...constraints));
        return {
          tracks: snap.docs.map((d) => mapDocToTrack(d.data(), 'addedAt')),
          nextCursor: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
          hasMore: snap.docs.length === PLAYLIST_TRACKS_PAGE_SIZE,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    },
    [user]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, track: Track): Promise<boolean> => {
      if (!user) return false;
      const key = getTrackKey(track);
      const trackPath = `users/${user.uid}/playlists/${playlistId}/tracks/${key}`;
      const playlistPath = `users/${user.uid}/playlists/${playlistId}`;
      try {
        const existingSnap = await getDoc(doc(db, trackPath));
        if (existingSnap.exists()) return false;

        const batch = writeBatch(db);
        batch.set(doc(db, trackPath), {
          ...sanitizeTrackPayload(user.uid, track),
          playlistId,
          addedAt: serverTimestamp(),
        });
        batch.update(doc(db, playlistPath), {
          trackCount: increment(1),
          coverUrl: sanitizeUrlForFirestore(track.artworkUrl, getFallbackArtwork(track.id), 500),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, trackPath);
      }
    },
    [user]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      if (!user) return;
      const key = getTrackKey(track);
      const trackPath = `users/${user.uid}/playlists/${playlistId}/tracks/${key}`;
      const playlistPath = `users/${user.uid}/playlists/${playlistId}`;
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, trackPath));
        batch.update(doc(db, playlistPath), {
          trackCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, trackPath);
      }
    },
    [user]
  );

  const uploadLocalFiles = useCallback(async (files: FileList | File[]): Promise<Track[]> => {
    const arr = Array.from(files).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|m4a|mp4|wav|flac|ogg|aac|opus|webm|caf)$/i.test(f.name)
    );
    const added: Track[] = [];
    for (const file of arr) {
      const track = await saveLocalAudioFile(file);
      added.push(track);
    }
    if (added.length > 0) {
      setLocalTracks((prev) => [...added, ...prev]);
    }
    return added;
  }, []);

  const removeLocalTrack = useCallback(async (trackId: string) => {
    await deleteLocalAudioTrack(trackId);
    setLocalTracks((prev) => prev.filter((t) => t.id !== trackId));
  }, []);

  const ytNeedsReconnect = Boolean(user && !youtubeAccessToken);
  const libraryLoading = Boolean(user && (!likedLoaded || !playlistsLoaded));

  return (
    <LibraryContext.Provider
      value={{
        likedTracks,
        playlists,
        historyTracks,
        localTracks,
        ytPlaylists,
        ytLikedTracks,
        ytLoading,
        ytError,
        ytNeedsReconnect,
        prefs,
        syncing,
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
        isLiked,
        toggleLike,
        recordPlayHistory,
        createPlaylist,
        renamePlaylist,
        deletePlaylist,
        getPlaylistTracks,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        uploadLocalFiles,
        removeLocalTrack,
        updatePrefs,
      }}
    >
      {children}
    </LibraryContext.Provider>
  );
};

export function useLibrary(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used inside LibraryProvider');
  return ctx;
}
