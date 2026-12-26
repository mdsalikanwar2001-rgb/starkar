import { authFetch } from './firebase';

export const MAX_PHOTO_BYTES = 500 * 1024; // 500KB max per photo
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024; // 10MB max per Reel/video
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10MB max per Song/audio
export const MAX_VIDEO_HEIGHT = 720;
export const MAX_VIDEO_WIDTH = 1280;

export type CloudinaryFolder =
  | 'starkar/photos'
  | 'starkar/videos'
  | 'starkar/audio'
  | 'starkar/avatars'
  | 'starkar/qr'
  | 'starkar/receipts';

interface CloudinaryTicket {
  configured: boolean;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: CloudinaryFolder;
  resourceType: 'image' | 'video';
  transformation?: string | null;
  error?: string;
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to compress photo.'));
      },
      mime,
      quality,
    );
  });
}

/**
 * Compresses any photo iteratively via Canvas until it is strictly <= 500KB.
 */
export async function compressPhotoUnder500KB(file: File, maxDimension = 1280): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (JPEG, PNG, WebP).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read image file.'));
      el.src = bitmapUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    let dimLimit = maxDimension;

    const qualitySteps = [0.85, 0.72, 0.6, 0.48, 0.36];
    let bestBlob: Blob | null = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      let targetW = width;
      let targetH = height;
      if (targetW > dimLimit || targetH > dimLimit) {
        if (targetW >= targetH) {
          targetH = Math.round((targetH * dimLimit) / targetW);
          targetW = dimLimit;
        } else {
          targetW = Math.round((targetW * dimLimit) / targetH);
          targetH = dimLimit;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, targetW);
      canvas.height = Math.max(1, targetH);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image compression is unavailable in this browser.');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const q of qualitySteps) {
        const blob = await canvasToBlob(canvas, 'image/jpeg', q);
        bestBlob = blob;
        if (blob.size <= MAX_PHOTO_BYTES) {
          return blob;
        }
      }
      dimLimit = Math.round(dimLimit * 0.7);
    }

    if (bestBlob && bestBlob.size <= MAX_PHOTO_BYTES) {
      return bestBlob;
    }
    throw new Error('Photo could not be compressed under 500KB. Please pick a smaller image.');
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function readVideoMeta(file: File): Promise<{ width: number; height: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      v.remove();
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ width: 0, height: 0, duration: 0 });
    }, 4500);
    v.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      const info = {
        width: v.videoWidth || 0,
        height: v.videoHeight || 0,
        duration: Number.isFinite(v.duration) ? v.duration : 0,
      };
      cleanup();
      resolve(info);
    };
    v.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Could not read video file metadata.'));
    };
    v.src = url;
  });
}

function fitWithin720p(w: number, h: number): { width: number; height: number } {
  if (!w || !h) return { width: 720, height: 1280 };
  const isPortrait = h > w;
  const maxW = isPortrait ? MAX_VIDEO_HEIGHT : MAX_VIDEO_WIDTH;
  const maxH = isPortrait ? MAX_VIDEO_WIDTH : MAX_VIDEO_HEIGHT;
  if (w <= maxW && h <= maxH) return { width: w, height: h };
  const scale = Math.min(maxW / w, maxH / h);
  // Keep even pixel dimensions for H.264/VP8 encoders
  return {
    width: Math.max(2, Math.floor((w * scale) / 2) * 2),
    height: Math.max(2, Math.floor((h * scale) / 2) * 2),
  };
}

/**
 * Compresses video strictly to max 720p and max 10MB per Reel before uploading.
 */
export async function compressVideoMax720p10MB(
  file: File,
  onStatus?: (msg: string) => void,
): Promise<Blob> {
  if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i.test(file.name)) {
    throw new Error('Please choose a valid video file (MP4, MOV, WebM).');
  }

  onStatus?.('Checking video size & resolution…');
  let meta = { width: 0, height: 0, duration: 0 };
  try {
    meta = await readVideoMeta(file);
  } catch {
    // Allow direct upload if metadata reading fails on a <= 10MB video
    if (file.size <= MAX_VIDEO_BYTES) {
      return file;
    }
    throw new Error('Video is larger than 10MB and could not be compressed in this browser. Please select a clip under 10MB.');
  }

  const fitted = fitWithin720p(meta.width, meta.height);
  const alreadyUnderLimit =
    file.size <= MAX_VIDEO_BYTES &&
    (meta.width === 0 || (meta.width <= fitted.width && meta.height <= fitted.height));

  if (alreadyUnderLimit) {
    return file;
  }

  if (typeof MediaRecorder === 'undefined') {
    if (file.size <= MAX_VIDEO_BYTES) return file;
    throw new Error(
      'Video is larger than 10MB. Please compress or trim it to 720p / under 10MB before uploading.',
    );
  }

  onStatus?.('Compressing video to 720p (max 10MB)…');

  const sourceUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.src = sourceUrl;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('Unable to decode video for compression.'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = fitted.width;
    canvas.height = fitted.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Video compression canvas unavailable.');

    const stream = canvas.captureStream(30);
    // Preserve audio track if supported by browser captureStream
    const videoWithCapture = video as HTMLVideoElement & {
      captureStream?: () => MediaStream;
      mozCaptureStream?: () => MediaStream;
    };
    try {
      const audioStream = videoWithCapture.captureStream?.() || videoWithCapture.mozCaptureStream?.();
      audioStream?.getAudioTracks().forEach((track) => stream.addTrack(track));
    } catch {
      // Proceed silently if browser blocks audio track capture during canvas re-encode
    }

    const durationSec = Math.max(1, meta.duration || 15);
    // Target ~80% of 10MB so container overhead stays strictly under 10MB
    const targetBitsPerSec = Math.max(
      350_000,
      Math.min(1_800_000, Math.floor((MAX_VIDEO_BYTES * 0.78 * 8) / durationSec)),
    );

    const candidateMime = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ].find((m) => MediaRecorder.isTypeSupported(m));

    const recorder = new MediaRecorder(stream, {
      ...(candidateMime ? { mimeType: candidateMime } : {}),
      videoBitsPerSecond: targetBitsPerSec,
      audioBitsPerSecond: 64_000,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const stopPromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: candidateMime || 'video/webm' });
        resolve(blob);
      };
      recorder.onerror = () => reject(new Error('Video compression failed.'));
    });

    let rafId = 0;
    const drawFrame = () => {
      if (video.paused || video.ended) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      rafId = requestAnimationFrame(drawFrame);
    };

    recorder.start(250);
    await video.play();
    drawFrame();

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
    });
    cancelAnimationFrame(rafId);
    recorder.stop();
    const compressedBlob = await stopPromise;

    if (compressedBlob.size > MAX_VIDEO_BYTES) {
      throw new Error(
        `Video is ${(compressedBlob.size / (1024 * 1024)).toFixed(1)}MB even after compression (max 10MB). Please trim the Reel shorter.`,
      );
    }
    return compressedBlob;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

async function getSignedTicket(
  folder: CloudinaryFolder,
  resourceType: 'image' | 'video',
): Promise<CloudinaryTicket> {
  const res = await authFetch('/api/cloudinary/signature', {
    method: 'POST',
    body: JSON.stringify({ folder, resourceType }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<CloudinaryTicket>;
  if (!res.ok || !data.configured || !data.signature || !data.cloudName || !data.apiKey) {
    throw new Error(
      data.error ||
        'Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Settings > Secrets.',
    );
  }
  return data as CloudinaryTicket;
}

function postToCloudinaryWithProgress(
  ticket: CloudinaryTicket,
  blob: Blob,
  fileName: string,
  onProgress?: (pct: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(ticket.cloudName)}/${ticket.resourceType}/upload`;
    const form = new FormData();
    form.append('file', blob, fileName);
    form.append('api_key', ticket.apiKey);
    form.append('timestamp', String(ticket.timestamp));
    form.append('signature', ticket.signature);
    form.append('folder', ticket.folder);
    if (ticket.transformation) {
      form.append('transformation', ticket.transformation);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / Math.max(1, ev.total)) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let reason = '';
        try {
          const parsedErr = JSON.parse(xhr.responseText) as { error?: { message?: string } };
          reason = (parsedErr.error?.message || '').trim();
        } catch {
          // ignore non-JSON body
        }
        reject(new Error(reason ? `Upload Failed: ${reason}` : `Upload Failed (HTTP ${xhr.status}).`));
        return;
      }
      try {
        const parsed = JSON.parse(xhr.responseText) as { secure_url?: string };
        const url = (parsed.secure_url || '').trim();
        if (!url.startsWith('https://res.cloudinary.com/')) {
          reject(new Error('Upload Failed: Invalid Cloudinary URL returned.'));
          return;
        }
        onProgress?.(100);
        resolve(url);
      } catch {
        reject(new Error('Upload Failed: Could not parse Cloudinary response.'));
      }
    };
    xhr.onerror = () => reject(new Error('Upload Failed: Network error while uploading to Cloudinary.'));
    xhr.send(form);
  });
}

export async function uploadPhotoToCloudinary(
  file: File,
  folder: CloudinaryFolder = 'starkar/photos',
  onProgress?: (pct: number) => void,
): Promise<string> {
  const compressed = await compressPhotoUnder500KB(file);
  const ticket = await getSignedTicket(folder, 'image');
  const safeName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return postToCloudinaryWithProgress(ticket, compressed, safeName, onProgress);
}

export async function uploadBlobPhotoToCloudinary(
  blob: Blob,
  folder: CloudinaryFolder = 'starkar/photos',
  fileName = 'capture.jpg',
): Promise<string> {
  const asFile = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
  return uploadPhotoToCloudinary(asFile, folder);
}

export async function uploadVideoToCloudinary(
  file: File,
  onProgress?: (pct: number) => void,
  onStatus?: (msg: string) => void,
): Promise<string> {
  const compressed = await compressVideoMax720p10MB(file, onStatus);
  onStatus?.('Uploading Reel to Cloudinary…');
  const ticket = await getSignedTicket('starkar/videos', 'video');
  const ext = compressed.type.includes('webm') ? '.webm' : '.mp4';
  const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') + ext;
  return postToCloudinaryWithProgress(ticket, compressed, safeName, onProgress);
}

export async function uploadAudioToCloudinary(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<string> {
  const isAudio =
    file.type.startsWith('audio/') || /\.(mp3|m4a|wav|aac|ogg)$/i.test(file.name);
  if (!isAudio) {
    throw new Error('Please choose a valid audio file (MP3, M4A, WAV).');
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new Error('Audio file must be under 10MB.');
  }
  const ticket = await getSignedTicket('starkar/audio', 'video');
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  return postToCloudinaryWithProgress(ticket, file, safeName, onProgress);
}
