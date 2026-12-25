import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getRedirectResult,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {auth, googleProvider} from '../lib/firebase';

// In-memory cache only (never stored in localStorage/sessionStorage)
let cachedYouTubeToken: string | null = null;

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authError: string | null;
  youtubeAccessToken: string | null;
  isSigningIn: boolean;
  signInWithGoogle: () => Promise<boolean>;
  reconnectYouTube: () => Promise<boolean>;
  clearYouTubeToken: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isIOSLikeBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const iPadOS = ua.includes('macintosh') && navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || iPadOS;
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true
  );
}

function shouldUseRedirectSignIn(): boolean {
  // iOS Safari and Home Screen PWAs routinely block or break OAuth popups.
  return isIOSLikeBrowser() || isStandaloneDisplay();
}

function applyCredential(result: UserCredential | null): void {
  if (!result) return;
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedYouTubeToken = credential.accessToken;
  }
}

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [youtubeAccessToken, setYoutubeAccessToken] = useState<string | null>(cachedYouTubeToken);
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void setPersistence(auth, browserLocalPersistence).catch(() => undefined);

    void getRedirectResult(auth)
      .then((result) => {
        if (cancelled || !result) return;
        applyCredential(result);
        setYoutubeAccessToken(cachedYouTubeToken);
      })
      .catch((err) => {
        if (cancelled) return;
        const code = (err as {code?: string})?.code;
        if (code && code !== 'auth/no-auth-event') {
          setAuthError('Google sign-in could not be completed. Please try again.');
        }
      });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        cachedYouTubeToken = null;
        setYoutubeAccessToken(null);
      } else if (cachedYouTubeToken) {
        setYoutubeAccessToken(cachedYouTubeToken);
      }
      setAuthReady(true);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleAuthFailure = useCallback((err: unknown): boolean => {
    const code = (err as {code?: string})?.code;
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return false;
    }
    if (code === 'auth/unauthorized-domain') {
      setAuthError(
        `This domain (${window.location.hostname}) is not authorized in Firebase Authentication → Settings → Authorized domains.`
      );
    } else if (code === 'auth/operation-not-allowed') {
      setAuthError(
        'Google sign-in is disabled in this Firebase project. Enable it under Authentication → Sign-in method.'
      );
    } else if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
      setAuthError('Firebase configuration is invalid or incomplete. Please check your project settings.');
    } else if (code === 'auth/popup-blocked') {
      setAuthError('Sign-in pop-up was blocked by the browser. Retrying with a full-page Google sign-in...');
    } else {
      setAuthError('Sign-in was cancelled or blocked. Please try again.');
    }
    return false;
  }, []);

  const performSignIn = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      if (shouldUseRedirectSignIn()) {
        await signInWithRedirect(auth, googleProvider);
        return false;
      }

      try {
        const result = await signInWithPopup(auth, googleProvider);
        applyCredential(result);
        setYoutubeAccessToken(cachedYouTubeToken);
        return true;
      } catch (err) {
        const code = (err as {code?: string})?.code;
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          await signInWithRedirect(auth, googleProvider);
          return false;
        }
        throw err;
      }
    } catch (err) {
      return handleAuthFailure(err);
    } finally {
      setIsSigningIn(false);
    }
  }, [handleAuthFailure]);

  const clearYouTubeToken = useCallback(() => {
    cachedYouTubeToken = null;
    setYoutubeAccessToken(null);
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    cachedYouTubeToken = null;
    setYoutubeAccessToken(null);
    await fbSignOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authError,
        youtubeAccessToken,
        isSigningIn,
        signInWithGoogle: performSignIn,
        reconnectYouTube: performSignIn,
        clearYouTubeToken,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
