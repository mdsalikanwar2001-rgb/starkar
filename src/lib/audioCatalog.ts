export interface AudioTrackItem {
  id: string;
  title: string;
  artist: string;
  duration: string;
  category: 'for_you' | 'trending' | 'original';
  trending?: boolean;
  coverGradient: string;
  bpm: number;
  noteFreq: number;
  audioUrl?: string;
}

/**
 * Original, royalty-free STARKAR studio soundtracks for Reels & Stories.
 * No copyrighted third-party commercial tracks are bundled.
 */
export const STARKAR_AUDIO_CATALOG: AudioTrackItem[] = [
  {
    id: 'stk-obsidian-pulse',
    title: 'Obsidian Pulse',
    artist: 'STARKAR Sound Lab',
    duration: '1:45',
    category: 'trending',
    trending: true,
    coverGradient: 'from-[#18181D] via-[#5A4519] to-[#C9A24B]',
    bpm: 118,
    noteFreq: 220,
  },
  {
    id: 'stk-velvet-horizon',
    title: 'Velvet Horizon',
    artist: 'Aarav Studio',
    duration: '2:12',
    category: 'for_you',
    trending: true,
    coverGradient: 'from-[#0F172A] via-[#312E81] to-[#6366F1]',
    bpm: 96,
    noteFreq: 261.63,
  },
  {
    id: 'stk-golden-hour',
    title: 'Golden Hour Drive',
    artist: 'Kaya Acoustic',
    duration: '1:58',
    category: 'for_you',
    trending: true,
    coverGradient: 'from-[#451A03] via-[#B45309] to-[#FCD34D]',
    bpm: 108,
    noteFreq: 293.66,
  },
  {
    id: 'stk-midnight-monsoon',
    title: 'Midnight Monsoon',
    artist: 'Rohan Keys',
    duration: '2:34',
    category: 'for_you',
    coverGradient: 'from-[#064E3B] via-[#0F766E] to-[#5EEAD4]',
    bpm: 84,
    noteFreq: 196,
  },
  {
    id: 'stk-marble-echo',
    title: 'Marble Echo (Ambient)',
    artist: 'Original audio · STARKAR',
    duration: '0:56',
    category: 'original',
    coverGradient: 'from-[#27272A] via-[#52525B] to-[#E4E4E7]',
    bpm: 72,
    noteFreq: 174.61,
  },
  {
    id: 'stk-neon-sitar',
    title: 'Neon Sitar Fusion',
    artist: 'Mira Collective',
    duration: '2:00',
    category: 'trending',
    trending: true,
    coverGradient: 'from-[#4C1D95] via-[#9D174D] to-[#F472B6]',
    bpm: 124,
    noteFreq: 329.63,
  },
  {
    id: 'stk-desert-atelier',
    title: 'Desert Atelier',
    artist: 'Zayn Instrumentals',
    duration: '1:30',
    category: 'for_you',
    coverGradient: 'from-[#7C2D12] via-[#EA580C] to-[#FDBA74]',
    bpm: 102,
    noteFreq: 246.94,
  },
  {
    id: 'stk-champagne-lofi',
    title: 'Champagne Slowed (Lo-Fi)',
    artist: 'Original audio · Studio Beats',
    duration: '2:13',
    category: 'original',
    coverGradient: 'from-[#1C1917] via-[#78716C] to-[#E7C97A]',
    bpm: 78,
    noteFreq: 185,
  },
  {
    id: 'stk-royal-runway',
    title: 'Royal Runway Theme',
    artist: 'Dev Orchestral',
    duration: '1:18',
    category: 'trending',
    trending: true,
    coverGradient: 'from-[#09090B] via-[#3F3F46] to-[#C9A24B]',
    bpm: 128,
    noteFreq: 277.18,
  },
  {
    id: 'stk-quiet-dawn',
    title: 'Quiet Dawn Voiceover Bed',
    artist: 'Original audio · Minimal',
    duration: '1:05',
    category: 'original',
    coverGradient: 'from-[#0C4A6E] via-[#0284C7] to-[#BAE6FD]',
    bpm: 68,
    noteFreq: 207.65,
  },
];

let activeCtx: AudioContext | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let preloadAudioEl: HTMLAudioElement | null = null;
let stopTimer: number | null = null;
let previewErrorHandler: (() => void) | null = null;

const resolvedPlayableUrlCache = new Map<string, string>();
const preloadedUrlSet = new Set<string>();

/**
 * Returns true only for durable remote HTTP(S) audio URLs.
 * Explicitly rejects ephemeral blob: URLs and Base64 data: URLs.
 */
export function isValidRemoteAudioUrl(rawUrl?: string): boolean {
  const clean = (rawUrl || '').trim();
  if (!clean) return false;
  if (/^(blob:|data:)/i.test(clean)) return false;
  return /^https?:\/\/.+/i.test(clean);
}

/**
 * Single shared HTMLAudioElement across Reels, Stories, Composer previews, and Admin previews
 * so scrolling and re-renders never create competing Audio elements or lose sync.
 */
export function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
    sharedAudioEl.loop = true;
    sharedAudioEl.dataset.starkarSrc = '';
  }
  return sharedAudioEl;
}

/**
 * Assigns src safely on the single shared Audio element and keeps dataset.starkarSrc in sync.
 */
export function setSharedAudioSrc(aud: HTMLAudioElement, url: string, loop: boolean): boolean {
  aud.loop = loop;
  aud.preload = 'auto';
  if (aud.dataset.starkarSrc !== url) {
    aud.dataset.starkarSrc = url;
    aud.src = url;
    return true;
  }
  return false;
}

/**
 * Converts any legacy Base64 data: URL once into a cached in-memory Blob URL
 * and caches HTTPS URLs directly without Base64 re-decoding.
 */
export function resolvePlayableAudioUrl(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  const cached = resolvedPlayableUrlCache.get(clean);
  if (cached) return cached;

  if (clean.startsWith('data:audio') || clean.startsWith('data:application/octet-stream')) {
    try {
      const commaIdx = clean.indexOf(',');
      if (commaIdx > -1) {
        const meta = clean.slice(5, commaIdx);
        const mime = meta.split(';')[0] || 'audio/mpeg';
        const b64 = clean.slice(commaIdx + 1);
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        resolvedPlayableUrlCache.set(clean, blobUrl);
        return blobUrl;
      }
    } catch {
      // Fall through if malformed
    }
  }

  resolvedPlayableUrlCache.set(clean, clean);
  return clean;
}

/**
 * Preloads MP3 / R2 URLs cleanly into the browser cache using a single
 * muted preload audio element so upcoming Reels start instantly without stutter.
 */
export function preloadAudioUrl(rawUrl?: string): void {
  if (typeof window === 'undefined') return;
  const playable = resolvePlayableAudioUrl(rawUrl);
  if (!playable || playable.startsWith('data:') || preloadedUrlSet.has(playable)) return;

  if (preloadedUrlSet.size > 60) {
    const first = preloadedUrlSet.values().next().value;
    if (first) preloadedUrlSet.delete(first);
  }
  preloadedUrlSet.add(playable);

  if (!preloadAudioEl) {
    preloadAudioEl = new Audio();
    preloadAudioEl.preload = 'auto';
    preloadAudioEl.muted = true;
  }
  try {
    preloadAudioEl.src = playable;
    preloadAudioEl.load();
  } catch {
    // Ignore unsupported preload errors
  }
}

export function stopAudioPreview() {
  if (stopTimer) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (sharedAudioEl) {
    if (previewErrorHandler) {
      sharedAudioEl.removeEventListener('error', previewErrorHandler);
      previewErrorHandler = null;
    }
    sharedAudioEl.pause();
  }
  if (activeCtx) {
    activeCtx.close().catch(() => {});
    activeCtx = null;
  }
}

export interface PreviewCallbacks {
  onError?: (message: string) => void;
  onPlaying?: () => void;
}

export function playTrackPreview(
  track: Pick<AudioTrackItem, 'noteFreq' | 'bpm' | 'audioUrl'>,
  callbacks?: PreviewCallbacks,
) {
  if (stopTimer) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (activeCtx) {
    activeCtx.close().catch(() => {});
    activeCtx = null;
  }

  const rawUrl = (track.audioUrl || '').trim();
  const aud = getSharedAudioElement();
  if (!aud) {
    callbacks?.onError?.('Audio unavailable in this browser.');
    return;
  }

  if (previewErrorHandler) {
    aud.removeEventListener('error', previewErrorHandler);
    previewErrorHandler = null;
  }

  let playable = '';
  if (rawUrl) {
    if (/^data:/i.test(rawUrl) && !rawUrl.startsWith('data:audio')) {
      aud.pause();
      callbacks?.onError?.('Song URL invalid');
      return;
    }
    if (!/^blob:/i.test(rawUrl) && !/^https?:\/\/.+/i.test(rawUrl)) {
      aud.pause();
      callbacks?.onError?.('Song URL invalid');
      return;
    }
    playable = resolvePlayableAudioUrl(rawUrl);
    if (!playable) {
      aud.pause();
      callbacks?.onError?.('Song URL invalid');
      return;
    }
  } else {
    // Built-in STARKAR royalty-free catalog synth track plays cleanly via the SAME shared Audio element
    playable = createSynthTrackBlobUrl(track.noteFreq || 220, track.bpm || 110);
  }

  const handleErr = () => {
    callbacks?.onError?.('Song URL invalid');
  };
  previewErrorHandler = handleErr;
  aud.addEventListener('error', handleErr, { once: true });

  try {
    setSharedAudioSrc(aud, playable, !rawUrl);
    aud.currentTime = 0;
    aud.muted = false;
    aud.volume = 0.9;
    void aud
      .play()
      .then(() => {
        callbacks?.onPlaying?.();
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        callbacks?.onError?.(
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Tap Play again to enable audio.'
            : 'Song URL invalid',
        );
      });
    stopTimer = window.setTimeout(() => stopAudioPreview(), 30000);
  } catch {
    callbacks?.onError?.('Song URL invalid');
  }
}

export function playTonePreview(freq: number) {
  stopAudioPreview();
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    activeCtx = ctx;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc2.frequency.setValueAtTime(freq * 1.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.8);
    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc2.start();
    stopTimer = window.setTimeout(() => stopAudioPreview(), 1850);
  } catch {
    // Browser may block autoplay without gesture
  }
}

const synthUrlCache = new Map<string, string>();

/**
 * Generates a real playable PCM WAV Blob URL for built-in studio soundtracks
 * so HTMLAudioElement can play them in sync with Reels & Stories at volume 1.0.
 */
export function createSynthTrackBlobUrl(freq = 220, bpm = 110): string {
  const safeFreq = Math.max(110, Math.min(880, Number(freq) || 220));
  const safeBpm = Math.max(60, Math.min(180, Number(bpm) || 110));
  const cacheKey = `${safeFreq.toFixed(1)}_${safeBpm}`;
  const existing = synthUrlCache.get(cacheKey);
  if (existing) return existing;

  const sampleRate = 22050;
  const durationSec = 4;
  const numSamples = sampleRate * durationSec;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const beatFreq = safeBpm / 60;
  const chordRatios = [1, 1.25, 1.5, 2];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatPhase = (t * beatFreq) % 1;
    const pulse = 0.5 + 0.5 * Math.exp(-beatPhase * 4.5);
    const noteIdx = Math.floor(t * beatFreq) % chordRatios.length;
    const base = Math.sin(2 * Math.PI * safeFreq * t) * 0.45;
    const fifth = Math.sin(2 * Math.PI * safeFreq * 1.5 * t) * 0.25;
    const arp = Math.sin(2 * Math.PI * safeFreq * chordRatios[noteIdx] * t) * 0.3 * Math.exp(-beatPhase * 5);
    const fade = Math.min(1, t * 20) * Math.min(1, (durationSec - t) * 20);
    const sample = Math.max(-0.95, Math.min(0.95, (base + fifth + arp) * pulse * 0.45 * fade));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  synthUrlCache.set(cacheKey, url);
  return url;
}

/**
 * Deterministically synthesizes a playable studio WAV soundtrack for any custom
 * or legacy song title that has no external MP3 URL, so audio never fails silently.
 */
export function createDeterministicTrackForLabel(label: string): string {
  const clean = (label || 'STARKAR').trim();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const scaleFreqs = [196, 220, 246.94, 261.63, 293.66, 329.63, 392];
  const bpms = [86, 94, 102, 110, 118, 124];
  const freq = scaleFreqs[Math.abs(hash) % scaleFreqs.length];
  const bpm = bpms[Math.abs(hash >> 4) % bpms.length];
  return createSynthTrackBlobUrl(freq, bpm);
}

function normalizeAudioLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[·•|—–-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function resolveCatalogTrack(
  audioTrackId?: string,
  audioTrackLabel?: string,
  extraTracks: AudioTrackItem[] = [],
): AudioTrackItem | null {
  const all = [...extraTracks, ...STARKAR_AUDIO_CATALOG];
  if (audioTrackId) {
    const byId = all.find((t) => t.id === audioTrackId);
    if (byId) return byId;
  }
  if (audioTrackLabel) {
    const clean = audioTrackLabel.trim().toLowerCase();
    const norm = normalizeAudioLabel(audioTrackLabel);
    const byExact = all.find(
      (t) =>
        `${t.title} · ${t.artist}`.toLowerCase() === clean ||
        normalizeAudioLabel(`${t.title} ${t.artist}`) === norm,
    );
    if (byExact) return byExact;
    const byTitle = all.find((t) => {
      const titleLower = t.title.trim().toLowerCase();
      const titleNorm = normalizeAudioLabel(t.title);
      return (
        clean === titleLower ||
        clean.startsWith(`${titleLower} `) ||
        norm === titleNorm ||
        (titleNorm.length >= 3 && norm.startsWith(titleNorm))
      );
    });
    if (byTitle) return byTitle;
  }
  return null;
}
