import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  AuthCredential,
  ConfirmationResult,
  GoogleAuthProvider,
  RecaptchaVerifier,
  User,
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  getRedirectResult,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAILS,
  OperationType,
  auth,
  authFetch,
  authPersistenceReady,
  db,
  googleProvider,
  handleFirestoreError,
  testConnection,
} from '../lib/firebase';
import { TRANSLATIONS } from '../lib/i18n';
import { sanitizeUsername } from '../lib/media';
import type {
  AdminRoleName,
  AppLanguage,
  AppTheme,
  PublicProfile,
  UserPrivate,
} from '../lib/types';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: PublicProfile | null;
  privateData: UserPrivate | null;
  authReady: boolean;
  profileLoaded: boolean;
  authError: unknown | null;
  clearAuthError: () => void;
  needsProfileSetup: boolean;
  isAdmin: boolean;
  adminRole: AdminRoleName | null;
  theme: AppTheme;
  language: AppLanguage;
  t: (key: string) => string;
  setTheme: (theme: AppTheme) => void;
  setLanguage: (lang: AppLanguage) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGooglePopup: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  linkGoogleAccount: () => Promise<void>;
  checkEmailExists: (email: string) => Promise<{ exists: boolean; methods: string[] }>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  sendPhoneOtp: (phoneNumber: string, containerId: string) => Promise<void>;
  confirmPhoneOtp: (otpCode: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  completeProfileSetup: (data: {
    username: string;
    displayName: string;
    bio: string;
    location: string;
    website: string;
    avatarUrl?: string;
    isPrivate: boolean;
    payoutQrUrl?: string;
    payoutUpiId?: string;
  }) => Promise<void>;
  updatePrivatePrefs: (patch: Partial<UserPrivate>) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const USE_POPUP_SESSION_KEY = 'starkar_use_popup_auth';

function isInstalledPWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

function shouldUseRedirectAuth(): boolean {
  if (typeof window === 'undefined') return false;
  // Inside cross-origin iframes (such as AI Studio preview), popup is required.
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  // If redirect already failed in this session, prefer popup automatically.
  try {
    if (window.sessionStorage.getItem(USE_POPUP_SESSION_KEY) === '1') {
      return false;
    }
  } catch {
    // ignore storage restriction
  }
  // Chrome Android / Desktop Installed PWAs work reliably with popup (Custom Tab)
  // because cross-origin redirects suffer from third-party storage partitioning.
  if (isInstalledPWA()) {
    return false;
  }
  const ua = window.navigator.userAgent || '';
  const isMobileOrWebView =
    /\bwv\b/i.test(ua) || /(android|iphone|ipad|ipod|mobile)/i.test(ua);
  return isMobileOrWebView;
}

function refreshServiceWorkerInBackground(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        reg.update().catch(() => {});
      });
    })
    .catch(() => {});
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateData, setPrivateData] = useState<UserPrivate | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<unknown | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [profileDocMissing, setProfileDocMissing] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRoleName | null>(null);
  const [theme, setThemeState] = useState<AppTheme>('dark');
  const [language, setLanguageState] = useState<AppLanguage>('en');
  const recaptchaRef = React.useRef<RecaptchaVerifier | null>(null);
  const phoneConfirmationRef = React.useRef<ConfirmationResult | null>(null);
  const userDocCheckedRef = React.useRef<string | null>(null);
  const pendingGoogleCredRef = React.useRef<AuthCredential | null>(null);

  useEffect(() => {
    let active = true;
    let unsubAuth: (() => void) | null = null;
    void testConnection();

    void authPersistenceReady.finally(() => {
      if (!active) return;

      // Complete pending redirect sign-in if the user signed in via redirect
      getRedirectResult(auth)
        .then((result) => {
          if (result?.user) {
            setAuthError(null);
            try {
              window.sessionStorage.removeItem(USE_POPUP_SESSION_KEY);
            } catch {
              // noop
            }
          }
        })
        .catch((err) => {
          const code = err?.code || '';
          console.error('[STARKAR Auth] Google redirect result failed:', {
            code,
            message: err?.message,
            email: err?.customData?.email,
            domain: typeof window !== 'undefined' ? window.location.hostname : '',
            online: typeof navigator !== 'undefined' ? navigator.onLine : true,
            isPWA: isInstalledPWA(),
            swControlled:
              typeof navigator !== 'undefined' && 'serviceWorker' in navigator
                ? Boolean(navigator.serviceWorker.controller)
                : false,
            error: err,
          });
          // Remember that redirect failed so the next click uses popup directly.
          try {
            window.sessionStorage.setItem(USE_POPUP_SESSION_KEY, '1');
          } catch {
            // noop
          }
          refreshServiceWorkerInBackground();
          // Do NOT surface false auth/network-request-failed errors from redirect return.
          if (code === 'auth/network-request-failed' || code === 'auth/internal-error') {
            return;
          }
          setAuthError(err);
        });

      unsubAuth = onAuthStateChanged(auth, (user) => {
        if (!active) return;
        setFirebaseUser(user);
        setProfileDocMissing(false);
        if (!user) {
          setProfile(null);
          setPrivateData(null);
          setAdminRole(null);
          setProfileLoaded(true);
        } else {
          setProfileLoaded(false);
        }
        setAuthReady(true);
      });
    });

    return () => {
      active = false;
      unsubAuth?.();
    };
  }, []);

  // Apply Tailwind v4 dark class to document root
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Listen to user's public profile, private data, and admin role
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;

    const profileRef = doc(db, 'profiles', uid);
    const unsubProfile = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const loadedProfile = snap.data() as PublicProfile;
          setProfile(loadedProfile);
          setProfileDocMissing(false);
          // Backfill users/{uid} & atomically sync to Cloud SQL PostgreSQL once per session.
          if (userDocCheckedRef.current !== uid) {
            userDocCheckedRef.current = uid;
            void authFetch('/api/sql/users/sync', {
              method: 'POST',
              body: JSON.stringify({
                profile: {
                  username: loadedProfile.username || '',
                  displayName: loadedProfile.displayName || '',
                  bio: loadedProfile.bio || '',
                  avatarUrl: loadedProfile.avatarUrl || '',
                  coverUrl: loadedProfile.coverUrl || '',
                  website: loadedProfile.website || '',
                  location: loadedProfile.location || '',
                  isPrivate: Boolean(loadedProfile.isPrivate),
                  isGoldenStar: Boolean(loadedProfile.isGoldenStar),
                  identityVerified: Boolean(loadedProfile.identityVerified),
                  subscriptionTier: loadedProfile.subscriptionTier || 'free',
                  followersCount: loadedProfile.followersCount ?? 0,
                  followingCount: loadedProfile.followingCount ?? 0,
                  postsCount: loadedProfile.postsCount ?? 0,
                  reelsCount: loadedProfile.reelsCount ?? 0,
                  status: loadedProfile.status || 'active',
                },
              }),
            }).catch(() => {});
            const userDocRef = doc(db, 'users', uid);
            getDoc(userDocRef)
              .then((uSnap) => {
                if (!uSnap.exists()) {
                  setDoc(
                    userDocRef,
                    {
                      uid,
                      username: (loadedProfile.username || '').slice(0, 30),
                      displayName: (loadedProfile.displayName || '').slice(0, 60),
                      email: (firebaseUser.email?.endsWith('@phone.starkar.app') ? '' : firebaseUser.email || '').slice(0, 160),
                      phone: (firebaseUser.phoneNumber || '').slice(0, 30),
                      bio: (loadedProfile.bio || '').slice(0, 240),
                      avatarUrl: (loadedProfile.avatarUrl || '').slice(0, 180000),
                      location: (loadedProfile.location || '').slice(0, 80),
                      website: (loadedProfile.website || '').slice(0, 200),
                      isPrivate: Boolean(loadedProfile.isPrivate),
                      postsCount: typeof loadedProfile.postsCount === 'number' ? loadedProfile.postsCount : 0,
                      theme,
                      language,
                      updatedAt: serverTimestamp(),
                    },
                    { merge: true },
                  ).catch(() => {});
                }
              })
              .catch(() => {});
          }
          setProfileLoaded(true);
        } else if (!snap.metadata.fromCache) {
          setProfile(null);
          setProfileDocMissing(true);
          setProfileLoaded(true);
        }
      },
      (error) => {
        setProfileLoaded(true);
        handleFirestoreError(error, OperationType.GET, `profiles/${uid}`);
      },
    );

    const privateRef = doc(db, 'users_private', uid);
    const unsubPrivate = onSnapshot(
      privateRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPrivate;
          setPrivateData(data);
          if (data.theme) setThemeState(data.theme);
          if (data.language) setLanguageState(data.language);
        } else if (!snap.metadata.fromCache) {
          setPrivateData(null);
          // Auto-initialize users_private ONLY when confirmed missing on server
          const defaultPrivate = {
            uid,
            email: (firebaseUser.email?.endsWith('@phone.starkar.app') ? '' : firebaseUser.email || '').slice(0, 160),
            phone: (firebaseUser.phoneNumber || '').slice(0, 30),
            language,
            theme,
            lastSeenPrivacy: 'everyone',
            readReceiptsEnabled: true,
            twoFactorEnabled: false,
            blockedIds: [],
            restrictedIds: [],
            mutedIds: [],
            closeFriendsIds: [],
            savedPostIds: [],
            updatedAt: serverTimestamp(),
          };
          setDoc(privateRef, defaultPrivate, { merge: true }).catch(() => {});
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `users_private/${uid}`);
      },
    );

    // Check RBAC role
    const userEmail = firebaseUser.email?.toLowerCase() || '';
    if (
      firebaseUser.emailVerified &&
      BOOTSTRAPPED_ADMIN_EMAILS.some((e) => e.toLowerCase() === userEmail)
    ) {
      setAdminRole('super_admin');
    } else {
      getDoc(doc(db, 'admins', uid))
        .then((snap) => {
          if (snap.exists()) {
            setAdminRole((snap.data().role as AdminRoleName) || 'admin');
          } else {
            setAdminRole(null);
          }
        })
        .catch(() => setAdminRole(null));
    }

    return () => {
      unsubProfile();
      unsubPrivate();
    };
  }, [authReady, firebaseUser]);

  const needsProfileSetup = Boolean(
    authReady && firebaseUser && profileLoaded && profileDocMissing && !profile,
  );

  const isAdmin = useMemo(() => adminRole !== null, [adminRole]);

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const setTheme = (nextTheme: AppTheme) => {
    setThemeState(nextTheme);
    if (firebaseUser && privateData) {
      updateDoc(doc(db, 'users_private', firebaseUser.uid), {
        theme: nextTheme,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setDoc(
        doc(db, 'users', firebaseUser.uid),
        { uid: firebaseUser.uid, theme: nextTheme, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    }
  };

  const setLanguage = (nextLang: AppLanguage) => {
    setLanguageState(nextLang);
    if (firebaseUser && privateData) {
      updateDoc(doc(db, 'users_private', firebaseUser.uid), {
        language: nextLang,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setDoc(
        doc(db, 'users', firebaseUser.uid),
        { uid: firebaseUser.uid, language: nextLang, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    }
  };

  const clearAuthError = () => setAuthError(null);

  const signInWithGooglePopup = async () => {
    setAuthError(null);
    try {
      // Keep signInWithPopup synchronous inside the click gesture (no preceding await).
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      // If the popup actually completed auth despite a transient COOP close error, proceed cleanly
      if (auth.currentUser) return;
      const firebaseErr = err as { code?: string; message?: string; customData?: { email?: string } };
      if (firebaseErr?.code === 'auth/account-exists-with-different-credential') {
        const cred = GoogleAuthProvider.credentialFromError(err as any);
        if (cred) {
          pendingGoogleCredRef.current = cred;
        }
      }
      console.error('[STARKAR Auth] Google popup sign-in failed:', {
        code: firebaseErr?.code,
        message: firebaseErr?.message,
        email: firebaseErr?.customData?.email,
        domain: typeof window !== 'undefined' ? window.location.hostname : '',
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        isPWA: isInstalledPWA(),
        swControlled:
          typeof navigator !== 'undefined' && 'serviceWorker' in navigator
            ? Boolean(navigator.serviceWorker.controller)
            : false,
        error: err,
      });
      if (firebaseErr?.code === 'auth/network-request-failed') {
        refreshServiceWorkerInBackground();
      }
      throw err;
    }
  };

  const signInWithGoogleRedirect = async () => {
    setAuthError(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err: unknown) {
      const firebaseErr = err as { code?: string; message?: string; customData?: { email?: string } };
      if (firebaseErr?.code === 'auth/account-exists-with-different-credential') {
        const cred = GoogleAuthProvider.credentialFromError(err as any);
        if (cred) {
          pendingGoogleCredRef.current = cred;
        }
      }
      console.error('[STARKAR Auth] Google redirect sign-in failed:', {
        code: firebaseErr?.code,
        message: firebaseErr?.message,
        email: firebaseErr?.customData?.email,
        domain: typeof window !== 'undefined' ? window.location.hostname : '',
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        isPWA: isInstalledPWA(),
        swControlled:
          typeof navigator !== 'undefined' && 'serviceWorker' in navigator
            ? Boolean(navigator.serviceWorker.controller)
            : false,
        error: err,
      });
      try {
        window.sessionStorage.setItem(USE_POPUP_SESSION_KEY, '1');
      } catch {
        // noop
      }
      refreshServiceWorkerInBackground();
      throw err;
    }
  };

  const signInWithGoogle = async () => {
    if (shouldUseRedirectAuth()) {
      try {
        await signInWithGoogleRedirect();
        return;
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/cancelled-popup-request') {
          throw err;
        }
        // Automatically retry with popup whenever redirect fails.
        await signInWithGooglePopup();
        return;
      }
    }
    try {
      await signInWithGooglePopup();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        // Fallback to redirect only when outside an iframe
        try {
          if (window.self === window.top) {
            await signInWithGoogleRedirect();
            return;
          }
        } catch {
          // Stay with original popup error inside cross-origin iframe
        }
      }
      throw err;
    }
  };

  const linkGoogleAccount = async () => {
    if (!auth.currentUser) throw new Error('Must be signed in to link Google account.');
    await linkWithPopup(auth.currentUser, googleProvider);
  };

  const checkEmailExists = async (email: string): Promise<{ exists: boolean; methods: string[] }> => {
    const cleanEmail = email.trim();
    if (!cleanEmail) return { exists: false, methods: [] };
    try {
      const methods = await fetchSignInMethodsForEmail(auth, cleanEmail);
      return {
        exists: methods.length > 0,
        methods,
      };
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        return { exists: true, methods: ['password'] };
      }
      return { exists: false, methods: [] };
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    // Link pending Google credential if user had attempted Google sign-in previously
    if (pendingGoogleCredRef.current && cred.user) {
      try {
        await linkWithCredential(cred.user, pendingGoogleCredRef.current);
        pendingGoogleCredRef.current = null;
        console.log('[STARKAR Auth] Successfully linked Google credential to existing Email account!');
      } catch (linkErr) {
        console.warn('[STARKAR Auth] Auto-link Google credential warning:', linkErr);
      }
    }
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    const cleanEmail = email.trim();
    // 1. FIRST check if this email already exists in Firebase Auth
    try {
      const methods = await fetchSignInMethodsForEmail(auth, cleanEmail);
      if (methods && methods.length > 0) {
        if (methods.includes('google.com') && !methods.includes('password')) {
          const err = new Error('Aapne is Email se pehle Google se Login kiya tha, Google se Login karein.');
          (err as { code?: string }).code = 'auth/account-exists-with-different-credential';
          throw err;
        }
        const err = new Error('Is Email se Account pehle se bana hua hai! Please Login karein.');
        (err as { code?: string }).code = 'auth/email-already-in-use';
        throw err;
      }
    } catch (checkErr: unknown) {
      const c = (checkErr as { code?: string })?.code || '';
      if (c === 'auth/email-already-in-use' || c === 'auth/account-exists-with-different-credential') {
        throw checkErr;
      }
    }

    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 60) });
    }
  };

  const sendPhoneOtp = async (phoneNumber: string, containerId: string) => {
    const cleanPhone = phoneNumber.replace(/\s+/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(cleanPhone)) {
      throw new Error('Kripya country code ke saath sahi mobile number dalein (jaise +919876543210).');
    }
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // ignore stale verifier
      }
      recaptchaRef.current = null;
    }
    const verifier = new RecaptchaVerifier(auth, containerId, { size: 'invisible' });
    recaptchaRef.current = verifier;
    phoneConfirmationRef.current = await signInWithPhoneNumber(auth, cleanPhone, verifier);
  };

  const confirmPhoneOtp = async (otpCode: string) => {
    if (!phoneConfirmationRef.current) {
      throw new Error('Pehle OTP bhejein, phir code verify karein.');
    }
    const code = otpCode.trim();
    if (code.length < 4) {
      throw new Error('Sahi OTP code dalein.');
    }
    await phoneConfirmationRef.current.confirm(code);
    phoneConfirmationRef.current = null;
  };

  const sendResetEmail = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const completeProfileSetup = async (data: {
    username: string;
    displayName: string;
    bio: string;
    location: string;
    website: string;
    avatarUrl?: string;
    isPrivate: boolean;
    payoutQrUrl?: string;
    payoutUpiId?: string;
  }) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const cleanUsername = sanitizeUsername(data.username);
    const cleanDisplayName = (data.displayName.trim() || 'STARKAR Member').slice(0, 60);

    // Check username uniqueness across active profiles (matches Firestore list rule)
    let takenByOther = false;
    try {
      const dupSnap = await getDocs(
        query(
          collection(db, 'profiles'),
          where('status', '==', 'active'),
          where('username', '==', cleanUsername),
        ),
      );
      takenByOther = dupSnap.docs.some((d) => d.id !== uid);
    } catch {
      throw new Error('Unable to verify username right now. Please try again.');
    }
    if (takenByOther) {
      throw new Error('This username already exists');
    }

    try {
      const profilePayload = {
        uid,
        username: cleanUsername,
        displayName: cleanDisplayName,
        bio: data.bio.trim().slice(0, 240),
        avatarUrl: (data.avatarUrl || firebaseUser.photoURL || '').slice(0, 180000),
        coverUrl: '',
        website: data.website.trim().slice(0, 200),
        location: data.location.trim().slice(0, 80),
        isPrivate: Boolean(data.isPrivate),
        isGoldenStar: false,
        identityVerified: false,
        subscriptionTier: 'free',
        profileTheme: 'obsidian',
        profileMusicTitle: '',
        followersCount: 0,
        followingCount: 0,
        postsCount: 0,
        reelsCount: 0,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'profiles', uid), profilePayload);

      const syntheticPhone = firebaseUser.email?.endsWith('@phone.starkar.app')
        ? firebaseUser.email.replace('@phone.starkar.app', '')
        : '';
      const privatePayload = {
        uid,
        email: (syntheticPhone ? '' : firebaseUser.email || '').slice(0, 160),
        phone: (firebaseUser.phoneNumber || syntheticPhone || '').slice(0, 30),
        language,
        theme,
        lastSeenPrivacy: 'everyone',
        readReceiptsEnabled: true,
        twoFactorEnabled: false,
        blockedIds: [],
        restrictedIds: [],
        mutedIds: [],
        closeFriendsIds: [],
        savedPostIds: [],
        ...(data.payoutQrUrl ? { payoutQrUrl: data.payoutQrUrl.slice(0, 180000) } : {}),
        ...(data.payoutUpiId?.trim() ? { payoutUpiId: data.payoutUpiId.trim().slice(0, 100) } : {}),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users_private', uid), privatePayload);

      await setDoc(
        doc(db, 'users', uid),
        {
          uid,
          username: cleanUsername,
          displayName: cleanDisplayName,
          email: privatePayload.email,
          phone: privatePayload.phone,
          bio: profilePayload.bio,
          avatarUrl: profilePayload.avatarUrl,
          location: profilePayload.location,
          website: profilePayload.website,
          isPrivate: profilePayload.isPrivate,
          postsCount: 0,
          theme,
          language,
          settings: {
            lastSeenPrivacy: 'everyone',
            readReceiptsEnabled: true,
            twoFactorEnabled: false,
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      ).catch(() => {});
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `profiles/${uid}`);
    }
  };

  const updatePrivatePrefs = async (patch: Partial<UserPrivate>) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    try {
      const ref = doc(db, 'users_private', uid);

      const STRING_CAPS: Record<string, number> = {
        email: 160,
        phone: 30,
        lockChatPinHash: 128,
        appLockPinHash: 128,
        avatarStyle: 40,
        payoutQrUrl: 180000,
        payoutUpiId: 100,
        hiddenCommentWords: 500,
        birthday: 20,
        deletionRequestedAt: 40,
        sleepStart: 10,
        sleepEnd: 10,
      };
      const LIST_CAPS: Record<string, number> = {
        adTopics: 30,
        searchHistory: 50,
        hideStoryFromIds: 200,
        blockCommentsFromIds: 200,
        blockedIds: 200,
        restrictedIds: 200,
        mutedIds: 200,
        closeFriendsIds: 200,
        savedPostIds: 300,
        repostedPostIds: 300,
        savedAudioIds: 100,
        savedReelIds: 200,
        repostedReelIds: 200,
        watchedReelIds: 100,
        savedReelFolders: 15,
        savedPaymentMethods: 10,
      };
      const ALLOWED_KEYS = new Set([
        'email', 'phone', 'lockChatPinHash', 'language', 'theme', 'createdAt',
        'lastSeenPrivacy', 'readReceiptsEnabled', 'twoFactorEnabled',
        'savedLoginEnabled', 'passkeyEnabled', 'crossShareStories', 'crossShareReels',
        'crossSharePosts', 'syncProfilePic', 'syncMemories', 'syncMediaDevices',
        'crossFriendsDiscovery', 'avatarStyle',
        'blockedIds', 'restrictedIds', 'mutedIds', 'closeFriendsIds', 'savedPostIds', 'repostedPostIds',
        'savedAudioIds', 'savedReelIds', 'repostedReelIds',
        'permCamera', 'permContacts', 'permLocation', 'permMicrophone', 'permNotifications', 'permPhotos',
        'dailyTimeLimitMinutes', 'earlyAccessEnabled', 'tabletModePref', 'tvModePref',
        'watchedReelIds', 'savedReelFolders', 'appLockEnabled', 'appLockPinHash', 'appLockBiometric',
        'payoutQrUrl', 'payoutUpiId', 'lastReadMap', 'hideLikeCounts', 'showActivityStatus',
        'allowStoryReplies', 'allowComments', 'saveStoriesToArchive', 'highQualityUploads',
        'dataSaverMode', 'sensitiveContentFilter', 'autoTranslateMessages', 'mentionsPrivacy',
        'hiddenCommentWords',
        'birthday', 'loginAlertsEnabled', 'offStarkarActivity', 'adTopics', 'personalizedAds',
        'savedPaymentMethods', 'accountDeactivated', 'deletionRequestedAt',
        'pushNotifications', 'pauseAllNotifications', 'sleepModeEnabled', 'sleepStart', 'sleepEnd',
        'breakReminderMinutes', 'notifPosts', 'notifStories', 'notifComments', 'notifFollowers',
        'notifMessages', 'notifCalls', 'notifLiveReels', 'notifBirthdays',
        'hideStoryFromIds', 'storySharingEnabled', 'locationSharingEnabled',
        'whoCanMessage', 'messageRequestsEnabled', 'whoCanAddToGroup', 'whoCanTag', 'manualTagApproval',
        'blockCommentsFromIds', 'filterOffensiveComments', 'limitNonFollowers',
        'suggestedContentPref', 'cellularDataMode', 'textSizePref', 'captionsEnabled',
        'saveOriginalPhotos', 'searchHistory',
      ]);

      const sanitizeEntry = (key: string, val: unknown): unknown => {
        if (val === undefined || val === null) return undefined;
        // Preserve Firestore FieldValue sentinels (e.g., arrayUnion, arrayRemove, serverTimestamp)
        if (
          typeof val === 'object' &&
          !Array.isArray(val) &&
          ('_methodName' in (val as Record<string, unknown>) ||
            typeof (val as { isEqual?: unknown }).isEqual === 'function')
        ) {
          return val;
        }
        if (key in STRING_CAPS && typeof val === 'string') {
          return val.slice(0, STRING_CAPS[key]);
        }
        if (key in LIST_CAPS && Array.isArray(val)) {
          return val.slice(0, LIST_CAPS[key]);
        }
        if (key === 'lastReadMap' && typeof val === 'object' && !Array.isArray(val)) {
          const entries = Object.entries(val as Record<string, number>)
            .filter(([, ts]) => typeof ts === 'number' && Number.isFinite(ts))
            .sort((a, b) => b[1] - a[1])
            .slice(0, 100);
          return Object.fromEntries(entries);
        }
        return val;
      };

      const safePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      for (const [k, v] of Object.entries(patch)) {
        if (!ALLOWED_KEYS.has(k)) continue;
        const cleanVal = sanitizeEntry(k, v);
        if (cleanVal !== undefined) {
          safePatch[k] = cleanVal;
        }
      }

      if (!privateData) {
        const initialDoc: Record<string, unknown> = {
          uid,
          email: (firebaseUser.email?.endsWith('@phone.starkar.app') ? '' : firebaseUser.email || '').slice(0, 160),
          phone: (firebaseUser.phoneNumber || '').slice(0, 30),
          language,
          theme,
          lastSeenPrivacy: 'everyone',
          readReceiptsEnabled: true,
          twoFactorEnabled: false,
          blockedIds: [],
          restrictedIds: [],
          mutedIds: [],
          closeFriendsIds: [],
          savedPostIds: [],
          ...safePatch,
          updatedAt: serverTimestamp(),
        };
        await setDoc(ref, initialDoc, { merge: true });
      } else {
        try {
          await updateDoc(ref, safePatch);
        } catch {
          const sanitizedExisting: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(privateData as unknown as Record<string, unknown>)) {
            if (!ALLOWED_KEYS.has(k)) continue;
            const cleanVal = sanitizeEntry(k, v);
            if (cleanVal !== undefined) {
              sanitizedExisting[k] = cleanVal;
            }
          }
          const fallbackDoc: Record<string, unknown> = {
            ...sanitizedExisting,
            email: (firebaseUser.email?.endsWith('@phone.starkar.app') ? '' : firebaseUser.email || '').slice(0, 160),
            phone: (firebaseUser.phoneNumber || '').slice(0, 30),
            language: privateData?.language || language,
            theme: privateData?.theme || theme,
            ...safePatch,
            uid,
            updatedAt: serverTimestamp(),
          };
          await setDoc(ref, fallbackDoc, { merge: true });
        }
      }

      const settingsMirror: Record<string, unknown> = {};
      if ('lastSeenPrivacy' in patch) settingsMirror.lastSeenPrivacy = patch.lastSeenPrivacy;
      if ('readReceiptsEnabled' in patch) settingsMirror.readReceiptsEnabled = patch.readReceiptsEnabled;
      if ('twoFactorEnabled' in patch) settingsMirror.twoFactorEnabled = patch.twoFactorEnabled;
      if ('hideLikeCounts' in patch) settingsMirror.hideLikeCounts = patch.hideLikeCounts;
      if ('allowComments' in patch) settingsMirror.allowComments = patch.allowComments;
      if ('allowStoryReplies' in patch) settingsMirror.allowStoryReplies = patch.allowStoryReplies;
      if ('showActivityStatus' in patch) settingsMirror.showActivityStatus = patch.showActivityStatus;
      if ('dailyTimeLimitMinutes' in patch) settingsMirror.dailyTimeLimitMinutes = patch.dailyTimeLimitMinutes;
      if ('pushNotifications' in patch) settingsMirror.pushNotifications = patch.pushNotifications;
      if ('dataSaverMode' in patch) settingsMirror.dataSaverMode = patch.dataSaverMode;

      const userMirror: Record<string, unknown> = {
        uid,
        updatedAt: serverTimestamp(),
      };
      if (patch.theme) userMirror.theme = patch.theme;
      if (patch.language) userMirror.language = patch.language;
      if (Object.keys(settingsMirror).length > 0) {
        userMirror.settings = settingsMirror;
      }
      setDoc(doc(db, 'users', uid), userMirror, { merge: true }).catch(() => {});
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users_private/${uid}`);
    }
  };

  const logout = async () => {
    try {
      window.localStorage.removeItem('starkar_active_route');
    } catch {
      // ignore
    }
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateData,
        authReady,
        profileLoaded,
        authError,
        clearAuthError,
        needsProfileSetup,
        isAdmin,
        adminRole,
        theme,
        language,
        t,
        setTheme,
        setLanguage,
        signInWithGoogle,
        signInWithGooglePopup,
        signInWithGoogleRedirect,
        linkGoogleAccount,
        checkEmailExists,
        signInWithEmail,
        signUpWithEmail,
        sendPhoneOtp,
        confirmPhoneOtp,
        sendResetEmail,
        completeProfileSetup,
        updatePrivatePrefs,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
