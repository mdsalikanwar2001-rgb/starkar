import React, { useEffect, useState } from 'react';
import { Fingerprint, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { hashLockPin } from '../lib/crypto';
import { BrandLogo } from './BrandMark';

interface AppLockGateProps {
  children: React.ReactNode;
}

export function AppLockGate({ children }: AppLockGateProps) {
  const { profile, privateData, logout } = useAuth();
  const isLockRequired = Boolean(privateData?.appLockEnabled && privateData?.appLockPinHash);

  const [unlockedUid, setUnlockedUid] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [error, setError] = useState('');
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    const checkBio = async () => {
      try {
        if (
          typeof window !== 'undefined' &&
          'PublicKeyCredential' in window &&
          typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
        ) {
          const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
          if (mounted) setBioAvailable(ok);
        }
      } catch {
        if (mounted) setBioAvailable(false);
      }
    };
    void checkBio();
    return () => {
      mounted = false;
    };
  }, []);

  if (!profile || !isLockRequired || unlockedUid === profile.uid) {
    return <>{children}</>;
  }

  const handlePinUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (pinInput.trim().length < 4) {
      setError('Enter your App Lock PIN.');
      return;
    }
    const candidateHash = await hashLockPin(pinInput.trim(), profile.uid);
    if (candidateHash === privateData?.appLockPinHash) {
      setUnlockedUid(profile.uid);
      setPinInput('');
    } else {
      setError('Incorrect PIN. Please try again.');
    }
  };

  const handleBiometricUnlock = async () => {
    setError('');
    if (!bioAvailable) {
      setError('Biometric / fingerprint prompt is not available on this browser or device. Unlock with your PIN.');
      return;
    }
    setBioBusy(true);
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userIdBytes = new TextEncoder().encode(profile.uid.slice(0, 32));
      // Trigger platform user-verification prompt (Fingerprint / Face ID / Windows Hello)
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: 'STARKAR' },
          user: {
            id: userIdBytes,
            name: profile.username,
            displayName: profile.displayName,
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
          },
          timeout: 60000,
        },
      });
      if (cred) {
        setUnlockedUid(profile.uid);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('cancel') || msg.toLowerCase().includes('abort')) {
        setError('Biometric verification cancelled. You can unlock with your PIN.');
      } else {
        setError('Biometric prompt is blocked in this frame/browser. Please unlock with your App Lock PIN.');
      }
    } finally {
      setBioBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-[#09090B] text-[#F5F5F0] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-3xl border border-[#C9A24B]/30 bg-[#111114] p-7 space-y-6 text-center shadow-2xl">
        <div className="flex flex-col items-center gap-3">
          <BrandLogo size="sm" />
          <div className="w-16 h-16 rounded-full border border-[#C9A24B]/50 overflow-hidden bg-[#1B1B20] flex items-center justify-center">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <Lock className="w-7 h-7 text-[#C9A24B]" />
            )}
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold">STARKAR Locked</h1>
            <p className="text-xs text-neutral-400 mt-0.5">@{profile.username}</p>
          </div>
        </div>

        <form onSubmit={handlePinUnlock} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value);
              setError('');
            }}
            placeholder="Enter App Lock PIN"
            autoFocus
            className="w-full h-12 px-4 rounded-xl bg-[#0B0B0E] border border-neutral-800 text-center text-base tracking-[0.25em] focus:outline-none focus:border-[#C9A24B]"
          />
          {error && <p className="text-xs text-red-400 leading-relaxed">{error}</p>}
          <button
            type="submit"
            className="w-full h-11 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" />
            Unlock with PIN
          </button>
        </form>

        {privateData?.appLockBiometric && (
          <button
            type="button"
            onClick={handleBiometricUnlock}
            disabled={bioBusy}
            className="w-full h-11 rounded-xl border border-[#C9A24B]/40 text-[#E7C97A] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#C9A24B]/10 disabled:opacity-60"
          >
            <Fingerprint className="w-4 h-4" />
            {bioBusy ? 'Waiting for biometric...' : 'Unlock with Fingerprint / Biometric'}
          </button>
        )}

        <div className="pt-2 border-t border-neutral-800/80">
          <button
            type="button"
            onClick={() => void logout()}
            className="text-xs text-neutral-400 hover:text-red-400 inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Forgot PIN? Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
