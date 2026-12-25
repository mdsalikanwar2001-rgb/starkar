import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Eye,
  EyeOff,
  Mail,
  Moon,
  Phone,
  QrCode,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { compressImageFile, sanitizeUsername } from '../lib/media';
import { useAuth } from '../contexts/AuthContext';
import { BrandLogo, GoldenStarSvg } from './BrandMark';

type AuthMode = 'welcome' | 'login' | 'signup' | 'forgot' | 'phone';

export function AuthFlow() {
  const {
    authReady,
    firebaseUser,
    needsProfileSetup,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signInWithEmail,
    signUpWithEmail,
    sendPhoneOtp,
    confirmPhoneOtp,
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
  const [phoneInput, setPhoneInput] = useState('+91');
  const [phoneIntent, setPhoneIntent] = useState<'login' | 'signup'>('login');
  const [phoneMethod, setPhoneMethod] = useState<'password' | 'otp'>('password');
  const [phoneFullName, setPhoneFullName] = useState('');
  const [phonePassword, setPhonePassword] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showRedirectOption, setShowRedirectOption] = useState(false);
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

  const formatAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/cancelled-popup-request')) {
      return '';
    }
    if (msg.includes('auth/popup-blocked') || msg.includes('auth/popup-closed-by-user')) {
      setShowRedirectOption(true);
      return 'error';
    }
    setShowRedirectOption(false);
    return 'error';
  };

  const handleGoogle = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleRedirect = async () => {
    setError('');
    setNotice('Redirecting to Google Sign-In...');
    setBusy(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      setNotice('');
      setError(formatAuthError(err));
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const rawIdentifier = email.trim();
      const digitsOnly = rawIdentifier.replace(/[^\d]/g, '');
      const isMobileNumber = !rawIdentifier.includes('@') && digitsOnly.length >= 8;
      const authIdentifier = isMobileNumber ? `${digitsOnly}@phone.starkar.app` : rawIdentifier;

      if (mode === 'login') {
        await signInWithEmail(authIdentifier, password);
      } else if (mode === 'signup') {
        if (isMobileNumber) {
          try {
            window.sessionStorage.setItem('starkar_pending_name', displayName.trim());
          } catch {
            // ignore storage errors
          }
        }
        await signUpWithEmail(authIdentifier, password, displayName);
      } else if (mode === 'forgot') {
        await sendResetEmail(authIdentifier);
        setNotice('Password reset link aapke email par bhej diya gaya hai.');
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const digitsOnly = phoneInput.replace(/[^\d]/g, '');
      if (phoneMethod === 'password') {
        if (digitsOnly.length < 8) {
          setError('error');
          return;
        }
        const authEmail = `${digitsOnly}@phone.starkar.app`;
        if (phoneIntent === 'signup') {
          if (phoneFullName.trim()) {
            try {
              window.sessionStorage.setItem('starkar_pending_name', phoneFullName.trim());
            } catch {
              // Ignore storage errors
            }
          }
          await signUpWithEmail(authEmail, phonePassword, phoneFullName);
        } else {
          await signInWithEmail(authEmail, phonePassword);
        }
        return;
      }

      if (!otpSent) {
        if (phoneIntent === 'signup' && phoneFullName.trim()) {
          try {
            window.sessionStorage.setItem('starkar_pending_name', phoneFullName.trim());
          } catch {
            // Ignore storage errors
          }
        }
        await sendPhoneOtp(phoneInput, 'starkar-recaptcha');
        setOtpSent(true);
        setNotice('OTP aapke mobile number par bhej diya gaya hai.');
      } else {
        await confirmPhoneOtp(otpInput);
      }
    } catch (err) {
      console.warn('Phone auth error:', err);
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 480, 0.78);
      setSetupAvatar(compressed);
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
                        setSetupPayoutQr(await compressImageFile(f, 520, 0.78));
                      } catch {
                        setError('Unable to process QR image.');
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
              {mode === 'phone' && (phoneIntent === 'signup' ? 'Create Account with Mobile' : 'Sign In with Mobile')}
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              {mode === 'welcome' && 'Join STARKAR with Google, Mobile No., or Email.'}
              {mode === 'login' && 'Enter your email and password to continue.'}
              {mode === 'signup' && 'Create your account with Gmail/Email and customize your profile next.'}
              {mode === 'forgot' && 'Enter your registered email to receive a password reset link.'}
              {mode === 'phone' && (phoneIntent === 'signup'
                ? 'Enter your name and mobile number with country code to receive an OTP.'
                : 'Enter your mobile number with country code to receive an OTP.')}
            </p>
          </div>

          {error && (
            <div className="mb-5 text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/25 rounded-lg p-3.5 leading-relaxed space-y-2.5">
              <p>{error}</p>
              {showRedirectOption && (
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

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            <span className="text-xs text-neutral-500">or</span>
            <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
          </div>

          {mode === 'welcome' && (
            <div className="space-y-2.5">
              <button
                onClick={() => {
                  setError('');
                  setNotice('');
                  setOtpSent(false);
                  setPhoneIntent('login');
                  setMode('phone');
                }}
                className="w-full h-11 rounded-xl border border-[#C9A24B]/50 text-sm font-medium flex items-center justify-center gap-2 hover:bg-[#C9A24B]/10 transition-colors"
              >
                <Phone className="w-4 h-4 text-[#C9A24B]" />
                Sign in with Mobile No.
              </button>
              <button
                onClick={() => {
                  setError('');
                  setNotice('');
                  setOtpSent(false);
                  setPhoneIntent('signup');
                  setMode('phone');
                }}
                className="w-full h-11 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-medium flex items-center justify-center gap-2 hover:border-[#C9A24B] transition-colors"
              >
                <Phone className="w-4 h-4 text-[#C9A24B]" />
                Create Account with Mobile No.
              </button>
              <button
                onClick={() => { setError(''); setMode('login'); }}
                className="w-full h-11 rounded-xl border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center justify-center gap-2 hover:border-[#C9A24B] transition-colors"
              >
                <Mail className="w-4 h-4 text-[#C9A24B]" />
                {t('signInEmail')}
              </button>
              <button
                onClick={() => { setError(''); setMode('signup'); }}
                className="w-full h-11 rounded-xl border border-neutral-200 dark:border-neutral-800 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
              >
                {t('createAccount')} (Email)
              </button>
              <div className="flex items-center justify-end pt-1">
                <button
                  onClick={() => { setError(''); setMode('forgot'); }}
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
                  {mode === 'forgot' ? 'Email Address' : 'Email Address / Mobile Number'}
                </label>
                <input
                  type={mode === 'forgot' ? 'email' : 'text'}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={mode === 'forgot' ? 'you@domain.com' : 'you@domain.com / mobile Number'}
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
                    <button type="button" onClick={() => setMode('forgot')} className="text-neutral-500 hover:text-[#C9A24B]">
                      Forgot password?
                    </button>
                    <button type="button" onClick={() => setMode('signup')} className="text-[#C9A24B] font-medium">
                      Create account
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setMode('login')} className="text-[#C9A24B] font-medium">
                    Back to Sign In
                  </button>
                )}
              </div>
            </form>
          )}

          {mode === 'phone' && (
            <form onSubmit={handlePhoneSubmit} className="space-y-4">
              {!otpSent && (
                <div className="grid grid-cols-2 p-1 rounded-xl bg-neutral-100 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => { setPhoneMethod('password'); setError(''); setNotice(''); }}
                    className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                      phoneMethod === 'password'
                        ? 'bg-white dark:bg-[#0D0D10] text-neutral-900 dark:text-[#E7C97A] shadow-sm'
                        : 'text-neutral-500'
                    }`}
                  >
                    Password
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPhoneMethod('otp'); setError(''); setNotice(''); }}
                    className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                      phoneMethod === 'otp'
                        ? 'bg-white dark:bg-[#0D0D10] text-neutral-900 dark:text-[#E7C97A] shadow-sm'
                        : 'text-neutral-500'
                    }`}
                  >
                    SMS OTP
                  </button>
                </div>
              )}

              {phoneIntent === 'signup' && !otpSent && (
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1.5">Full Name (Optional)</label>
                  <input
                    type="text"
                    value={phoneFullName}
                    onChange={(e) => setPhoneFullName(e.target.value)}
                    placeholder="Your Name"
                    maxLength={60}
                    className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-neutral-500 mb-1.5">Mobile Number</label>
                <input
                  type="tel"
                  required
                  disabled={otpSent}
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+919876543210"
                  className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B] disabled:opacity-60"
                />
              </div>

              {phoneMethod === 'password' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1.5">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={phonePassword}
                      onChange={(e) => setPhonePassword(e.target.value)}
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

              {phoneMethod === 'otp' && otpSent && (
                <div>
                  <label className="block text-xs font-medium text-neutral-500 mb-1.5">Enter OTP Code</label>
                  <input
                    type="text"
                    required
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit OTP"
                    className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 text-sm tracking-[0.25em] font-mono focus:outline-none focus:border-[#C9A24B]"
                  />
                </div>
              )}

              {phoneMethod === 'otp' && <div id="starkar-recaptcha" />}

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 font-semibold text-sm hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                {busy
                  ? 'Please wait...'
                  : phoneMethod === 'password'
                  ? phoneIntent === 'signup'
                    ? 'Create Account'
                    : 'Sign In'
                  : otpSent
                  ? 'Verify OTP & Continue'
                  : 'Send OTP'}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                {otpSent ? (
                  <button
                    type="button"
                    onClick={() => { setOtpSent(false); setOtpInput(''); setError(''); setNotice(''); }}
                    className="text-neutral-500 hover:text-[#C9A24B]"
                  >
                    Change number
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setError(''); setMode('signup'); }}
                    className="text-neutral-500 hover:text-[#C9A24B]"
                  >
                    Use Email instead
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { setError(''); setNotice(''); setOtpSent(false); setMode('welcome'); }}
                  className="text-[#C9A24B] font-medium"
                >
                  Back to options
                </button>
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
