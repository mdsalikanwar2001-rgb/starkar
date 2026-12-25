import { ASSETS } from '../lib/assets';

export function GoldenStarSvg({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-label="Golden Star"
      className={className}
    >
      <defs>
        <linearGradient id="starkarGoldStarGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F8E7B2" />
          <stop offset="48%" stopColor="#C9A24B" />
          <stop offset="100%" stopColor="#8F6A1E" />
        </linearGradient>
      </defs>
      <path
        d="M12 1.8L14.9 9.1L22.2 12L14.9 14.9L12 22.2L9.1 14.9L1.8 12L9.1 9.1L12 1.8Z"
        fill="url(#starkarGoldStarGrad)"
        stroke="#F6E2A8"
        strokeWidth="0.6"
      />
    </svg>
  );
}

export function BrandLogo({ size = 'md', showWordmark = true }: { size?: 'sm' | 'md' | 'lg'; showWordmark?: boolean }) {
  const imgSize = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';
  const textSize = size === 'sm' ? 'text-xl' : size === 'lg' ? 'text-4xl' : 'text-2xl';
  return (
    <div className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <div className={`${imgSize} rounded-xl overflow-hidden border border-[#C9A24B]/40 bg-[#09090B] shrink-0`}>
        <img
          src={ASSETS.goldEmblem}
          alt="STARKAR emblem"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
      {showWordmark && (
        <span className={`font-display ${textSize} font-semibold tracking-[0.16em] text-neutral-900 dark:text-neutral-50`}>
          STARKAR
        </span>
      )}
    </div>
  );
}

export function Avatar({
  src,
  name,
  size = 'md',
  hasStoryRing = false,
}: {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  hasStoryRing?: boolean;
}) {
  const dims =
    size === 'xs'
      ? 'w-7 h-7 text-xs'
      : size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
      ? 'w-14 h-14 text-lg'
      : size === 'xl'
      ? 'w-24 h-24 text-2xl'
      : 'w-10 h-10 text-sm';

  const initials = (name || 'S')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const inner = src ? (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      className="w-full h-full object-cover rounded-full"
    />
  ) : (
    <div className="w-full h-full rounded-full bg-gradient-to-br from-[#232018] to-[#0D0D10] text-[#E4C77D] font-semibold flex items-center justify-center">
      {initials || 'S'}
    </div>
  );

  if (hasStoryRing) {
    return (
      <div className={`${dims} p-[2px] rounded-full gold-ring shrink-0`}>
        <div className="w-full h-full rounded-full bg-[#F8F7F4] dark:bg-[#09090B] p-[2px]">
          {inner}
        </div>
      </div>
    );
  }

  return (
    <div className={`${dims} rounded-full overflow-hidden border border-neutral-200 dark:border-neutral-800 shrink-0`}>
      {inner}
    </div>
  );
}

export function GoldenStarBadge({ verifiedIdentity = false }: { verifiedIdentity?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1 shrink-0"
      title={verifiedIdentity ? 'Golden Star Member · Identity Verified' : 'Golden Star Member'}
    >
      <GoldenStarSvg className="w-4 h-4" />
    </span>
  );
}

export function FourFriendsIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label="World Request"
      className={className}
    >
      {/* Outer left friend */}
      <circle cx="4.5" cy="9" r="2.2" />
      <path d="M1.5 18.5c0-2.4 1.3-4.1 3-4.1" />
      {/* Center-left friend */}
      <circle cx="10.8" cy="7.5" r="2.7" />
      <path d="M6.2 19.5c0-2.8 2-4.8 4.6-4.8 1.2 0 2.3.4 3.2 1.2" />
      {/* Center-right friend */}
      <circle cx="17.2" cy="7.5" r="2.7" />
      <path d="M14 15.9c.9-.8 2-1.2 3.2-1.2 2.6 0 4.6 2 4.6 4.8" />
      {/* Outer right friend */}
      <circle cx="23.5" cy="9" r="2.2" />
      <path d="M26.5 18.5c0-2.4-1.3-4.1-3-4.1" />
    </svg>
  );
}
