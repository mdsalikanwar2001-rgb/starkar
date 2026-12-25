import { useState } from 'react';
import { Download, Share, PlusSquare, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'card' | 'inline';
  className?: string;
}

export function PWAInstallButton({
  variant = 'inline',
  className = '',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  if (isInstalled && !justInstalled) {
    return null;
  }

  if (justInstalled) {
    return (
      <div
        className={`flex items-center gap-2 text-xs font-medium text-emerald-500 ${className}`}
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>STARKAR installed</span>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) setJustInstalled(true);
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={handleClick}
          className={`flex w-full items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-left text-sm font-medium text-amber-500 transition hover:bg-amber-500/20 active:scale-[0.99] ${className}`}
        >
          <Download className="h-4 w-4 shrink-0" />
          <span className="truncate">Install App</span>
        </button>
      ) : variant === 'card' ? (
        <button
          type="button"
          onClick={handleClick}
          className={`flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-amber-500/15 px-4 py-3 text-left transition hover:border-amber-400/60 active:scale-[0.99] ${className}`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-black">
              <Download className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">Install STARKAR App</p>
              <p className="truncate text-xs text-zinc-400">
                Full-screen experience with instant updates
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-black">
            Install
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className={`inline-flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-black transition hover:bg-amber-400 active:scale-[0.98] ${className}`}
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>Install STARKAR</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[140] flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Install STARKAR on iPhone or iPad"
        >
          <div className="w-full max-w-sm rounded-3xl border border-zinc-800 bg-zinc-950 p-5 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="./icons/icon-192.png"
                  alt="STARKAR"
                  className="h-11 w-11 rounded-2xl border border-amber-500/30 object-cover"
                />
                <div>
                  <h3 className="text-base font-bold">Install STARKAR</h3>
                  <p className="text-xs text-zinc-400">Add to your Home Screen</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-zinc-200">
              <div className="flex items-center gap-3 rounded-xl bg-zinc-900/90 p-3">
                <Share className="h-5 w-5 shrink-0 text-amber-400" />
                <span>
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                </span>
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-zinc-900/90 p-3">
                <PlusSquare className="h-5 w-5 shrink-0 text-amber-400" />
                <span>
                  Scroll down and select <strong>Add to Home Screen</strong>.
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-black transition hover:bg-amber-400"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
