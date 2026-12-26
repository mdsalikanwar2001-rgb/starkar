import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2, Volume2, VolumeX } from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  getSharedAudioElement,
  isDemoAudioTrack,
  isValidRemoteAudioUrl,
  preloadAudioUrl,
  resolveCatalogTrack,
  resolvePlayableAudioUrl,
  setSharedAudioSrc,
  type AudioTrackItem,
} from '../lib/audioCatalog';
import { isVideoMedia } from '../lib/media';
import type { CustomAudioTrack } from '../lib/types';

// Module-level cache of Firestore audio_tracks so Reels/Stories anywhere resolve URLs reliably
let cachedFirestoreTracks: AudioTrackItem[] | null = null;
let cachedAtMs = 0;
let tracksPromise: Promise<AudioTrackItem[]> | null = null;

// Ownership tracking for the single shared Audio element across Reels & Stories
let activeOwnerToken: symbol | null = null;

export function invalidateAudioTracksCache(): void {
  cachedFirestoreTracks = null;
  cachedAtMs = 0;
  tracksPromise = null;
}

export function loadActiveAudioTracks(forceRefresh = false): Promise<AudioTrackItem[]> {
  const cacheFresh = cachedFirestoreTracks && Date.now() - cachedAtMs < 30_000;
  if (cacheFresh && !forceRefresh) return Promise.resolve(cachedFirestoreTracks!);
  if (!tracksPromise || forceRefresh) {
    tracksPromise = getDocs(query(collection(db, 'audio_tracks'), limit(150)))
      .then((snap) => {
        const list: AudioTrackItem[] = snap.docs
          .map((d) => {
            const data = d.data() as Omit<CustomAudioTrack, 'id'>;
            return {
              id: d.id,
              title: data.title,
              artist: data.artist,
              duration: data.duration || '1:30',
              category: data.category || 'for_you',
              trending: Boolean(data.trending),
              coverGradient: data.coverGradient || 'from-[#18181D] via-[#5A4519] to-[#C9A24B]',
              bpm: data.bpm || 110,
              noteFreq: data.noteFreq || 220,
              audioUrl: data.audioUrl || undefined,
            };
          })
          .filter((t) => !isDemoAudioTrack(t) && isValidRemoteAudioUrl(t.audioUrl));
        cachedFirestoreTracks = list;
        cachedAtMs = Date.now();
        return list;
      })
      .catch(() => cachedFirestoreTracks || []);
  }
  return tracksPromise;
}

export interface ReelMediaPlayerProps {
  mediaUrl: string;
  coverUrl?: string;
  mediaType?: 'image' | 'video';
  audioUrl?: string;
  audioTrack?: string;
  audioTrackId?: string;
  isActive: boolean;
  isPaused: boolean;
  playbackRate?: number;
  durationSeconds?: number;
  shouldPreloadMedia?: boolean;
  isMuted: boolean;
  onChangeMuted: (muted: boolean) => void;
  onTapSurface?: () => void;
  onDoubleTapSurface?: () => void;
  onProgress?: (pct: number) => void;
  showSoundButton?: boolean;
  soundButtonClassName?: string;
  className?: string;
}

export function ReelMediaPlayer({
  mediaUrl,
  coverUrl,
  mediaType,
  audioUrl,
  audioTrack,
  audioTrackId,
  isActive,
  isPaused,
  playbackRate = 1,
  durationSeconds,
  shouldPreloadMedia = true,
  isMuted,
  onChangeMuted,
  onTapSurface,
  onDoubleTapSurface,
  onProgress,
  showSoundButton = true,
  soundButtonClassName,
  className = '',
}: ReelMediaPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ownerTokenRef = useRef<symbol>(Symbol('reel-media-player'));
  const [extraTracks, setExtraTracks] = useState<AudioTrackItem[]>(cachedFirestoreTracks || []);
  const [tracksLoaded, setTracksLoaded] = useState<boolean>(Boolean(cachedFirestoreTracks));
  const [audioFailed, setAudioFailed] = useState(false);
  const [audioErrorMsg, setAudioErrorMsg] = useState('');
  const [needsTapToUnmute, setNeedsTapToUnmute] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const isVideo = useMemo(() => isVideoMedia(mediaUrl, mediaType), [mediaUrl, mediaType]);

  // Reset fallback flag & error when track props change
  useEffect(() => {
    setAudioFailed(false);
    setAudioErrorMsg('');
  }, [audioUrl, audioTrack, audioTrackId]);

  // Load Firestore audio catalog if needed to resolve tracks without saved audioUrl
  useEffect(() => {
    if (audioUrl || (!audioTrack && !audioTrackId)) return;
    let cancelled = false;
    const immediate = resolveCatalogTrack(audioTrackId, audioTrack, cachedFirestoreTracks || []);
    const shouldForceRefresh = Boolean(cachedFirestoreTracks && !immediate);
    void loadActiveAudioTracks(shouldForceRefresh).then((list) => {
      if (!cancelled) {
        setExtraTracks(list);
        setTracksLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [audioUrl, audioTrack, audioTrackId]);

  // Resolve ONLY a real uploaded HTTPS audioUrl — never fall back to any default/synth audio
  const resolvedAudioUrl = useMemo(() => {
    if (audioFailed) return '';
    const direct = (audioUrl || '').trim();
    if (direct) {
      return isValidRemoteAudioUrl(direct) ? resolvePlayableAudioUrl(direct) : '';
    }
    if (audioTrack || audioTrackId) {
      if (!tracksLoaded) return '';
      const matched = resolveCatalogTrack(audioTrackId, audioTrack, extraTracks);
      if (matched && isValidRemoteAudioUrl(matched.audioUrl)) {
        return resolvePlayableAudioUrl(matched.audioUrl);
      }
    }
    return '';
  }, [audioUrl, audioTrack, audioTrackId, extraTracks, tracksLoaded, audioFailed]);

  // Flag missing audio explicitly when a song is attached without a valid uploaded MP3 URL
  const missingAudioFile = useMemo(() => {
    const hasSongRef = Boolean((audioUrl && audioUrl.trim()) || audioTrack || audioTrackId);
    if (!hasSongRef) return false;
    if (audioFailed) return true;
    if (audioUrl && audioUrl.trim() && !isValidRemoteAudioUrl(audioUrl)) return true;
    if (!audioUrl && tracksLoaded && !resolvedAudioUrl) return true;
    return false;
  }, [audioUrl, audioTrack, audioTrackId, audioFailed, tracksLoaded, resolvedAudioUrl]);

  // Preload audio cleanly when this item is nearby in the feed even before it becomes active
  useEffect(() => {
    if (!isActive && shouldPreloadMedia && resolvedAudioUrl) {
      preloadAudioUrl(resolvedAudioUrl);
    }
  }, [isActive, shouldPreloadMedia, resolvedAudioUrl]);

  // Keep refs updated for gesture listener
  const activeRef = useRef(isActive);
  activeRef.current = isActive;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const resolvedAudioRef = useRef(resolvedAudioUrl);
  resolvedAudioRef.current = resolvedAudioUrl;

  // One-time global user tap unlock handler for mobile browsers that block unmuted autoplay
  useEffect(() => {
    if (!needsTapToUnmute || !isActive) return;
    const handleFirstTap = () => {
      setNeedsTapToUnmute(false);
      onChangeMuted(false);
      const vid = videoRef.current;
      const aud = getSharedAudioElement();
      if (vid && activeRef.current && !pausedRef.current) {
        vid.muted = false;
        vid.volume = 1.0;
        void vid.play().catch(() => {});
      }
      if (
        aud &&
        resolvedAudioRef.current &&
        activeRef.current &&
        !pausedRef.current &&
        activeOwnerToken === ownerTokenRef.current
      ) {
        aud.muted = false;
        aud.volume = 1.0;
        void aud.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', handleFirstTap, { once: true });
    window.addEventListener('touchstart', handleFirstTap, { once: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstTap);
      window.removeEventListener('touchstart', handleFirstTap);
    };
  }, [needsTapToUnmute, isActive, onChangeMuted]);

  // Attach buffering & error listeners on the single shared Audio element while this player is active
  useEffect(() => {
    if (!isActive || !resolvedAudioUrl) {
      setIsBuffering(false);
      return;
    }
    const aud = getSharedAudioElement();
    if (!aud) return;
    const myToken = ownerTokenRef.current;

    const handleWaiting = () => {
      if (activeOwnerToken === myToken && !aud.paused) {
        setIsBuffering(true);
      }
    };
    const handleReady = () => {
      if (activeOwnerToken === myToken) {
        setIsBuffering(false);
      }
    };
    const handleError = () => {
      if (activeOwnerToken !== myToken) return;
      setIsBuffering(false);
      setAudioFailed(true);
      setAudioErrorMsg('No Audio File');
    };

    aud.addEventListener('waiting', handleWaiting);
    aud.addEventListener('stalled', handleWaiting);
    aud.addEventListener('canplay', handleReady);
    aud.addEventListener('canplaythrough', handleReady);
    aud.addEventListener('playing', handleReady);
    aud.addEventListener('error', handleError);

    return () => {
      aud.removeEventListener('waiting', handleWaiting);
      aud.removeEventListener('stalled', handleWaiting);
      aud.removeEventListener('canplay', handleReady);
      aud.removeEventListener('canplaythrough', handleReady);
      aud.removeEventListener('playing', handleReady);
      aud.removeEventListener('error', handleError);
    };
  }, [isActive, resolvedAudioUrl, audioFailed, audioTrack, audioTrackId]);

  // Single unified playback sync loop using ONE shared Audio element (never resets time during buffering or pauses)
  useEffect(() => {
    const vid = videoRef.current;
    const aud = getSharedAudioElement();
    const myToken = ownerTokenRef.current;

    if (!isActive) {
      if (vid) {
        vid.pause();
        vid.currentTime = 0;
      }
      if (aud && activeOwnerToken === myToken) {
        aud.pause();
      }
      return;
    }

    activeOwnerToken = myToken;
    const effectiveMuted = isMuted;

    if (vid) {
      vid.playbackRate = playbackRate;
      vid.volume = 1.0;
      vid.muted = effectiveMuted;
    }

    if (aud && resolvedAudioUrl) {
      const changed = setSharedAudioSrc(aud, resolvedAudioUrl, true);
      if (changed) {
        aud.currentTime = 0;
      }
      aud.playbackRate = playbackRate;
      aud.volume = 1.0;
      aud.muted = effectiveMuted;
    } else if (aud) {
      aud.pause();
    }

    if (isPaused) {
      vid?.pause();
      if (aud && activeOwnerToken === myToken) {
        aud.pause();
      }
      setIsBuffering(false);
      return;
    }

    const startSync = async () => {
      let blocked = false;
      if (vid) {
        try {
          vid.muted = effectiveMuted;
          vid.volume = 1.0;
          await vid.play();
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            blocked = true;
            vid.muted = true;
            void vid.play().catch(() => {});
          }
        }
      }

      if (aud && resolvedAudioUrl && activeOwnerToken === myToken) {
        try {
          aud.muted = effectiveMuted;
          aud.volume = 1.0;
          if (aud.paused) {
            await aud.play();
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            blocked = true;
          } else if (err instanceof DOMException && err.name === 'AbortError') {
            // Normal interruption when scrolling/switching reels quickly
          } else {
            setAudioFailed(true);
            setAudioErrorMsg('No Audio File');
          }
        }
      }

      if (blocked && !effectiveMuted) {
        setNeedsTapToUnmute(true);
      }
    };

    void startSync();

    return () => {
      // Microtask handoff: if another Reel becomes active synchronously on scroll, let it keep the shared Audio element
      queueMicrotask(() => {
        if (activeOwnerToken === myToken) {
          activeOwnerToken = null;
          getSharedAudioElement()?.pause();
        }
      });
    };
  }, [
    isActive,
    isPaused,
    isMuted,
    playbackRate,
    resolvedAudioUrl,
    audioFailed,
    audioTrack,
    audioTrackId,
  ]);

  // Progress & duration clamping sync (reads onProgressRef so interval never tears down mid-song)
  useEffect(() => {
    if (!isActive || isPaused) return;
    const capSec = durationSeconds && durationSeconds > 0 ? durationSeconds : 30;
    const timer = window.setInterval(() => {
      const cb = onProgressRef.current;
      if (!cb) return;
      const vid = videoRef.current;
      const aud = activeOwnerToken === ownerTokenRef.current ? getSharedAudioElement() : null;
      const mediaEl = isVideo ? vid : resolvedAudioRef.current ? aud : null;
      if (mediaEl && Number.isFinite(mediaEl.currentTime)) {
        const effectiveDur =
          durationSeconds && durationSeconds > 0
            ? durationSeconds
            : mediaEl.duration && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0
              ? mediaEl.duration
              : capSec;
        if (mediaEl.currentTime >= effectiveDur) {
          if (vid) vid.currentTime = 0;
          if (aud) aud.currentTime = 0;
          cb(0);
        } else {
          cb(Math.min(100, (mediaEl.currentTime / effectiveDur) * 100));
        }
      } else {
        cb(-1);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [isActive, isPaused, isVideo, durationSeconds]);

  const handleToggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    setNeedsTapToUnmute(false);
    onChangeMuted(nextMuted);
    const vid = videoRef.current;
    const aud = getSharedAudioElement();
    if (vid) {
      vid.muted = nextMuted;
      vid.volume = 1.0;
      if (!nextMuted && !isPaused) void vid.play().catch(() => {});
    }
    if (aud && resolvedAudioUrl && activeOwnerToken === ownerTokenRef.current) {
      aud.muted = nextMuted;
      aud.volume = 1.0;
      if (!nextMuted && !isPaused && aud.paused) void aud.play().catch(() => {});
    }
  };

  const handleSurfaceClick = () => {
    // First tap on blocked autoplay unmutes immediately
    if (needsTapToUnmute) {
      setNeedsTapToUnmute(false);
      onChangeMuted(false);
      const vid = videoRef.current;
      const aud = getSharedAudioElement();
      if (vid) {
        vid.muted = false;
        vid.volume = 1.0;
        void vid.play().catch(() => {});
      }
      if (aud && resolvedAudioUrl && activeOwnerToken === ownerTokenRef.current) {
        aud.muted = false;
        aud.volume = 1.0;
        if (aud.paused) void aud.play().catch(() => {});
      }
      return;
    }

    const now = Date.now();
    if (onDoubleTapSurface && now - lastTapRef.current < 280) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = 0;
      onDoubleTapSurface();
      return;
    }
    lastTapRef.current = now;
    if (onDoubleTapSurface) {
      singleTapTimerRef.current = window.setTimeout(() => {
        onTapSurface?.();
        singleTapTimerRef.current = null;
      }, 260);
    } else {
      onTapSurface?.();
    }
  };

  const displayMuted = isMuted || needsTapToUnmute;

  return (
    <div className={`relative w-full h-full bg-black overflow-hidden ${className}`}>
      {isVideo ? (
        <video
          ref={videoRef}
          src={mediaUrl}
          poster={coverUrl && !isVideoMedia(coverUrl) ? coverUrl : undefined}
          playsInline
          loop
          preload={isActive || shouldPreloadMedia ? 'auto' : 'none'}
          onWaiting={() => {
            if (isActive) setIsBuffering(true);
          }}
          onPlaying={() => setIsBuffering(false)}
          onCanPlay={() => setIsBuffering(false)}
          onClick={handleSurfaceClick}
          className="w-full h-full object-cover cursor-pointer select-none"
        />
      ) : (
        <img
          src={mediaUrl}
          alt="Reel media"
          referrerPolicy="no-referrer"
          onClick={handleSurfaceClick}
          className="w-full h-full object-cover cursor-pointer select-none"
        />
      )}

      {isActive && isBuffering && !isPaused && !audioErrorMsg && !missingAudioFile && (
        <div className="absolute top-14 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm border border-white/15 text-[11px] text-white/90 pointer-events-none">
          <Loader2 className="w-3 h-3 animate-spin text-[#E7C97A]" />
          Buffering…
        </div>
      )}

      {isActive && (audioErrorMsg || missingAudioFile) && (
        <div className="absolute top-14 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-600/85 backdrop-blur-sm border border-red-300/40 text-[11px] font-medium text-white pointer-events-none">
          <AlertCircle className="w-3 h-3 shrink-0" />
          {audioErrorMsg || 'No Audio File'}
        </div>
      )}

      {showSoundButton && (
        <button
          type="button"
          onClick={handleToggleSound}
          aria-label={displayMuted ? 'Unmute audio' : 'Mute audio'}
          title={displayMuted ? 'Tap to turn sound ON' : 'Sound ON (tap to mute)'}
          className={
            soundButtonClassName ||
            'w-9 h-9 rounded-full bg-black/55 backdrop-blur-sm border border-white/25 text-white flex items-center justify-center hover:bg-black/80 transition-colors'
          }
        >
          {displayMuted ? (
            <VolumeX className="w-4 h-4 text-red-400" />
          ) : (
            <Volume2 className="w-4 h-4 text-[#E7C97A]" />
          )}
        </button>
      )}
    </div>
  );
}
