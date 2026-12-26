import { authFetch } from './firebase';
import { MAX_AUDIO_BYTES, MAX_VIDEO_BYTES, compressVideoMax720p10MB } from './cloudinary';

export type R2FolderKind = 'reels' | 'audio';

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
  if (!res.ok || !data.configured || !data.uploadUrl || !data.publicUrl) {
    throw new Error(
      data.error ||
        'Cloudflare R2 is not configured yet. Add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL in Settings > Secrets.',
    );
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
        reject(new Error(`Cloudflare R2 upload failed (HTTP ${xhr.status}).`));
        return;
      }
      onProgress?.(100);
      resolve();
    };
    xhr.onerror = () => reject(new Error('Network error while uploading to Cloudflare R2.'));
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
 * Compresses video strictly max 720p / 10MB and uploads directly to Cloudflare R2.
 * Returns ONLY the public HTTPS URL to store in the database.
 */
export async function uploadReelVideoToR2(
  file: File,
  onProgress?: (pct: number) => void,
  onStatus?: (msg: string) => void,
): Promise<string> {
  const compressed = await compressVideoMax720p10MB(file, onStatus);
  if (compressed.size > MAX_VIDEO_BYTES) {
    throw new Error('Video must be under 10MB after compression.');
  }

  const contentType = normalizeVideoMime(compressed, file.name);
  const ext = contentType === 'video/webm' ? '.webm' : contentType === 'video/quicktime' ? '.mov' : '.mp4';
  const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') + ext;

  onStatus?.('Uploading Reel to Cloudflare R2…');
  const ticket = await requestR2Presign('reels', safeName, contentType, compressed.size);
  await putBlobToR2WithProgress(ticket.uploadUrl, compressed, ticket.contentType, onProgress);

  if (!/^https:\/\//i.test(ticket.publicUrl)) {
    throw new Error('Invalid Cloudflare R2 public URL.');
  }
  return ticket.publicUrl;
}

/**
 * Validates song format (MP3/M4A/WAV, max 10MB) and uploads directly to Cloudflare R2.
 * Returns ONLY the public HTTPS URL to store in the database.
 */
export async function uploadSongAudioToR2(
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

  const contentType = normalizeAudioMime(file);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const ticket = await requestR2Presign('audio', safeName, contentType, file.size);
  await putBlobToR2WithProgress(ticket.uploadUrl, file, ticket.contentType, onProgress);

  if (!/^https:\/\//i.test(ticket.publicUrl)) {
    throw new Error('Invalid Cloudflare R2 public URL.');
  }
  return ticket.publicUrl;
}
