import { useEffect, useState } from 'react';

interface SplashScreenProps {
  visible: boolean;
}

export function SplashScreen({ visible }: SplashScreenProps) {
  const [shouldRender, setShouldRender] = useState(visible);

  useEffect(() => {
    if (visible) {
      setShouldRender(true);
      return;
    }
    const timer = window.setTimeout(() => setShouldRender(false), 420);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black transition-opacity duration-400 select-none ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-label="Loading STARKAR"
    >
      <div className="pointer-events-none absolute h-72 w-72 rounded-full bg-amber-500/15 blur-3xl" />

      <div className="relative flex flex-col items-center">
        <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-[28px] border border-amber-500/40 bg-zinc-950 shadow-[0_0_50px_rgba(245,158,11,0.28)]">
          <img
            src="./icons/icon-192.png"
            alt="STARKAR Logo"
            className="h-full w-full object-cover"
          />
        </div>

        <h1 className="mt-6 font-serif text-4xl font-semibold tracking-[0.22em] text-white">
          STARKAR
        </h1>
        <p className="mt-2 text-xs font-medium tracking-[0.28em] text-amber-400/90 uppercase">
          Your Identity. Your Stardom.
        </p>

        <div className="mt-8 h-1 w-32 overflow-hidden rounded-full bg-zinc-900">
          <div className="h-full w-1/2 animate-[starkar-splash_1.15s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-amber-600 via-yellow-300 to-amber-500" />
        </div>
      </div>

      <style>{`
        @keyframes starkar-splash {
          0% { transform: translateX(-110%); }
          100% { transform: translateX(220%); }
        }
      `}</style>
    </div>
  );
}
