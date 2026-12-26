import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, authFetch, storage } from './firebase';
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

class R2NotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'R2NotConfiguredError';
  }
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
    throw new R2NotConfiguredError(
      data.error ||
        'Cloudflare R2 is not configured yet. Add R2 keys in Settings > Secrets.',
    );
  }
  if (!res.ok || !data.uploadUrl || !data.publicUrl) {
    throw new Error(data.error || 'Could not prepare Cloudflare R2 upload.');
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

async function uploadBlobToFirebaseStorageFallback(
  kind: R2FolderKind,
  blob: Blob,
  safeName: string,
  contentType: string,
  onProgress?: (pct: number) => void,
): Promise<string> {
  await auth.authStateReady();
  const uid = (auth.currentUser?.uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '');
  const storageRef = ref(storage, `${kind}/${uid}/${Date.now()}_${safeName}`);

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const task = uploadBytesResumable(storageRef, blob, { contentType });

    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      task.cancel();
      reject(
        new Error(
          'Upload failed. Please add Cloudflare R2 keys in Settings > Secrets or enable Firebase Storage.',
        ),
      );
    }, 20000);

    task.on(
      'state_changed',
      (snap) => {
        if (onProgress && snap.totalBytes > 0) {
          onProgress(Math.min(99, Math.round((snap.bytesTransferred / snap.totalBytes) * 100)));
        }
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(
          new Error(
            'Upload failed. Please add Cloudflare R2 keys in Settings > Secrets or enable Firebase Storage.',
          ),
        );
      },
      () => {
        if (settled) return;
        window.clearTimeout(timeout);
        getDownloadURL(task.snapshot.ref)
          .then((url) => {
            if (settled) return;
            settled = true;
            if (!/^https:\/\//i.test(url)) {
              reject(new Error('Invalid uploaded media URL.'));
              return;
            }
            onProgress?.(100);
            resolve(url);
          })
          .catch(() => {
            if (settled) return;
            settled = true;
            reject(
              new Error(
                'Upload failed. Please add Cloudflare R2 keys in Settings > Secrets or enable Firebase Storage.',
              ),
            );
          });
      },
    );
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
 * Compresses video strictly max 720p / 10MB and uploads directly to Cloudflare R2
 * (or Firebase Storage if R2 secrets are not configured yet).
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

  onStatus?.('Uploading Reel…');
  try {
    const ticket = await requestR2Presign('reels', safeName, contentType, compressed.size);
    await putBlobToR2WithProgress(ticket.uploadUrl, compressed, ticket.contentType, onProgress);
    if (!/^https:\/\//i.test(ticket.publicUrl)) {
      throw new Error('Invalid Cloudflare R2 public URL.');
    }
    return ticket.publicUrl;
  } catch (err) {
    if (err instanceof R2NotConfiguredError) {
      return uploadBlobToFirebaseStorageFallback('reels', compressed, safeName, contentType, onProgress);
    }
    throw err;
  }
}

/**
 * Validates song format (MP3/M4A/WAV, max 10MB) and uploads directly to Cloudflare R2
 * (or Firebase Storage if R2 secrets are not configured yet).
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

  try {
    const ticket = await requestR2Presign('audio', safeName, contentType, file.size);
    await putBlobToR2WithProgress(ticket.uploadUrl, file, ticket.contentType, onProgress);
    if (!/^https:\/\//i.test(ticket.publicUrl)) {
      throw new Error('Invalid Cloudflare R2 public URL.');
    }
    return ticket.publicUrl;
  } catch (err) {
    if (err instanceof R2NotConfiguredError) {
      return uploadBlobToFirebaseStorageFallback('audio', file, safeName, contentType, onProgress);
    }
    throw err;
  }
}
