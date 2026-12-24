import { R2_WORKER_URL } from '../config/env';
import { getFirebaseAuth, getFirebaseDb } from '../config/firebase';
import { setDoc } from '../config/firestoreClient';
import { appDoc } from '../config/firestorePaths';
import {
  CONTENT_LIMITS,
  mediaAssetSchema,
  type MediaAsset,
} from '../shared';
import { compressImageForUpload } from './mediaPickerHelpers';

export type R2UploadScope =
  | 'avatar'
  | 'post_image'
  | 'post_video'
  | 'news_image'
  | 'business_image'
  | 'marketplace_image'
  | 'event_image'
  | 'report_image'
  | 'verification_proof';

export interface PresignUploadResponse {
  mediaId: string;
  bucketKind: 'public' | 'private';
  mediaType: 'image' | 'video';
  objectKey: string;
  uploadUrl: string;
  publicUrl: string | null;
  thumbnailObjectKey: string | null;
  thumbnailUploadUrl: string | null;
  thumbnailUrl: string | null;
  requiredHeaders: Record<string, string>;
  thumbnailRequiredHeaders: Record<string, string> | null;
  expiresInSeconds: number;
}

export interface UploadedR2Media {
  mediaId: string;
  objectKey: string;
  url: string;
  thumbUrl: string | null;
  thumbnailObjectKey: string | null;
  mimeType: string;
  fileSize: number;
  width: number;
  height: number;
}

export class R2UploadError extends Error {
  constructor(
    message: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'R2UploadError';
  }
}

function assertWorkerConfigured(): string {
  if (!R2_WORKER_URL) {
    throw new R2UploadError(
      'Cloudflare R2 upload endpoint is not configured. Set EXPO_PUBLIC_R2_WORKER_URL in mobile/.env.',
      503
    );
  }
  return R2_WORKER_URL;
}

async function getActiveIdToken(): Promise<{ uid: string; idToken: string }> {
  const user = getFirebaseAuth().currentUser;
  if (!user) {
    throw new R2UploadError('Sign in required before uploading media.', 401);
  }
  const idToken = await user.getIdToken();
  return { uid: user.uid, idToken };
}

async function callR2Worker<T>(
  path: string,
  body?: unknown,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'POST'
): Promise<T> {
  const baseUrl = assertWorkerConfigured();
  const { idToken } = await getActiveIdToken();
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(method !== 'GET' && body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new R2UploadError(
      payload.error || `Media service request failed (${res.status}).`,
      res.status
    );
  }
  return payload;
}

export async function callCommunityWorker<T>(
  path: string,
  body?: unknown,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'POST'
): Promise<T> {
  return callR2Worker<T>(path, body, method);
}

async function readLocalUriAsBlob(localUri: string): Promise<Blob> {
  const res = await fetch(localUri);
  if (!res.ok) {
    throw new R2UploadError('Could not read compressed local media file.');
  }
  return res.blob();
}

function putBlobOnce(
  uploadUrl: string,
  blob: Blob,
  headers: Record<string, string>,
  onProgress?: (fraction: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    for (const [key, val] of Object.entries(headers)) {
      xhr.setRequestHeader(key, val);
    }

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          onProgress(Math.min(1, Math.max(0, evt.loaded / evt.total)));
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
      } else {
        reject(
          new R2UploadError(
            `R2 upload rejected with HTTP ${xhr.status}.`,
            xhr.status
          )
        );
      }
    };

    xhr.onerror = () => {
      reject(new R2UploadError('Network error while uploading media to Cloudflare R2.', 503));
    };

    xhr.ontimeout = () => {
      reject(new R2UploadError('Timed out while uploading media to Cloudflare R2.', 504));
    };

    xhr.timeout = 45_000;
    xhr.send(blob);
  });
}

async function putBlobWithRetry(
  uploadUrl: string,
  blob: Blob,
  headers: Record<string, string>,
  onProgress?: (fraction: number) => void,
  maxRetries = 2
): Promise<void> {
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= maxRetries) {
    try {
      await putBlobOnce(uploadUrl, blob, headers, onProgress);
      return;
    } catch (err) {
      lastError = err;
      const status = err instanceof R2UploadError ? err.status : undefined;
      // Do not retry deterministic client errors (4xx except 429).
      if (status !== undefined && status >= 400 && status < 500 && status !== 429) {
        throw err;
      }
      attempt += 1;
      if (attempt > maxRetries) break;
      await new Promise((r) => setTimeout(r, 450 * 2 ** (attempt - 1)));
    }
  }

  throw lastError;
}

export interface UploadImageToR2Params {
  localUri: string;
  scope: Exclude<R2UploadScope, 'post_video'>;
  entityId: string;
  ownerId: string;
  postId?: string | null;
  maxWidth?: number;
  includeThumbnail?: boolean;
  onProgress?: (fraction: number) => void;
}

/**
 * Compresses image (+ optional 480px thumbnail for feed lists), requests short-lived
 * Cloudflare R2 presigned PUT URL(s) from the Worker, uploads directly to R2 with
 * progress + exponential backoff retry, and persists MediaAsset metadata in Firestore.
 */
export async function uploadCompressedImageToR2(
  params: UploadImageToR2Params
): Promise<UploadedR2Media> {
  const maxWidth = params.maxWidth ?? 1280;
  const includeThumb = params.includeThumbnail ?? params.scope !== 'verification_proof';

  const compressedMain = await compressImageForUpload(params.localUri, maxWidth, 0.8);
  const mainBlob = await readLocalUriAsBlob(compressedMain.uri);
  const mainSize = mainBlob.size || 1;
  if (mainSize > CONTENT_LIMITS.IMAGE_MAX_BYTES) {
    throw new R2UploadError('Compressed image exceeds the 10 MB upload limit.', 413);
  }

  let thumbBlob: Blob | null = null;
  if (includeThumb) {
    const compressedThumb = await compressImageForUpload(params.localUri, 480, 0.72);
    thumbBlob = await readLocalUriAsBlob(compressedThumb.uri);
  }

  params.onProgress?.(0.05);

  const presign = await callR2Worker<PresignUploadResponse>('/v1/media/presign-upload', {
    scope: params.scope,
    entityId: params.entityId,
    mimeType: 'image/jpeg',
    fileSize: mainSize,
    width: Math.round(compressedMain.width),
    height: Math.round(compressedMain.height),
    includeThumbnail: Boolean(thumbBlob),
    ...(thumbBlob
      ? {
          thumbMimeType: 'image/jpeg',
          thumbFileSize: thumbBlob.size || 1,
        }
      : {}),
  });

  const db = getFirebaseDb();
  const baseAsset: MediaAsset = {
    mediaId: presign.mediaId,
    ownerId: params.ownerId,
    postId: params.postId ?? null,
    objectKey: presign.objectKey,
    publicUrl: presign.publicUrl,
    mediaType: 'image',
    mimeType: 'image/jpeg',
    fileSize: mainSize,
    width: Math.round(compressedMain.width),
    height: Math.round(compressedMain.height),
    thumbnailUrl: presign.thumbnailUrl,
    thumbnailObjectKey: presign.thumbnailObjectKey,
    createdAt: Date.now(),
    uploadStatus: 'pending',
  };

  try {
    await putBlobWithRetry(
      presign.uploadUrl,
      mainBlob,
      presign.requiredHeaders,
      (p) => {
        const weight = thumbBlob ? 0.8 : 0.9;
        params.onProgress?.(0.05 + p * weight);
      },
      2
    );

    if (thumbBlob && presign.thumbnailUploadUrl && presign.thumbnailRequiredHeaders) {
      await putBlobWithRetry(
        presign.thumbnailUploadUrl,
        thumbBlob,
        presign.thumbnailRequiredHeaders,
        (p) => params.onProgress?.(0.85 + p * 0.1),
        2
      );
    }

    const uploadedAsset = mediaAssetSchema.parse({
      ...baseAsset,
      uploadStatus: 'uploaded',
    });
    await setDoc(appDoc(db, 'media', uploadedAsset.mediaId), uploadedAsset);
    params.onProgress?.(1);

    return {
      mediaId: presign.mediaId,
      objectKey: presign.objectKey,
      url: presign.publicUrl ?? presign.objectKey,
      thumbUrl: presign.thumbnailUrl,
      thumbnailObjectKey: presign.thumbnailObjectKey,
      mimeType: 'image/jpeg',
      fileSize: mainSize,
      width: Math.round(compressedMain.width),
      height: Math.round(compressedMain.height),
    };
  } catch (err) {
    try {
      await setDoc(appDoc(db, 'media', baseAsset.mediaId), {
        ...baseAsset,
        uploadStatus: 'failed',
      });
    } catch {
      // Do not mask primary upload failure
    }
    throw err;
  }
}

export async function requestSignedPrivateReadUrl(objectKey: string): Promise<string> {
  const res = await callR2Worker<{ url: string }>('/v1/media/presign-read', {
    objectKey,
  });
  return res.url;
}

export async function deleteMediaObjectViaWorker(params: {
  mediaId?: string;
  objectKey?: string;
}): Promise<void> {
  if (!R2_WORKER_URL) return;
  await callR2Worker('/v1/media/delete', params);
}

export async function cleanupEntityMediaViaWorker(params: {
  scope: 'post' | 'account';
  postId?: string;
  targetUid?: string;
}): Promise<void> {
  if (!R2_WORKER_URL) return;
  await callR2Worker('/v1/media/cleanup', params);
}
