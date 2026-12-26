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
 * No demo/default songs are bundled. Only real admin-uploaded tracks
 * stored in Firestore with a valid HTTPS audioUrl are listed and played.
 */
export const STARKAR_AUDIO_CATALOG: AudioTrackItem[] = [];

const DEMO_TITLE_SET = new Set([
  'obsidian pulse',
  'velvet horizon',
  'golden hour drive',
  'midnight monsoon',
  'marble echo (ambient)',
  'marble echo',
  'neon sitar fusion',
  'desert atelier',
  'champagne slowed (lo-fi)',
  'champagne slowed',
  'royal runway theme',
  'quiet dawn voiceover bed',
  'quiet dawn',
]);

const DEMO_ARTIST_SET = new Set([
  'starkar sound lab',
  'aarav studio',
  'kaya acoustic',
  'rohan keys',
  'original audio · starkar',
  'mira collective',
  'zayn instrumentals',
  'original audio · studio beats',
  'dev orchestral',
  'original audio · minimal',
]);

/**
 * Detects legacy demo/default songs or fake artists so they can be purged cleanly.
 */
export function isDemoAudioTrack(track: { title?: string; artist?: string }): boolean {
  const title = (track.title || '').trim().toLowerCase();
  const artist = (track.artist || '').trim().toLowerCase();
  return DEMO_TITLE_SET.has(title) || DEMO_ARTIST_SET.has(artist);
}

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
 * Single shared HTMLAudioElement across Reels, Stories, Composer previews, and Admin previews.
 * Guarantees only one song plays at a time and stops the previous song before starting a new one.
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
    aud.pause();
    aud.dataset.starkarSrc = url;
    aud.src = url;
    return true;
  }
  return false;
}

/**
 * Caches remote HTTPS audio URLs directly. Rejects Base64/data URLs for new playback.
 */
export function resolvePlayableAudioUrl(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!isValidRemoteAudioUrl(clean)) return '';
  const cached = resolvedPlayableUrlCache.get(clean);
  if (cached) return cached;
  resolvedPlayableUrlCache.set(clean, clean);
  return clean;
}

/**
 * Preloads valid HTTPS MP3/M4A/WAV URLs into the browser cache.
 */
export function preloadAudioUrl(rawUrl?: string): void {
  if (typeof window === 'undefined') return;
  const playable = resolvePlayableAudioUrl(rawUrl);
  if (!playable || preloadedUrlSet.has(playable)) return;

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
}

export interface PreviewCallbacks {
  onError?: (message: string) => void;
  onPlaying?: () => void;
}

/**
 * Plays ONLY a real uploaded audioUrl (or temporary local blob: preview inside Admin before upload).
 * Never falls back to any default/synthesized music.
 */
export function playTrackPreview(
  track: Pick<AudioTrackItem, 'audioUrl'>,
  callbacks?: PreviewCallbacks,
) {
  if (stopTimer) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }

  const rawUrl = (track.audioUrl || '').trim();
  const aud = getSharedAudioElement();
  if (!aud) {
    callbacks?.onError?.('No Audio File');
    return;
  }

  if (previewErrorHandler) {
    aud.removeEventListener('error', previewErrorHandler);
    previewErrorHandler = null;
  }

  // Stop any previous track before starting the new one
  aud.pause();

  if (!rawUrl) {
    callbacks?.onError?.('No Audio File');
    return;
  }

  const isLocalBlob = /^blob:/i.test(rawUrl);
  if (!isLocalBlob && !isValidRemoteAudioUrl(rawUrl)) {
    callbacks?.onError?.('No Audio File');
    return;
  }

  const playable = isLocalBlob ? rawUrl : resolvePlayableAudioUrl(rawUrl);
  if (!playable) {
    callbacks?.onError?.('No Audio File');
    return;
  }

  const handleErr = () => {
    callbacks?.onError?.('No Audio File');
  };
  previewErrorHandler = handleErr;
  aud.addEventListener('error', handleErr, { once: true });

  try {
    setSharedAudioSrc(aud, playable, false);
    aud.currentTime = 0;
    aud.muted = false;
    aud.volume = 1.0;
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
            : 'No Audio File',
        );
      });
    stopTimer = window.setTimeout(() => stopAudioPreview(), 60000);
  } catch {
    callbacks?.onError?.('No Audio File');
  }
}

function normalizeAudioLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[·•|—–-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Resolves ONLY real uploaded Firestore tracks that have a valid HTTPS audioUrl.
 * Never returns demo tracks.
 */
export function resolveCatalogTrack(
  audioTrackId?: string,
  audioTrackLabel?: string,
  extraTracks: AudioTrackItem[] = [],
): AudioTrackItem | null {
  const validTracks = extraTracks.filter(
    (t) => !isDemoAudioTrack(t) && isValidRemoteAudioUrl(t.audioUrl),
  );
  if (audioTrackId) {
    const byId = validTracks.find((t) => t.id === audioTrackId);
    if (byId) return byId;
  }
  if (audioTrackLabel) {
    const clean = audioTrackLabel.trim().toLowerCase();
    const norm = normalizeAudioLabel(audioTrackLabel);
    const byExact = validTracks.find(
      (t) =>
        `${t.title} · ${t.artist}`.toLowerCase() === clean ||
        normalizeAudioLabel(`${t.title} ${t.artist}`) === norm,
    );
    if (byExact) return byExact;
    const byTitle = validTracks.find((t) => {
      const titleLower = t.title.trim().toLowerCase();
      const titleNorm = normalizeAudioLabel(t.title);
      return (
        clean === titleLower ||
        clean.startsWith(`${titleLower} `) ||
        norm === titleNorm ||
        (titleNorm.length >= 2 && norm.startsWith(titleNorm))
      );
    });
    if (byTitle) return byTitle;
  }
  return null;
}
