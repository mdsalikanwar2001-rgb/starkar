import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  ConfirmationResult,
  RecaptchaVerifier,
  User,
  createUserWithEmailAndPassword,
  getRedirectResult,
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
  needsProfileSetup: boolean;
  isAdmin: boolean;
  adminRole: AdminRoleName | null;
  theme: AppTheme;
  language: AppLanguage;
  t: (key: string) => string;
  setTheme: (theme: AppTheme) => void;
  setLanguage: (lang: AppLanguage) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateData, setPrivateData] = useState<UserPrivate | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRoleName | null>(null);
  const [theme, setThemeState] = useState<AppTheme>('dark');
  const [language, setLanguageState] = useState<AppLanguage>('en');
  const recaptchaRef = React.useRef<RecaptchaVerifier | null>(null);
  const phoneConfirmationRef = React.useRef<ConfirmationResult | null>(null);

  useEffect(() => {
    void testConnection();
    // Complete pending redirect sign-in if the user used the mobile redirect fallback
    getRedirectResult(auth).catch((err) => {
      console.warn('Redirect sign-in result check:', err?.code || err?.message);
    });
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setProfileLoaded(false);
      if (!user) {
        setProfile(null);
        setPrivateData(null);
        setAdminRole(null);
        setProfileLoaded(true);
      }
      setAuthReady(true);
    });
    return unsub;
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
          setProfile(snap.data() as PublicProfile);
        } else {
          setProfile(null);
        }
        setProfileLoaded(true);
      },
      (error) => {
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
        } else {
          setPrivateData(null);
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

  const needsProfileSetup = Boolean(authReady && firebaseUser && profileLoaded && !profile);

  const isAdmin = useMemo(() => adminRole !== null, [adminRole]);

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const setTheme = (nextTheme: AppTheme) => {
    setThemeState(nextTheme);
    if (firebaseUser && privateData) {
      updateDoc(doc(db, 'users_private', firebaseUser.uid), {
        theme: nextTheme,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const setLanguage = (nextLang: AppLanguage) => {
    setLanguageState(nextLang);
    if (firebaseUser && privateData) {
      updateDoc(doc(db, 'users_private', firebaseUser.uid), {
        language: nextLang,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const signInWithGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      // If the popup actually completed auth despite a transient COOP close error, proceed cleanly
      if (auth.currentUser) return;
      throw err;
    }
  };

  const signInWithGoogleRedirect = async () => {
    await signInWithRedirect(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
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
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `profiles/${uid}`);
    }
  };

  const updatePrivatePrefs = async (patch: Partial<UserPrivate>) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    try {
      const ref = doc(db, 'users_private', uid);
      const safePatch = { ...patch, updatedAt: serverTimestamp() };
      delete (safePatch as { uid?: string }).uid;
      await updateDoc(ref, safePatch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users_private/${uid}`);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateData,
        authReady,
        needsProfileSetup,
        isAdmin,
        adminRole,
        theme,
        language,
        t,
        setTheme,
        setLanguage,
        signInWithGoogle,
        signInWithGoogleRedirect,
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
