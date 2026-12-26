import React, { useEffect, useState } from 'react';
import { AlertCircle, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { getSharedAudioElement, setSharedAudioSrc } from '../lib/audioCatalog';

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

interface AdminSongPreviewBarProps {
  title: string;
  src: string;
  isActive: boolean;
  onTogglePlay: () => void;
  onError?: (msg: string) => void;
  compact?: boolean;
  statusLabel?: string;
}

/**
 * Reusable preview bar wired to the single shared HTMLAudioElement.
 * Shows Play/Pause, Song Name, Time (0:00 / 3:20), Volume slider, and explicit error messages.
 */
export function AdminSongPreviewBar({
  title,
  src,
  isActive,
  onTogglePlay,
  onError,
  compact = false,
  statusLabel,
}: AdminSongPreviewBarProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [urlError, setUrlError] = useState('');

  useEffect(() => {
    setUrlError('');
    setCurrentTime(0);
    setDuration(0);
    if (!isActive) {
      setIsPlaying(false);
      return;
    }

    const cleanSrc = (src || '').trim();
    if (!cleanSrc) {
      setIsPlaying(false);
      return;
    }

    const aud = getSharedAudioElement();
    if (!aud) return;

    const handleTime = () => setCurrentTime(aud.currentTime || 0);
    const handleMeta = () => setDuration(Number.isFinite(aud.duration) ? aud.duration : 0);
    const handlePlay = () => {
      setIsPlaying(true);
      setUrlError('');
    };
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };
    const handleError = () => {
      setIsPlaying(false);
      setUrlError('Song URL invalid');
      onError?.('Song URL invalid');
    };

    aud.addEventListener('timeupdate', handleTime);
    aud.addEventListener('loadedmetadata', handleMeta);
    aud.addEventListener('durationchange', handleMeta);
    aud.addEventListener('playing', handlePlay);
    aud.addEventListener('pause', handlePause);
    aud.addEventListener('ended', handleEnded);
    aud.addEventListener('error', handleError);

    try {
      const changed = setSharedAudioSrc(aud, cleanSrc, false);
      if (changed) {
        aud.currentTime = 0;
      }
      aud.muted = muted;
      aud.volume = volume;
      void aud.play().catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        handleError();
      });
    } catch {
      handleError();
    }

    return () => {
      aud.removeEventListener('timeupdate', handleTime);
      aud.removeEventListener('loadedmetadata', handleMeta);
      aud.removeEventListener('durationchange', handleMeta);
      aud.removeEventListener('playing', handlePlay);
      aud.removeEventListener('pause', handlePause);
      aud.removeEventListener('ended', handleEnded);
      aud.removeEventListener('error', handleError);
      aud.pause();
    };
  }, [isActive, src]);

  useEffect(() => {
    if (!isActive) return;
    const aud = getSharedAudioElement();
    if (!aud) return;
    aud.volume = volume;
    aud.muted = muted;
  }, [isActive, volume, muted]);

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setCurrentTime(val);
    if (!isActive) return;
    const aud = getSharedAudioElement();
    if (aud && Number.isFinite(val)) {
      aud.currentTime = val;
    }
  };

  const handleVolume = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    setVolume(v);
    if (v > 0 && muted) setMuted(false);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className={`rounded-xl border ${
        urlError
          ? 'border-red-500/40 bg-red-500/5'
          : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#18181D]'
      } ${compact ? 'p-2.5' : 'p-3'} space-y-2`}
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isActive && isPlaying ? 'Pause song preview' : 'Play song preview'}
          className="w-8 h-8 rounded-full gold-gradient-bg text-[#09090B] flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity"
        >
          {isActive && isPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold truncate">{title || 'Untitled Song Preview'}</p>
            <div className="flex items-center gap-1.5 shrink-0">
              {statusLabel && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  {statusLabel}
                </span>
              )}
              <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
              </span>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={Math.min(currentTime, duration || 100)}
            onChange={handleSeek}
            aria-label="Seek preview"
            className="w-full h-1.5 mt-1 accent-[#C9A24B] cursor-pointer"
            style={{
              background: `linear-gradient(to right, #C9A24B ${progressPct}%, rgba(161,161,170,0.3) ${progressPct}%)`,
            }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-1 max-w-[160px]">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute preview' : 'Mute preview'}
            className="text-neutral-500 hover:text-[#C9A24B]"
          >
            {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            onChange={handleVolume}
            aria-label="Preview volume"
            className="w-full h-1 accent-[#C9A24B] cursor-pointer"
          />
        </div>

        {urlError && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-500">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            {urlError}
          </span>
        )}
      </div>
    </div>
  );
}
