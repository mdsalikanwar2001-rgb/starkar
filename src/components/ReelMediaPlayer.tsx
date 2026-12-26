import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  createDeterministicTrackForLabel,
  createSynthTrackBlobUrl,
  resolveCatalogTrack,
  type AudioTrackItem,
} from '../lib/audioCatalog';
import { isVideoMedia } from '../lib/media';
import type { CustomAudioTrack } from '../lib/types';

// Module-level cache of Firestore audio_tracks so Reels/Stories anywhere resolve URLs reliably
let cachedFirestoreTracks: AudioTrackItem[] | null = null;
let cachedAtMs = 0;
let tracksPromise: Promise<AudioTrackItem[]> | null = null;

export function loadActiveAudioTracks(forceRefresh = false): Promise<AudioTrackItem[]> {
  const cacheFresh = cachedFirestoreTracks && Date.now() - cachedAtMs < 30_000;
  if (cacheFresh && !forceRefresh) return Promise.resolve(cachedFirestoreTracks!);
  if (!tracksPromise || forceRefresh) {
    tracksPromise = getDocs(query(collection(db, 'audio_tracks'), limit(150)))
      .then((snap) => {
        const list: AudioTrackItem[] = snap.docs.map((d) => {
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
        });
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [extraTracks, setExtraTracks] = useState<AudioTrackItem[]>(cachedFirestoreTracks || []);
  const [tracksLoaded, setTracksLoaded] = useState<boolean>(Boolean(cachedFirestoreTracks));
  const [audioFailed, setAudioFailed] = useState(false);
  const [needsTapToUnmute, setNeedsTapToUnmute] = useState(false);
  const lastTapRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);

  const isVideo = useMemo(() => isVideoMedia(mediaUrl, mediaType), [mediaUrl, mediaType]);

  // Reset fallback flag when track props change
  useEffect(() => {
    setAudioFailed(false);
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

  // Resolve effective song Audio URL (wait for catalog load, and fall back to deterministic synth if needed)
  const resolvedAudioUrl = useMemo(() => {
    if (!audioFailed && audioUrl && audioUrl.trim()) return audioUrl.trim();
    if (!audioTrack && !audioTrackId) return '';
    if (!tracksLoaded && !audioFailed) return '';
    const matched = resolveCatalogTrack(audioTrackId, audioTrack, extraTracks);
    if (matched) {
      if (!audioFailed && matched.audioUrl && matched.audioUrl.trim()) {
        return matched.audioUrl.trim();
      }
      return createSynthTrackBlobUrl(matched.noteFreq, matched.bpm);
    }
    // Custom/legacy track title without stored MP3 file: generate deterministic playable studio soundtrack
    return createDeterministicTrackForLabel(audioTrack || audioTrackId || 'STARKAR');
  }, [audioUrl, audioTrack, audioTrackId, extraTracks, tracksLoaded, audioFailed]);

  // Keep refs updated for gesture listener
  const mutedRef = useRef(isMuted);
  mutedRef.current = isMuted;
  const activeRef = useRef(isActive);
  activeRef.current = isActive;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;

  // One-time global user tap unlock handler for mobile browsers that block unmuted autoplay
  useEffect(() => {
    if (!needsTapToUnmute || !isActive) return;
    const handleFirstTap = () => {
      setNeedsTapToUnmute(false);
      onChangeMuted(false);
      const vid = videoRef.current;
      const aud = audioRef.current;
      if (vid && activeRef.current && !pausedRef.current) {
        vid.muted = false;
        vid.volume = 1.0;
        void vid.play().catch(() => {});
      }
      if (aud && resolvedAudioUrl && activeRef.current && !pausedRef.current) {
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
  }, [needsTapToUnmute, isActive, resolvedAudioUrl, onChangeMuted]);

  // Single unified playback sync loop for BOTH video & song audio
  useEffect(() => {
    const vid = videoRef.current;
    const aud = audioRef.current;

    if (!isActive) {
      if (vid) {
        vid.pause();
        vid.currentTime = 0;
      }
      if (aud) {
        aud.pause();
        aud.currentTime = 0;
      }
      return;
    }

    const effectiveMuted = isMuted;

    if (vid) {
      vid.playbackRate = playbackRate;
      vid.volume = 1.0;
      vid.muted = effectiveMuted;
    }
    if (aud && resolvedAudioUrl) {
      aud.playbackRate = playbackRate;
      aud.volume = 1.0;
      aud.muted = effectiveMuted;
    }

    if (isPaused) {
      vid?.pause();
      aud?.pause();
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
            // Start muted visual preview while awaiting user tap to unmute
            vid.muted = true;
            void vid.play().catch(() => {});
          }
        }
      }

      if (aud && resolvedAudioUrl) {
        try {
          aud.muted = effectiveMuted;
          aud.volume = 1.0;
          await aud.play();
        } catch (err) {
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            blocked = true;
          } else if (err instanceof DOMException && err.name === 'AbortError') {
            // Normal interruption when scrolling/switching reels quickly
          } else if (!audioFailed) {
            setAudioFailed(true);
            console.warn('External audio playback failed; falling back to studio audio.', {
              audioTrack,
              audioTrackId,
            });
          }
        }
      }

      if (blocked && !effectiveMuted) {
        setNeedsTapToUnmute(true);
      }
    };

    void startSync();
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

  // Progress & duration clamping sync
  useEffect(() => {
    if (!isActive || isPaused || !onProgress) return;
    const capSec = durationSeconds && durationSeconds > 0 ? durationSeconds : 30;
    const timer = window.setInterval(() => {
      const vid = videoRef.current;
      const aud = audioRef.current;
      const mediaEl = isVideo ? vid : aud;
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
          onProgress(0);
        } else {
          onProgress(Math.min(100, (mediaEl.currentTime / effectiveDur) * 100));
        }
      } else {
        // Image-only reel without audio URL: smooth duration progress
        onProgress(-1);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [isActive, isPaused, isVideo, durationSeconds, onProgress]);

  const handleToggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextMuted = !isMuted;
    setNeedsTapToUnmute(false);
    onChangeMuted(nextMuted);
    const vid = videoRef.current;
    const aud = audioRef.current;
    if (vid) {
      vid.muted = nextMuted;
      vid.volume = 1.0;
      if (!nextMuted && !isPaused) void vid.play().catch(() => {});
    }
    if (aud && resolvedAudioUrl) {
      aud.muted = nextMuted;
      aud.volume = 1.0;
      if (!nextMuted && !isPaused) void aud.play().catch(() => {});
    }
  };

  const handleSurfaceClick = () => {
    // First tap on blocked autoplay unmutes immediately
    if (needsTapToUnmute) {
      setNeedsTapToUnmute(false);
      onChangeMuted(false);
      const vid = videoRef.current;
      const aud = audioRef.current;
      if (vid) {
        vid.muted = false;
        vid.volume = 1.0;
        void vid.play().catch(() => {});
      }
      if (aud && resolvedAudioUrl) {
        aud.muted = false;
        aud.volume = 1.0;
        void aud.play().catch(() => {});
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
          preload="auto"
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

      {resolvedAudioUrl && (
        <audio
          ref={audioRef}
          src={resolvedAudioUrl}
          loop
          preload="auto"
          onError={() => {
            if (!audioFailed && !resolvedAudioUrl.startsWith('blob:')) {
              setAudioFailed(true);
              console.warn('Audio source unavailable; switching to synthesized studio track.', {
                audioTrack,
                audioTrackId,
              });
            }
          }}
        />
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
