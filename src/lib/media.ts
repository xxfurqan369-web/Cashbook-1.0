import { auth } from './firebase';

export const MAX_VIDEO_DURATION_SEC = 60;
export const MAX_VOICE_DURATION_SEC = 60;
export const MAX_VIDEO_BYTES = 12 * 1024 * 1024; // 12 MB
export const MAX_VOICE_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_IMAGE_RAW_BYTES = 10 * 1024 * 1024; // 10 MB before compression

export function formatDurationSec(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Compresses an uploaded image (JPEG/PNG/WebP) to a compact JPEG data URL
 * safe for reliable persistence inside Firestore documents (< 440 KB).
 */
export function compressImageFile(
  file: File,
  maxWidth = 960,
  maxHeight = 720,
  maxDataUrlLength = 420000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please choose a JPEG, PNG, or WebP image file.'));
      return;
    }
    if (file.size > MAX_IMAGE_RAW_BYTES) {
      reject(new Error('Image file must be smaller than 10 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image compressor.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.82;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > maxDataUrlLength && quality > 0.42) {
          quality -= 0.14;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 440000) {
          reject(new Error('Image is still too large after compression. Please pick a smaller image.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Validates that a selected video file is MP4/WebM/MOV, <= 12 MB, and <= 60 seconds long.
 */
export function getValidatedVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const allowed = ['video/mp4', 'video/webm', 'video/quicktime'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please choose an MP4, WebM, or MOV video file.'));
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      reject(new Error('Video must be 12 MB or smaller (up to 60 seconds).'));
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
    };
    video.onloadedmetadata = () => {
      const duration = video.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('Could not read video duration. Please try another MP4 or WebM clip.'));
        return;
      }
      if (duration > MAX_VIDEO_DURATION_SEC + 0.5) {
        reject(new Error(`Videos must be 60 seconds or shorter (selected: ${Math.round(duration)}s).`));
        return;
      }
      resolve(Math.min(MAX_VIDEO_DURATION_SEC, Math.ceil(duration)));
    };
    video.onerror = () => {
      cleanup();
      reject(new Error('Unsupported or corrupted video file.'));
    };
    video.src = url;
  });
}

/**
 * Converts a Blob (voice recording or video) into a compact base64 string for upload.
 */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read media file.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

/**
 * Uploads verified media (video up to 60s or voice note up to 60s) to the Express backend
 * with Firebase ID token authentication. Returns a safe URL for rendering.
 */
export async function uploadAuthenticatedMedia(params: {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  scope: 'public' | 'private';
  conversationId?: string;
}): Promise<{ url: string; mediaId: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading media.');
  }
  const idToken = await user.getIdToken();
  const dataUrl = await blobToDataUrl(params.blob);

  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      dataUrl,
      mimeType: params.mimeType,
      durationSec: Math.min(60, Math.max(1, Math.round(params.durationSec))),
      scope: params.scope,
      conversationId: params.conversationId || '',
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    mediaId?: string;
    error?: string;
  };
  if (!res.ok || !data.url || !data.mediaId) {
    throw new Error(data.error || 'Media upload failed. Please try a smaller clip.');
  }
  return { url: data.url, mediaId: data.mediaId };
}

/**
 * Builds deterministic conversation ID from two UIDs so duplicate 1-to-1 threads never occur.
 */
export function buildConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function formatRelativeTime(value: unknown): string {
  if (!value) return 'Just now';
  let dateObj: Date | null = null;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    dateObj = (value as { toDate: () => Date }).toDate();
  } else if (value instanceof Date) {
    dateObj = value;
  } else if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) dateObj = parsed;
  }
  if (!dateObj) return 'Recently';
  const diffSec = Math.floor((Date.now() - dateObj.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return dateObj.toLocaleDateString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function generateTrackingCode(prefix = 'CB'): string {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  const stamp = String(Date.now()).slice(-5);
  return `${prefix}-${stamp}-${rand}`;
}
