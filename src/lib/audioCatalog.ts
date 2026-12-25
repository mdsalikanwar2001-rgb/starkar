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
let activeAudio: HTMLAudioElement | null = null;
let stopTimer: number | null = null;

export function stopAudioPreview() {
  if (stopTimer) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeCtx) {
    activeCtx.close().catch(() => {});
    activeCtx = null;
  }
}

export function playTrackPreview(track: Pick<AudioTrackItem, 'noteFreq' | 'audioUrl'>) {
  stopAudioPreview();
  if (track.audioUrl) {
    try {
      const audio = new Audio(track.audioUrl);
      activeAudio = audio;
      audio.volume = 0.85;
      void audio.play().catch(() => playTonePreview(track.noteFreq || 220));
      stopTimer = window.setTimeout(() => stopAudioPreview(), 15000);
      return;
    } catch {
      // fall through to synthesized tone
    }
  }
  playTonePreview(track.noteFreq || 220);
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
