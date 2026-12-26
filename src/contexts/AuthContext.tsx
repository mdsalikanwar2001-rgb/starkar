import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  BOOTSTRAPPED_ADMIN_EMAILS,
  OperationType,
  collection,
  db,
  doc,
  ensureSupabase,
  getDoc,
  getDocs,
  handleFirestoreError,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  testConnection,
  updateDoc,
  where,
} from '../lib/db';
import { TRANSLATIONS } from '../lib/i18n';
import { sanitizeUsername } from '../lib/media';
import type {
  AdminRoleName,
  AppLanguage,
  AppTheme,
  PublicProfile,
  UserPrivate,
} from '../lib/types';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  phoneNumber: string | null;
  emailVerified: boolean;
  providerData: { providerId: string; email: string | null }[];
}

function mapSupabaseUser(user: SupabaseUser | null): AuthUser | null {
  if (!user) return null;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const displayName =
    (typeof meta.display_name === 'string' && meta.display_name) ||
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    null;
  const photoURL =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    null;
  const providers = Array.isArray(user.identities)
    ? user.identities.map((id) => ({
        providerId: id.provider,
        email: user.email || null,
      }))
    : [];
  return {
    uid: user.id,
    email: user.email || null,
    displayName,
    photoURL,
    phoneNumber: user.phone || null,
    emailVerified: Boolean(user.email_confirmed_at),
    providerData: providers,
  };
}

interface AuthContextValue {
  authUser: AuthUser | null;
  profile: PublicProfile | null;
  privateData: UserPrivate | null;
  authReady: boolean;
  profileLoaded: boolean;
  profileLoadError: string | null;
  retryProfileLoad: () => void;
  authError: unknown | null;
  clearAuthError: () => void;
  googleOAuthUrl: string | null;
  clearGoogleOAuthUrl: () => void;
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
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string,
  ) => Promise<{ needsConfirmation?: boolean }>;
  sendPhoneOtp: (phoneNumber: string, containerId?: string) => Promise<void>;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateData, setPrivateData] = useState<UserPrivate | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<unknown | null>(null);
  const [googleOAuthUrl, setGoogleOAuthUrl] = useState<string | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [profileDocMissing, setProfileDocMissing] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [profileRetryNonce, setProfileRetryNonce] = useState(0);
  const [adminRole, setAdminRole] = useState<AdminRoleName | null>(null);
  const [theme, setThemeState] = useState<AppTheme>('dark');
  const [language, setLanguageState] = useState<AppLanguage>('en');
  const pendingPhoneRef = React.useRef<string>('');
  const userDocCheckedRef = React.useRef<string | null>(null);
  const currentUidRef = React.useRef<string | null>(null);
  const autoProvisionedUidRef = React.useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubAuth: (() => void) | null = null;
    let unsubWindow: (() => void) | null = null;
    void testConnection();

    // Parse any OAuth error parameters returned in query or hash
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
        const oauthErr =
          url.searchParams.get('error_description') ||
          url.searchParams.get('error') ||
          hashParams.get('error_description') ||
          hashParams.get('error');
        if (oauthErr) {
          setAuthError(new Error(oauthErr));
          url.searchParams.delete('error');
          url.searchParams.delete('error_description');
          url.searchParams.delete('error_code');
          window.history.replaceState(null, '', url.pathname + url.search);
        }
      } catch {
        // ignore URL parse errors
      }
    }

    void ensureSupabase()
      .then(async (supabase) => {
        if (!active) return;

        // Read persisted local session BEFORE deciding Login vs Home (never logout on refresh!)
        let { data: sessionRes, error: sessionErr } = await supabase.auth.getSession();
        if (!active) return;

        // Ensure PKCE ?code=... from Google redirect is exchanged if detectSessionInUrl did not finish yet
        if (!sessionRes.session && typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const pkceCode = params.get('code');
          if (pkceCode) {
            const exchanged = await supabase.auth.exchangeCodeForSession(pkceCode);
            if (!active) return;
            if (exchanged.error) {
              // Check if detectSessionInUrl already completed in the background
              const retrySession = await supabase.auth.getSession();
              if (retrySession.data.session) {
                sessionRes = retrySession.data;
                sessionErr = null;
              } else {
                const msg = exchanged.error.message || '';
                console.error('[STARKAR Auth] PKCE code exchange error:', msg);
                setAuthError(
                  /code verifier/i.test(msg)
                    ? new Error('Google sign-in session expired or started from another tab. Tap Continue with Google again.')
                    : exchanged.error,
                );
              }
            } else {
              sessionRes = { session: exchanged.data.session };
              sessionErr = null;
            }
          }
        }

        // Always strip OAuth ?code= / ?state= / hash tokens after resolution so refresh never retries a dead code
        if (
          typeof window !== 'undefined' &&
          (window.location.search.includes('code=') ||
            window.location.search.includes('state=') ||
            window.location.hash.includes('access_token='))
        ) {
          try {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('code');
            cleanUrl.searchParams.delete('state');
            cleanUrl.hash = '';
            window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search);
          } catch {
            // ignore
          }
        }

        if (sessionErr) {
          console.error('[STARKAR Auth] Supabase session check failed:', sessionErr.message);
        }
        const initialUser = mapSupabaseUser(sessionRes.session?.user ?? null);
        currentUidRef.current = initialUser?.uid ?? null;
        setAuthUser(initialUser);
        setProfileDocMissing(false);
        setProfileLoadError(null);
        if (!initialUser) {
          setProfile(null);
          setPrivateData(null);
          setAdminRole(null);
          setProfileLoaded(true);
        } else {
          setProfileLoaded(false);
        }
        setAuthReady(true);

        const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
          if (!active) return;
          const nextUser = mapSupabaseUser(session?.user ?? null);
          const nextUid = nextUser?.uid ?? null;
          const uidChanged = nextUid !== currentUidRef.current;
          currentUidRef.current = nextUid;
          setAuthUser(nextUser);
          if (nextUser) {
            setGoogleOAuthUrl(null);
          }
          if (!nextUser) {
            setProfile(null);
            setPrivateData(null);
            setAdminRole(null);
            setProfileDocMissing(false);
            setProfileLoadError(null);
            setProfileLoaded(true);
          } else if (uidChanged) {
            setProfileDocMissing(false);
            setProfileLoadError(null);
            setProfileLoaded(false);
          }
          setAuthReady(true);
        });
        unsubAuth = () => listener.subscription.unsubscribe();

        // Sync session when returning to preview tab after completing Google OAuth in new tab
        if (typeof window !== 'undefined') {
          const syncSessionFromStorage = () => {
            void supabase.auth.getSession().then(({ data }) => {
              if (!active) return;
              const synced = mapSupabaseUser(data.session?.user ?? null);
              if (synced && synced.uid !== currentUidRef.current) {
                currentUidRef.current = synced.uid;
                setAuthUser(synced);
                setGoogleOAuthUrl(null);
                setProfileDocMissing(false);
                setProfileLoadError(null);
                setProfileLoaded(false);
              }
            });
          };
          window.addEventListener('focus', syncSessionFromStorage);
          window.addEventListener('storage', syncSessionFromStorage);
          unsubWindow = () => {
            window.removeEventListener('focus', syncSessionFromStorage);
            window.removeEventListener('storage', syncSessionFromStorage);
          };
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error('[STARKAR Auth] Supabase initialization failed:', err);
        setAuthError(err);
        setProfileLoaded(true);
        setAuthReady(true);
      });

    return () => {
      active = false;
      unsubAuth?.();
      unsubWindow?.();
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

  const activeUid = authUser?.uid || null;

  // Listen to user's public profile, private data, and admin role in Supabase Postgres
  useEffect(() => {
    if (!authReady || !authUser || !activeUid) return;
    const uid = activeUid;

    const profileRef = doc(db, 'profiles', uid);
    const unsubProfile = onSnapshot(
      profileRef,
      (snap) => {
        setProfileLoadError(null);
        if (snap.exists()) {
          const loadedProfile = snap.data() as PublicProfile;
          setProfile(loadedProfile);
          setProfileDocMissing(false);
          if (userDocCheckedRef.current !== uid) {
            userDocCheckedRef.current = uid;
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
                      email: (authUser.email || '').slice(0, 160),
                      phone: (authUser.phoneNumber || '').slice(0, 30),
                      bio: (loadedProfile.bio || '').slice(0, 240),
                      avatarUrl: (loadedProfile.avatarUrl || '').slice(0, 2000),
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
        } else if (autoProvisionedUidRef.current !== uid) {
          // Auto-save user into Supabase "profiles" table right after login so user lands on Home/Feed immediately
          autoProvisionedUidRef.current = uid;
          const rawBase =
            authUser.displayName ||
            authUser.email?.split('@')[0] ||
            'starkar';
          const safeBase = sanitizeUsername(rawBase).slice(0, 20) || 'user';
          const uniqueUsername = sanitizeUsername(`${safeBase}_${uid.slice(0, 5)}`).slice(0, 30);
          const displayName = (authUser.displayName || authUser.email?.split('@')[0] || 'STARKAR Member').slice(0, 60);
          const avatarUrl = (authUser.photoURL || '').slice(0, 2000);
          const emailClean = (authUser.email || '').slice(0, 160);
          const autoProfile = {
            uid,
            username: uniqueUsername,
            displayName,
            email: emailClean,
            bio: '',
            avatarUrl,
            coverUrl: '',
            website: '',
            location: '',
            isPrivate: false,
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
          void setDoc(profileRef, autoProfile, { merge: true })
            .then(() => {
              try {
                window.localStorage.setItem('starkar_active_route', 'feed');
              } catch {
                // ignore
              }
              setProfile(autoProfile as unknown as PublicProfile);
              setProfileDocMissing(false);
              setProfileLoaded(true);
            })
            .catch((err) => {
              const msg = err instanceof Error ? err.message : String(err);
              console.error('Supabase auto-profile save failed:', msg);
              setProfileLoadError(
                /app_documents|profiles|schema cache|does not exist/i.test(msg)
                  ? 'Supabase table "app_documents" / "profiles" abhi create nahi hui hai. Supabase Dashboard -> SQL Editor me supabase/schema.sql run karein, phir Retry dabayein.'
                  : msg || 'Unable to save user profile to Supabase.',
              );
              setProfileLoaded(true);
            });
        } else {
          setProfile(null);
          setProfileDocMissing(true);
          setProfileLoaded(true);
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message : String(error);
        console.error('Supabase profile load error:', msg);
        setProfileLoadError(
          /app_documents|schema cache|does not exist/i.test(msg)
            ? 'Supabase table "app_documents" abhi create nahi hui hai. Supabase Dashboard -> SQL Editor me supabase/schema.sql run karein, phir Retry dabayein.'
            : msg || 'Unable to load profile from Supabase.',
        );
        setProfileLoaded(true);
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
        } else {
          setPrivateData(null);
          const defaultPrivate = {
            uid,
            email: (authUser.email || '').slice(0, 160),
            phone: (authUser.phoneNumber || '').slice(0, 30),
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
        console.error('Supabase private prefs load error:', error);
      },
    );

    // Check RBAC role
    const userEmail = (authUser.email || '').toLowerCase();
    if (BOOTSTRAPPED_ADMIN_EMAILS.some((e) => e.toLowerCase() === userEmail)) {
      setAdminRole('super_admin');
    } else {
      getDoc(doc(db, 'admins', uid))
        .then((snap) => {
          if (snap.exists()) {
            setAdminRole((snap.data()?.role as AdminRoleName) || 'admin');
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
  }, [authReady, activeUid, profileRetryNonce]);

  const retryProfileLoad = () => {
    setProfileLoadError(null);
    setProfileLoaded(false);
    setProfileRetryNonce((n) => n + 1);
  };

  const needsProfileSetup = Boolean(
    authReady && authUser && profileLoaded && profileDocMissing && !profile && !profileLoadError,
  );

  const isAdmin = useMemo(() => adminRole !== null, [adminRole]);

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const setTheme = (nextTheme: AppTheme) => {
    setThemeState(nextTheme);
    if (authUser && privateData) {
      updateDoc(doc(db, 'users_private', authUser.uid), {
        theme: nextTheme,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setDoc(
        doc(db, 'users', authUser.uid),
        { uid: authUser.uid, theme: nextTheme, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    }
  };

  const setLanguage = (nextLang: AppLanguage) => {
    setLanguageState(nextLang);
    if (authUser && privateData) {
      updateDoc(doc(db, 'users_private', authUser.uid), {
        language: nextLang,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setDoc(
        doc(db, 'users', authUser.uid),
        { uid: authUser.uid, language: nextLang, updatedAt: serverTimestamp() },
        { merge: true },
      ).catch(() => {});
    }
  };

  const clearAuthError = () => setAuthError(null);
  const clearGoogleOAuthUrl = () => setGoogleOAuthUrl(null);

  const GITHUB_PAGES_REDIRECT_URL = 'https://mdsalikanwar2001-rgb.github.io/starkar/';

  const getOAuthRedirectUrl = (): string => {
    return GITHUB_PAGES_REDIRECT_URL;
  };

  const startGoogleOAuth = async () => {
    setAuthError(null);
    setGoogleOAuthUrl(null);
    const supabase = await ensureSupabase();
    const redirectTo = getOAuthRedirectUrl();

    let inIframe = false;
    try {
      inIframe = typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      inIframe = true;
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: inIframe
        ? {
            redirectTo,
            skipBrowserRedirect: true,
          }
        : {
            redirectTo,
          },
    });
    if (error) {
      setAuthError(error);
      throw error;
    }
    if (inIframe) {
      const oauthUrl = (data?.url || '').trim();
      if (!oauthUrl || !/^https:\/\//i.test(oauthUrl)) {
        const err = new Error('Google Sign-In link could not be generated. Please use Email login or check Supabase Google Provider settings.');
        setAuthError(err);
        throw err;
      }
      setGoogleOAuthUrl(oauthUrl);
    }
  };

  const signInWithGoogle = startGoogleOAuth;
  const signInWithGooglePopup = startGoogleOAuth;
  const signInWithGoogleRedirect = startGoogleOAuth;
  const linkGoogleAccount = startGoogleOAuth;

  const checkEmailExists = async (_email: string): Promise<{ exists: boolean; methods: string[] }> => {
    return { exists: false, methods: [] };
  };

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    const supabase = await ensureSupabase();
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(error.message || 'Invalid email or password.');
    }
  };

  const signUpWithEmail = async (
    email: string,
    password: string,
    displayName: string,
  ): Promise<{ needsConfirmation?: boolean }> => {
    setAuthError(null);
    const supabase = await ensureSupabase();
    const emailRedirectTo = GITHUB_PAGES_REDIRECT_URL;
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo,
        data: {
          display_name: displayName.trim().slice(0, 60),
          full_name: displayName.trim().slice(0, 60),
        },
      },
    });
    if (error) {
      if (/already registered|already exists/i.test(error.message)) {
        const err = new Error('Is Email se Account pehle se bana hua hai! Please Login karein.');
        (err as { code?: string }).code = 'auth/email-already-in-use';
        throw err;
      }
      throw new Error(error.message || 'Unable to create account.');
    }
    if (data.user && !data.session) {
      return { needsConfirmation: true };
    }
    return { needsConfirmation: false };
  };

  const sendPhoneOtp = async (phoneNumber: string, _containerId?: string) => {
    const cleanPhone = phoneNumber.replace(/\s+/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(cleanPhone)) {
      throw new Error('Kripya country code ke saath sahi mobile number dalein (jaise +919876543210).');
    }
    const supabase = await ensureSupabase();
    const { error } = await supabase.auth.signInWithOtp({ phone: cleanPhone });
    if (error) {
      throw new Error(error.message || 'Unable to send OTP.');
    }
    pendingPhoneRef.current = cleanPhone;
  };

  const confirmPhoneOtp = async (otpCode: string) => {
    const phone = pendingPhoneRef.current;
    if (!phone) {
      throw new Error('Pehle OTP bhejein, phir code verify karein.');
    }
    const code = otpCode.trim();
    if (code.length < 4) {
      throw new Error('Sahi OTP code dalein.');
    }
    const supabase = await ensureSupabase();
    const { error } = await supabase.auth.verifyOtp({
      phone,
      token: code,
      type: 'sms',
    });
    if (error) {
      throw new Error(error.message || 'Invalid OTP code.');
    }
    pendingPhoneRef.current = '';
  };

  const sendResetEmail = async (email: string) => {
    const supabase = await ensureSupabase();
    const redirectTo = GITHUB_PAGES_REDIRECT_URL;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
    });
    if (error) {
      throw new Error(error.message || 'Unable to send reset email.');
    }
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
    if (!authUser) return;
    const uid = authUser.uid;
    const cleanUsername = sanitizeUsername(data.username);
    const cleanDisplayName = (data.displayName.trim() || 'STARKAR Member').slice(0, 60);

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
        avatarUrl: (data.avatarUrl || authUser.photoURL || '').slice(0, 2000),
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

      const privatePayload = {
        uid,
        email: (authUser.email || '').slice(0, 160),
        phone: (authUser.phoneNumber || '').slice(0, 30),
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
        ...(data.payoutQrUrl ? { payoutQrUrl: data.payoutQrUrl.slice(0, 2000) } : {}),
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
    if (!authUser) return;
    const uid = authUser.uid;
    try {
      const ref = doc(db, 'users_private', uid);

      const STRING_CAPS: Record<string, number> = {
        email: 160,
        phone: 30,
        lockChatPinHash: 128,
        appLockPinHash: 128,
        avatarStyle: 40,
        payoutQrUrl: 2000,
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
        if (
          typeof val === 'object' &&
          !Array.isArray(val) &&
          '__starkarOp' in (val as Record<string, unknown>)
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

      await setDoc(ref, { uid, ...safePatch }, { merge: true });

      const userMirror: Record<string, unknown> = { uid, updatedAt: serverTimestamp() };
      if (patch.theme) userMirror.theme = patch.theme;
      if (patch.language) userMirror.language = patch.language;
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
    const supabase = await ensureSupabase();
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        authUser,
        profile,
        privateData,
        authReady,
        profileLoaded,
        profileLoadError,
        retryProfileLoad,
        authError,
        clearAuthError,
        googleOAuthUrl,
        clearGoogleOAuthUrl,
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
