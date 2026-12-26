import { authFetch } from './firebase';
import { MAX_AUDIO_BYTES, MAX_VIDEO_BYTES, compressVideoMax720p10MB } from './cloudinary';

export type R2FolderKind = 'reels' | 'audio' | 'videos';

export const MAX_LONG_VIDEO_BYTES = 50 * 1024 * 1024; // 50MB max per long video

interface R2PresignResponse {
  configured: boolean;
  uploadUrl: string;
  publicUrl: string;
  key: string;
  contentType: string;
  error?: string;
}

async function requestR2Presign(
  kind: R2FolderKind,
  fileName: string,
  contentType: string,
  fileSize: number,
): Promise<R2PresignResponse> {
  const res = await authFetch('/api/r2/presign', {
    method: 'POST',
    body: JSON.stringify({ kind, fileName, contentType, fileSize }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<R2PresignResponse>;
  if (res.status === 503 || data.configured === false) {
    throw new Error(
      'Upload Failed: Cloudflare R2 keys missing in Settings > Secrets.',
    );
  }
  if (!res.ok || !data.uploadUrl || !data.publicUrl) {
    throw new Error(data.error ? `Upload Failed: ${data.error}` : 'Upload Failed');
  }
  return data as R2PresignResponse;
}

function putBlobToR2WithProgress(
  uploadUrl: string,
  blob: Blob,
  contentType: string,
  onProgress?: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / Math.max(1, ev.total)) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Upload Failed (HTTP ${xhr.status}).`));
        return;
      }
      onProgress?.(100);
      resolve();
    };
    xhr.onerror = () => reject(new Error('Upload Failed: Network error while uploading to Cloudflare R2.'));
    xhr.send(blob);
  });
}

function normalizeAudioMime(file: File): string {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.m4a') || lower.endsWith('.aac')) return 'audio/mp4';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (file.type.startsWith('audio/')) return file.type;
  return 'audio/mpeg';
}

function normalizeVideoMime(blob: Blob, originalName: string): string {
  if (blob.type.startsWith('video/webm')) return 'video/webm';
  if (blob.type.startsWith('video/mp4')) return 'video/mp4';
  if (blob.type.startsWith('video/quicktime')) return 'video/quicktime';
  const lower = originalName.toLowerCase();
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  return 'video/mp4';
}

/**
 * Compresses Reel video (max 720p / 10MB) and uploads strictly to Cloudflare R2.
 * Throws "Upload Failed" if R2 is unavailable or fails — zero local/other storage fallback.
 */
export async function uploadReelVideoToR2(
  file: File,
  onProgress?: (pct: number) => void,
  onStatus?: (msg: string) => void,
): Promise<string> {
  const compressed = await compressVideoMax720p10MB(file, onStatus);
  if (compressed.size > MAX_VIDEO_BYTES) {
    throw new Error('Upload Failed: Video must be under 10MB after compression.');
  }

  const contentType = normalizeVideoMime(compressed, file.name);
  const ext = contentType === 'video/webm' ? '.webm' : contentType === 'video/quicktime' ? '.mov' : '.mp4';
  const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') + ext;

  onStatus?.('Uploading Reel to Cloudflare R2…');
  const ticket = await requestR2Presign('reels', safeName, contentType, compressed.size);
  await putBlobToR2WithProgress(ticket.uploadUrl, compressed, ticket.contentType, onProgress);
  if (!/^https:\/\//i.test(ticket.publicUrl)) {
    throw new Error('Upload Failed: Invalid Cloudflare R2 public URL.');
  }
  return ticket.publicUrl;
}

/**
 * Uploads a long video (max 50MB) strictly to Cloudflare R2.
 * Throws "Upload Failed" if R2 is unavailable or fails.
 */
export async function uploadLongVideoToR2(
  file: File,
  onProgress?: (pct: number) => void,
  onStatus?: (msg: string) => void,
): Promise<string> {
  const isVideo =
    file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|avi|3gp)$/i.test(file.name);
  if (!isVideo) {
    throw new Error('Upload Failed: Please choose a valid video file (MP4, MOV, WebM).');
  }
  if (file.size > MAX_LONG_VIDEO_BYTES) {
    throw new Error('Upload Failed: Long video must be under 50MB.');
  }

  const contentType = normalizeVideoMime(file, file.name);
  const ext = contentType === 'video/webm' ? '.webm' : contentType === 'video/quicktime' ? '.mov' : '.mp4';
  const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') + ext;

  onStatus?.('Uploading video to Cloudflare R2…');
  const ticket = await requestR2Presign('videos', safeName, contentType, file.size);
  await putBlobToR2WithProgress(ticket.uploadUrl, file, ticket.contentType, onProgress);
  if (!/^https:\/\//i.test(ticket.publicUrl)) {
    throw new Error('Upload Failed: Invalid Cloudflare R2 public URL.');
  }
  return ticket.publicUrl;
}

/**
 * Validates song format (MP3/M4A/WAV, max 10MB) and uploads strictly to Cloudflare R2.
 * Throws "Upload Failed" if R2 is unavailable or fails — zero local/other storage fallback.
 */
export async function uploadSongAudioToR2(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<string> {
  const isAudio =
    file.type.startsWith('audio/') || /\.(mp3|m4a|wav|aac|ogg)$/i.test(file.name);
  if (!isAudio) {
    throw new Error('Upload Failed: Please choose a valid audio file (MP3, M4A, WAV).');
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new Error('Upload Failed: Audio file must be under 10MB.');
  }

  const contentType = normalizeAudioMime(file);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');

  const ticket = await requestR2Presign('audio', safeName, contentType, file.size);
  await putBlobToR2WithProgress(ticket.uploadUrl, file, ticket.contentType, onProgress);
  if (!/^https:\/\//i.test(ticket.publicUrl)) {
    throw new Error('Upload Failed: Invalid Cloudflare R2 public URL.');
  }
  return ticket.publicUrl;
}
