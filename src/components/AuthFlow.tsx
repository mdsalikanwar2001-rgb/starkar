import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Eye,
  EyeOff,
  Mail,
  Moon,
  QrCode,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { uploadPhotoToCloudinary } from '../lib/cloudinary';
import { sanitizeUsername } from '../lib/media';
import { useAuth } from '../contexts/AuthContext';
import { BrandLogo, GoldenStarSvg } from './BrandMark';

type AuthMode = 'welcome' | 'login' | 'signup' | 'forgot';

export function AuthFlow() {
  const {
    authReady,
    profileLoadError,
    retryProfileLoad,
    authError,
    clearAuthError,
    googleOAuthUrl,
    clearGoogleOAuthUrl,
    firebaseUser,
    needsProfileSetup,
    signInWithGoogle,
    signInWithGooglePopup,
    signInWithGoogleRedirect,
    checkEmailExists,
    signInWithEmail,
    signUpWithEmail,
    sendResetEmail,
    completeProfileSetup,
    theme,
    setTheme,
    t,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>(() => {
    if (typeof window === 'undefined') return 'welcome';
    const action = new URLSearchParams(window.location.search).get('action');
    if (action === 'login') return 'login';
    if (action === 'signup') return 'signup';
    return 'welcome';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionPrompt, setActionPrompt] = useState<'none' | 'go_to_login' | 'go_to_signup' | 'go_to_google'>('none');
  const [googleFallback, setGoogleFallback] = useState<'none' | 'redirect' | 'popup'>('none');
  const [notice, setNotice] = useState('');

  // Profile setup fields
  const [setupUsername, setSetupUsername] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupBio, setSetupBio] = useState('');
  const [setupLocation, setSetupLocation] = useState('');
  const [setupWebsite, setSetupWebsite] = useState('');
  const [setupPrivate, setSetupPrivate] = useState(false);
  const [setupAvatar, setSetupAvatar] = useState('');
  const [setupPayoutQr, setSetupPayoutQr] = useState('');
  const [setupPayoutUpi, setSetupPayoutUpi] = useState('');

  useEffect(() => {
    if (needsProfileSetup && firebaseUser) {
      let savedName = '';
      try {
        savedName = window.sessionStorage.getItem('starkar_pending_name') || '';
        if (savedName) window.sessionStorage.removeItem('starkar_pending_name');
      } catch {
        // Ignore storage errors
      }
      const baseName =
        savedName || firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Creator';
      setSetupName(baseName);
      setSetupUsername(sanitizeUsername(baseName.replace(/\s+/g, '_')));
      setSetupAvatar(firebaseUser.photoURL || '');
    }
  }, [needsProfileSetup, firebaseUser]);

  const formatAuthError = (
    err: unknown,
    provider: 'google' | 'email' = 'google',
  ): string => {
    const firebaseErr = err as { code?: string; message?: string } | null;
    const code = typeof firebaseErr?.code === 'string' ? firebaseErr.code : '';
    const rawMsg =
      err instanceof Error ? err.message : typeof firebaseErr?.message === 'string' ? firebaseErr.message : String(err);

    console.error(`[STARKAR Auth Error - ${provider}]`, {
      code,
      message: rawMsg,
      domain: typeof window !== 'undefined' ? window.location.hostname : '',
      error: err,
    });

    if (code === 'auth/cancelled-popup-request' || rawMsg.includes('auth/cancelled-popup-request')) {
      return '';
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      rawMsg.includes('auth/popup-blocked') ||
      rawMsg.includes('auth/popup-closed-by-user')
    ) {
      setGoogleFallback('redirect');
      return `Sign-in popup was closed or blocked. Try Redirect Sign-In instead. (${code || 'popup-closed'})`;
    }
    if (
      code === 'auth/unauthorized-domain' ||
      rawMsg.includes('auth/unauthorized-domain')
    ) {
      setGoogleFallback('none');
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `Domain "${host}" is not authorized in Firebase Authentication. (${code || 'auth/unauthorized-domain'})`;
    }
    if (
      code === 'auth/operation-not-allowed' ||
      rawMsg.includes('auth/operation-not-allowed')
    ) {
      setGoogleFallback('none');
      if (provider === 'google') {
        return `Google Sign-In is disabled in Firebase Console. Enable it under Authentication → Sign-in method → Google. (${code || 'auth/operation-not-allowed'})`;
      }
      return `Email/Password sign-in is disabled in Firebase Console. (${code || 'auth/operation-not-allowed'})`;
    }
    if (
      code === 'auth/account-exists-with-different-credential' ||
      rawMsg.includes('auth/account-exists-with-different-credential')
    ) {
      setGoogleFallback('none');
      setActionPrompt('go_to_google');
      return 'Aapne is Email se pehle Google se Login kiya tha, Google se Login karein.';
    }
    if (
      code === 'auth/network-request-failed' ||
      rawMsg.includes('auth/network-request-failed')
    ) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setGoogleFallback('none');
        return 'You are offline. Reconnect to the internet and try again.';
      }
      setGoogleFallback(provider === 'google' ? 'popup' : 'none');
      return provider === 'google'
        ? 'Google Sign-In could not complete in this session. Tap Continue with Google again or use Popup Sign-In below.'
        : 'Unable to reach authentication service right now. Please try again.';
    }
    if (
      code === 'auth/web-storage-unsupported' ||
      rawMsg.includes('auth/web-storage-unsupported')
    ) {
      setGoogleFallback('popup');
      return `Browser storage is blocked. Allow cookies/storage or try Popup Sign-In. (${code || 'auth/web-storage-unsupported'})`;
    }
    if (
      code === 'auth/invalid-api-key' ||
      rawMsg.includes('auth/invalid-api-key')
    ) {
      setGoogleFallback('none');
      return `Invalid Firebase API key configuration. (${code || 'auth/invalid-api-key'})`;
    }
    if (
      code === 'auth/user-not-found' ||
      rawMsg.includes('auth/user-not-found')
    ) {
      setGoogleFallback('none');
      setActionPrompt('go_to_signup');
      return 'Is Email se koi Account nahi hai, pehle Sign Up karein.';
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      rawMsg.includes('auth/invalid-credential') ||
      rawMsg.includes('auth/wrong-password')
    ) {
      setGoogleFallback('none');
      return 'Invalid email or password.';
    }
    if (code === 'auth/email-already-in-use' || rawMsg.includes('auth/email-already-in-use')) {
      setGoogleFallback('none');
      setActionPrompt('go_to_login');
      return 'Is Email se Account pehle se bana hua hai! Please Login karein.';
    }
    if (code === 'auth/weak-password' || rawMsg.includes('auth/weak-password')) {
      setGoogleFallback('none');
      return 'Password must be at least 6 characters.';
    }
    if (code === 'auth/invalid-email' || rawMsg.includes('auth/invalid-email')) {
      setGoogleFallback('none');
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/too-many-requests' || rawMsg.includes('auth/too-many-requests')) {
      setGoogleFallback('none');
      return 'Too many attempts. Please wait a moment and try again.';
    }
    if (/unsupported provider|provider is not enabled/i.test(rawMsg)) {
      setGoogleFallback('none');
      return 'Supabase me Google Login abhi OFF hai. Supabase Dashboard -> Authentication -> Providers -> Google ko ON karein, ya Email/Password se login karein.';
    }
    if (/invalid login credentials/i.test(rawMsg)) {
      setGoogleFallback('none');
      return 'Invalid email or password.';
    }
    if (/email not confirmed/i.test(rawMsg)) {
      setGoogleFallback('none');
      return 'Please verify your email link first, then log in.';
    }
    setGoogleFallback('none');
    return code ? `${rawMsg} (${code})` : rawMsg || 'Sign-in failed. Please try Email/Password login.';
  };

  useEffect(() => {
    if (authError) {
      const formatted = formatAuthError(authError, 'google');
      if (formatted) setError(formatted);
      clearAuthError();
    }
  }, [authError]);

  const handleGoogle = async () => {
    setError('');
    setNotice('');
    setActionPrompt('none');
    setGoogleFallback('none');
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatAuthError(err, 'google'));
    } finally {
      setBusy(false);
    }
  };

  const handleGooglePopup = async () => {
    setError('');
    setNotice('');
    setActionPrompt('none');
    setGoogleFallback('none');
    setBusy(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setError(formatAuthError(err, 'google'));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleRedirect = async () => {
    setError('');
    setActionPrompt('none');
    setGoogleFallback('none');
    setNotice('Redirecting to Google Sign-In...');
    setBusy(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      setNotice('');
      setError(formatAuthError(err, 'google'));
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setActionPrompt('none');
    setBusy(true);
    const cleanEmail = email.trim();

    try {
      if (mode === 'login') {
        try {
          await signInWithEmail(cleanEmail, password);
        } catch (loginErr: unknown) {
          const errCode = (loginErr as { code?: string })?.code || '';
          if (errCode === 'auth/user-not-found') {
            setActionPrompt('go_to_signup');
            setError('Is Email se koi Account nahi hai, pehle Sign Up karein.');
            return;
          }
          if (errCode === 'auth/invalid-credential') {
            try {
              const res = await checkEmailExists(cleanEmail);
              if (!res.exists || res.methods.length === 0) {
                setActionPrompt('go_to_signup');
                setError('Is Email se koi Account nahi hai, pehle Sign Up karein.');
                return;
              } else if (res.methods.includes('google.com') && !res.methods.includes('password')) {
                setActionPrompt('go_to_google');
                setError('Aapne is Email se pehle Google se Login kiya tha, Google se Login karein.');
                return;
              }
            } catch {
              // fallback to standard invalid credential
            }
          }
          throw loginErr;
        }
      } else if (mode === 'signup') {
        // 1. FIRST check if this email already exists in Firebase Auth
        try {
          const res = await checkEmailExists(cleanEmail);
          if (res.exists && res.methods.length > 0) {
            if (res.methods.includes('google.com') && !res.methods.includes('password')) {
              setActionPrompt('go_to_google');
              setError('Aapne is Email se pehle Google se Login kiya tha, Google se Login karein.');
              return;
            }
            setActionPrompt('go_to_login');
            setError('Is Email se Account pehle se bana hua hai! Please Login karein.');
            return;
          }
        } catch (checkErr: unknown) {
          const checkCode = (checkErr as { code?: string })?.code || '';
          if (checkCode === 'auth/email-already-in-use') {
            setActionPrompt('go_to_login');
            setError('Is Email se Account pehle se bana hua hai! Please Login karein.');
            return;
          }
          if (checkCode === 'auth/account-exists-with-different-credential') {
            setActionPrompt('go_to_google');
            setError('Aapne is Email se pehle Google se Login kiya tha, Google se Login karein.');
            return;
          }
        }

        const result = await signUpWithEmail(cleanEmail, password, displayName);
        if (result?.needsConfirmation) {
          setNotice('Verification link aapke email par bhej diya gaya hai! Email verify karke Sign In karein.');
          setMode('login');
        }
      } else if (mode === 'forgot') {
        await sendResetEmail(cleanEmail);
        setNotice('Password reset link aapke email par bhej diya gaya hai.');
      }
    } catch (err) {
      setError(formatAuthError(err, 'email'));
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = await uploadPhotoToCloudinary(file, 'starkar/avatars');
      setSetupAvatar(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload avatar');
    }
  };

  const handleProfileSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!setupName.trim() || setupUsername.trim().length < 3) {
      setError('Display name and a username (min 3 characters) are required.');
      return;
    }
    setBusy(true);
    try {
      await completeProfileSetup({
        username: setupUsername,
        displayName: setupName,
        bio: setupBio,
        location: setupLocation,
        website: setupWebsite,
        avatarUrl: setupAvatar,
        isPrivate: setupPrivate,
        payoutQrUrl: setupPayoutQr || undefined,
        payoutUpiId: setupPayoutUpi.trim() || undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'This username already exists') {
        setError('This username already exists');
      } else if (msg.toLowerCase().includes('permission')) {
        setError('Profile save nahi ho saka. Kripya dubara try karein ya sign out karke Continue with Google se login karein.');
      } else {
        setError(msg || 'Could not save profile.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!authReady) {
    return null;
  }

  if (firebaseUser && profileLoadError) {
    return (
      <div className="safe-top safe-bottom min-h-[100svh] w-full bg-[#F8F7F4] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-4 text-center">
          <BrandLogo size="sm" />
          <h2 className="text-lg font-semibold">Supabase Setup Required</h2>
          <p className="text-xs text-red-500 leading-relaxed">{profileLoadError}</p>
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={retryProfileLoad}
              className="px-4 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold hover:opacity-90"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="px-4 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs font-medium hover:border-[#C9A24B]"
            >
              {t('logout')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (firebaseUser && !needsProfileSetup) {
    return null;
  }

  // ── Profile Setup Onboarding ──
  if (needsProfileSetup && firebaseUser) {
    return (
      <div className="safe-top safe-bottom min-h-[100svh] h-auto w-full overflow-y-auto overflow-x-clip bg-[#F8F7F4] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8">
          <div className="flex items-center justify-between mb-6">
            <BrandLogo size="sm" />
            <button
              onClick={() => void logout()}
              className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 whitespace-nowrap"
            >
              {t('logout')}
            </button>
          </div>
          <h1 className="font-display text-4xl font-semibold mb-1">Complete Your Identity</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-6">
            Configure your public STARKAR profile. Private contact info remains isolated in your encrypted account settings.
          </p>

          <form onSubmit={handleProfileSetupSubmit} className="space-y-4">
            <div className="flex items-center gap-4 pb-2">
              <div className="w-20 h-20 rounded-full overflow-hidden border border-[#C9A24B]/50 bg-[#18181D] flex items-center justify-center shrink-0">
                {setupAvatar ? (
                  <img src={setupAvatar} alt="Avatar preview" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <GoldenStarSvg className="w-8 h-8" />
                )}
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium cursor-pointer hover:border-[#C9A24B] transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  Upload Portrait
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
                <p className="text-xs text-neutral-500 mt-1.5">JPG, PNG, or WebP. Automatically optimized.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Display Name
                </label>
                <input
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  maxLength={60}
                  required
                  className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Username
                </label>
                <input
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
                  maxLength={30}
                  minLength={3}
                  required
                  className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm font-mono focus:outline-none focus:border-[#C9A24B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Bio
              </label>
              <textarea
                value={setupBio}
                onChange={(e) => setSetupBio(e.target.value)}
                maxLength={240}
                rows={3}
                placeholder="Designer, filmmaker, collector..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B] resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  City (Optional)
                </label>
                <input
                  value={setupLocation}
                  onChange={(e) => setSetupLocation(e.target.value)}
                  maxLength={80}
                  placeholder="Mumbai · Dubai · Paris"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Website (Optional)
                </label>
                <input
                  value={setupWebsite}
                  onChange={(e) => setSetupWebsite(e.target.value)}
                  maxLength={200}
                  placeholder="https://"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl border border-dashed border-[#C9A24B]/40 bg-[#C9A24B]/[0.04] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-[#C9A24B]" />
                    Payout UPI QR & ID <span className="text-[10px] font-normal text-neutral-500">(Optional)</span>
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    Monetization ke baad payment lene ke liye apna scanner aur UPI ID add karein. Ye sirf Admin ko dikhega.
                  </p>
                </div>
                {setupPayoutQr && (
                  <img
                    src={setupPayoutQr}
                    alt="Payout QR preview"
                    className="w-12 h-12 rounded-lg object-cover border border-[#C9A24B]/40 shrink-0"
                  />
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#18181D] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#C9A24B]">
                  <QrCode className="w-3.5 h-3.5 text-[#C9A24B]" />
                  {setupPayoutQr ? 'Change QR Image' : 'Upload UPI QR'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        setSetupPayoutQr(await uploadPhotoToCloudinary(f, 'starkar/qr'));
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Unable to upload QR image.');
                      }
                    }}
                  />
                </label>
                <input
                  value={setupPayoutUpi}
                  onChange={(e) => setSetupPayoutUpi(e.target.value)}
                  maxLength={100}
                  placeholder="yourname@upi (Optional)"
                  className="h-10 px-3 rounded-lg bg-white dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-[#C9A24B]"
                />
              </div>
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-lg border border-neutral-200 dark:border-neutral-800 cursor-pointer">
              <div>
                <p className="text-sm font-medium">Private Account</p>
                <p className="text-xs text-neutral-500">Approve every follow request manually</p>
              </div>
              <input
                type="checkbox"
                checked={setupPrivate}
                onChange={(e) => setSetupPrivate(e.target.checked)}
                className="w-4 h-4 accent-[#C9A24B]"
              />
            </label>

            {error && (
              <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3.5 py-2.5">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-lg gold-gradient-bg text-[#09090B] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity"
            >
              <Check className="w-4 h-4" />
              {busy ? 'Creating Profile...' : 'Enter STARKAR'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ── Welcome / Login / Sign Up Screen ──
  return (
    <div className="safe-bottom min-h-[100svh] h-auto w-full overflow-y-auto overflow-x-clip bg-[#F8F7F4] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 flex flex-col lg:flex-row">
      {/* Left Cinematic Visual Panel */}
      <div className="relative w-full lg:w-[54%] min-h-[260px] sm:min-h-[300px] lg:min-h-[100svh] flex flex-col justify-between p-5 sm:p-8 lg:p-14 bg-[#09090B]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src={ASSETS.welcomeHero}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#09090B] via-[#09090B]/55 to-[#09090B]/30" />
        </div>

        <div className="relative z-10 flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5">
            <img
              src={ASSETS.goldEmblem}
              alt="STARKAR"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg border border-[#C9A24B]/40 object-cover"
            />
            <span className="font-display text-2xl tracking-[0.2em] text-white font-semibold">STARKAR</span>
          </div>
        </div>

        <div className="relative z-10 max-w-xl mt-8 sm:mt-12 lg:mt-0">
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold text-white leading-[1.06] mb-4 sm:mb-5">
            Your Identity. <span className="gold-gradient-text italic">Your Stardom.</span>
          </h1>
          <p className="text-neutral-300 text-sm sm:text-base leading-relaxed max-w-md mb-6 sm:mb-8">
            An editorial social network built for creators, patrons, and authentic voices — featuring Golden Star verification, encrypted Lock Chat, and calm luxury design.
          </p>
          <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-2 text-xs text-neutral-300/90">
            <span>Golden Star Verification</span>
            <span aria-hidden="true">·</span>
            <span>AES-GCM Lock Chat</span>
            <span aria-hidden="true">·</span>
            <span>Creator Studio</span>
            <span aria-hidden="true">·</span>
            <span>English & Hindi</span>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 w-full h-auto flex flex-col justify-between p-5 sm:p-10 lg:p-14 bg-white dark:bg-[#0D0D10]">
        <div className="flex items-center justify-end gap-3">
          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
            className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:border-[#C9A24B] transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-8">
          <div className="mb-8">
            <h2 className="font-display text-4xl font-semibold mb-2">
              {mode === 'welcome' && 'Enter the Circle'}
              {mode === 'login' && 'Welcome Back'}
              {mode === 'signup' && 'Create Your Account'}
              {mode === 'forgot' && 'Recover Access'}
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {mode === 'welcome' && 'Join STARKAR with Google or Email.'}
              {mode === 'login' && 'Enter your email and password to continue.'}
              {mode === 'signup' && 'Create your account with Email and customize your profile next.'}
              {mode === 'forgot' && 'Enter your registered email to receive a password reset link.'}
            </p>
          </div>

          {error && (
            <div className="mb-5 text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/25 rounded-lg p-3.5 leading-relaxed space-y-2.5">
              <p className="font-medium">{error}</p>
              {actionPrompt === 'go_to_login' && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setActionPrompt('none');
                    setMode('login');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C9A24B] text-[#09090B] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Login pe jayein
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {actionPrompt === 'go_to_signup' && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setActionPrompt('none');
                    setMode('signup');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C9A24B] text-[#09090B] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  Sign Up pe jayein
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {actionPrompt === 'go_to_google' && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setActionPrompt('none');
                    void handleGoogle();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C9A24B] text-[#09090B] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <GoldenStarSvg className="w-3.5 h-3.5" />
                  Google se Login karein
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              {googleFallback === 'redirect' && actionPrompt === 'none' && (
                <button
                  type="button"
                  onClick={handleGoogleRedirect}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C9A24B] text-[#09090B] text-[11px] font-semibold hover:opacity-90"
                >
                  Try Redirect Sign-In
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
              {googleFallback === 'popup' && actionPrompt === 'none' && (
                <button
                  type="button"
                  onClick={handleGooglePopup}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C9A24B] text-[#09090B] text-[11px] font-semibold hover:opacity-90"
                >
                  Try Popup Sign-In
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
          {notice && (
            <div className="mb-5 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded-lg p-3.5 leading-relaxed">
              {notice}
            </div>
          )}

          {/* Primary Google Sign-In */}
          <button
            onClick={handleGoogle}
            disabled={busy}
            className="w-full h-12 rounded-xl gold-gradient-bg text-[#09090B] font-semibold text-sm flex items-center justify-center gap-2.5 hover:opacity-95 disabled:opacity-60 transition-opacity"
          >
            <GoldenStarSvg className="w-4 h-4" />
            {busy ? 'Connecting...' : t('signInGoogle')}
            <ArrowRight className="w-4 h-4" />
          </button>

          {googleOAuthUrl && (
            <div className="mt-3 rounded-xl border border-[#C9A24B]/40 bg-[#C9A24B]/10 p-3.5 space-y-2.5">
              <p className="text-xs text-neutral-700 dark:text-neutral-200 leading-relaxed">
                Google Login preview frame ke andar open nahi hota. Niche button se naye tab me open karein, ya Email/Password se turant login karein.
              </p>
              <div className="flex items-center gap-2">
                <a
                  href={googleOAuthUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => clearGoogleOAuthUrl()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold hover:opacity-95 transition-opacity"
                >
                  Open Google Sign-In
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => clearGoogleOAuthUrl()}
                  className="px-2.5 py-2 rounded-lg text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            <span className="text-xs text-neutral-500">or</span>
            <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
          </div>

          {mode === 'welcome' && (
            <div className="space-y-2.5">
              <button
                onClick={() => { setError(''); setNotice(''); setActionPrompt('none'); setMode('login'); }}
                className="w-full h-11 rounded-xl border border-[#C9A24B]/50 text-sm font-medium flex items-center justify-center gap-2 hover:bg-[#C9A24B]/10 transition-colors"
              >
                <Mail className="w-4 h-4 text-[#C9A24B]" />
                {t('signInEmail')}
              </button>
              <button
                onClick={() => { setError(''); setActionPrompt('none'); setMode('signup'); }}
                className="w-full h-11 rounded-xl border border-neutral-200 dark:border-neutral-800 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
              >
                {t('createAccount')} (Email)
              </button>
              <div className="flex items-center justify-end pt-1">
                <button
                  onClick={() => { setError(''); setActionPrompt('none'); setMode('forgot'); }}
                  className="text-xs font-medium text-[#C9A24B] hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1.5">Full Name</label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Aria Kapoor"
                    className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-neutral-500 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                />
              </div>
              {mode !== 'forgot' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1.5">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-200"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-semibold text-sm hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                {mode === 'login' && 'Sign In'}
                {mode === 'signup' && 'Create Account'}
                {mode === 'forgot' && 'Send Reset Link'}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                {mode === 'login' ? (
                  <>
                    <button type="button" onClick={() => { setError(''); setActionPrompt('none'); setMode('forgot'); }} className="text-neutral-500 hover:text-[#C9A24B]">
                      Forgot password?
                    </button>
                    <button type="button" onClick={() => { setError(''); setActionPrompt('none'); setMode('signup'); }} className="text-[#C9A24B] font-medium">
                      Create account
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => { setError(''); setActionPrompt('none'); setMode('login'); }} className="text-[#C9A24B] font-medium">
                    Back to Sign In
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 pt-4 border-t border-neutral-200 dark:border-neutral-800">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#C9A24B]" />
            Secure account protection
          </span>
          <span>© 2026 STARKAR</span>
        </div>
      </div>
    </div>
  );
}
