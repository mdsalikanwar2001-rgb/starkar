// Compresses uploaded images via canvas so they stay safely within Firestore's document size limits.
export async function compressImageFile(file: File, maxDimension = 960, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose a valid image file (JPEG, PNG, WebP).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unable to decode image file.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 170000) {
          resolve(canvas.toDataURL('image/jpeg', 0.52));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export function isVideoMedia(url?: string, explicitType?: string): boolean {
  if (explicitType === 'video') return true;
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.startsWith('data:video/')) return true;
  const clean = lower.split('?')[0];
  return (
    clean.endsWith('.mp4') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.m4v') ||
    clean.endsWith('.mkv') ||
    clean.endsWith('.avi')
  );
}

export async function extractVideoThumbnail(file: File): Promise<string> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;
    const finish = (thumb: string) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      video.remove();
      resolve(thumb);
    };

    const timer = window.setTimeout(() => finish(''), 4000);
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(0.4, (video.duration || 1) / 3);
      } catch {
        window.clearTimeout(timer);
        finish('');
      }
    };
    video.onseeked = () => {
      window.clearTimeout(timer);
      try {
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 640;
        const maxDim = 640;
        let width = vw;
        let height = vh;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish('');
          return;
        }
        ctx.drawImage(video, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl.length > 165000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.45);
        }
        finish(dataUrl.length <= 175000 ? dataUrl : '');
      } catch {
        finish('');
      }
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      finish('');
    };
    video.src = objectUrl;
  });
}

export function formatRelativeTime(ts?: { toMillis?: () => number; seconds?: number } | null): string {
  if (!ts) return 'Just now';
  const ms = ts.toMillis ? ts.toMillis() : (ts.seconds ?? 0) * 1000;
  if (!ms) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatCompactNumber(num?: number): string {
  const n = Number(num || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]+/g) || [];
  return Array.from(new Set(matches.map((t) => t.toLowerCase()))).slice(0, 12);
}

export function sanitizeUsername(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 30);
  return cleaned.length >= 3 ? cleaned : `star_${cleaned || 'member'}`;
}
