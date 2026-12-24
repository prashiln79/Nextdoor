import type { KVNamespaceBinding } from '../types/env';
import type { VerifiedFirebaseUser } from './firebaseAuth';

export type MediaScope =
  | 'avatar'
  | 'post_image'
  | 'post_video'
  | 'news_image'
  | 'business_image'
  | 'marketplace_image'
  | 'event_image'
  | 'report_image'
  | 'verification_proof';

export type BucketKind = 'public' | 'private';

export interface PresignUploadRequest {
  scope: MediaScope;
  entityId: string;
  mimeType: string;
  fileSize: number;
  width?: number;
  height?: number;
  includeThumbnail?: boolean;
  thumbMimeType?: string;
  thumbFileSize?: number;
}

export interface PresignUploadPlan {
  mediaId: string;
  bucketKind: BucketKind;
  mediaType: 'image' | 'video';
  objectKey: string;
  thumbnailObjectKey: string | null;
  isPrivate: boolean;
  mimeType: string;
  thumbMimeType: string | null;
  maxAllowedBytes: number;
  cacheControl: string;
  expiresInSeconds: number;
}

const ENTITY_ID_REGEX = /^[a-zA-Z0-9_-]{2,120}$/;

const IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const VIDEO_MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
};

const PROOF_MIME_TO_EXT: Record<string, string> = {
  ...IMAGE_MIME_TO_EXT,
  'application/pdf': 'pdf',
};

export const MEDIA_SIZE_LIMITS = {
  AVATAR_MAX_BYTES: 5 * 1024 * 1024,
  IMAGE_MAX_BYTES: 10 * 1024 * 1024,
  VIDEO_MAX_BYTES: 50 * 1024 * 1024,
  THUMB_MAX_BYTES: 1024 * 1024,
} as const;

export class PolicyError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'PolicyError';
  }
}

export function buildR2ObjectKey(
  scope: MediaScope,
  uid: string,
  entityId: string,
  fileId: string,
  ext: string,
  isThumbnail = false
): string {
  const leaf = isThumbnail ? `thumb_${fileId}.${ext}` : `${fileId}.${ext}`;
  switch (scope) {
    case 'avatar':
      return `users/${uid}/avatar/${leaf}`;
    case 'post_image':
      return `posts/${entityId}/images/${leaf}`;
    case 'post_video':
      return isThumbnail
        ? `posts/${entityId}/images/thumb_${fileId}.jpg`
        : `posts/${entityId}/videos/${leaf}`;
    case 'news_image':
      return `news/${entityId}/images/${leaf}`;
    case 'business_image':
      return `businesses/${entityId}/images/${leaf}`;
    case 'marketplace_image':
      return `marketplace/${entityId}/images/${leaf}`;
    case 'event_image':
      return `events/${entityId}/images/${leaf}`;
    case 'report_image':
      return `reports/${entityId}/images/${leaf}`;
    case 'verification_proof':
      return `private/verifications/${uid}/${entityId}/${leaf}`;
  }
}

export function validateAndPlanUpload(
  user: VerifiedFirebaseUser,
  body: PresignUploadRequest,
  generateFileId: () => string = () => crypto.randomUUID().replace(/-/g, '')
): PresignUploadPlan {
  if (user.accountStatus !== 'active') {
    throw new PolicyError(403, 'Account is suspended or inactive.');
  }
  if (user.isAnonymous) {
    throw new PolicyError(
      403,
      'Guest accounts cannot upload media. Create or link an account to share photos or verification proofs.'
    );
  }

  const scope = body.scope;
  const entityId = typeof body.entityId === 'string' ? body.entityId.trim() : '';
  if (!ENTITY_ID_REGEX.test(entityId)) {
    throw new PolicyError(400, 'Invalid target entityId format.');
  }

  if (scope === 'avatar' && entityId !== user.uid) {
    throw new PolicyError(403, 'Cannot upload an avatar for another user.');
  }
  if (
    scope === 'news_image' &&
    !user.verifiedPublisher &&
    user.role !== 'admin' &&
    user.role !== 'moderator'
  ) {
    throw new PolicyError(403, 'Only approved publishers or staff may upload news images.');
  }

  const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
  const fileSize = Number(body.fileSize);
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw new PolicyError(400, 'fileSize must be a positive byte count.');
  }

  let ext: string | undefined;
  let mediaType: 'image' | 'video' = 'image';
  let maxAllowedBytes: number = MEDIA_SIZE_LIMITS.IMAGE_MAX_BYTES;

  if (scope === 'post_video') {
    ext = VIDEO_MIME_TO_EXT[mimeType];
    mediaType = 'video';
    maxAllowedBytes = MEDIA_SIZE_LIMITS.VIDEO_MAX_BYTES;
  } else if (scope === 'verification_proof') {
    ext = PROOF_MIME_TO_EXT[mimeType];
    mediaType = 'image';
    maxAllowedBytes = MEDIA_SIZE_LIMITS.IMAGE_MAX_BYTES;
  } else if (scope === 'avatar') {
    ext = IMAGE_MIME_TO_EXT[mimeType];
    mediaType = 'image';
    maxAllowedBytes = MEDIA_SIZE_LIMITS.AVATAR_MAX_BYTES;
  } else {
    ext = IMAGE_MIME_TO_EXT[mimeType];
    mediaType = 'image';
    maxAllowedBytes = MEDIA_SIZE_LIMITS.IMAGE_MAX_BYTES;
  }

  if (!ext) {
    throw new PolicyError(400, `Unsupported MIME type "${mimeType}" for scope "${scope}".`);
  }
  if (fileSize > maxAllowedBytes) {
    throw new PolicyError(
      413,
      `File size ${fileSize} bytes exceeds limit of ${maxAllowedBytes} bytes for ${scope}.`
    );
  }

  const fileId = generateFileId();
  const isPrivate = scope === 'verification_proof';
  const bucketKind: BucketKind = isPrivate ? 'private' : 'public';
  const objectKey = buildR2ObjectKey(scope, user.uid, entityId, fileId, ext, false);

  const wantsThumb = Boolean(body.includeThumbnail) && !isPrivate;
  let thumbMimeType: string | null = null;
  let thumbnailObjectKey: string | null = null;

  if (wantsThumb) {
    const requestedThumbMime = (body.thumbMimeType ?? 'image/jpeg').trim().toLowerCase();
    const thumbExt = IMAGE_MIME_TO_EXT[requestedThumbMime];
    if (!thumbExt) {
      throw new PolicyError(400, `Unsupported thumbnail MIME type "${requestedThumbMime}".`);
    }
    const thumbSize = Number(body.thumbFileSize ?? 0);
    if (body.thumbFileSize !== undefined && (!Number.isFinite(thumbSize) || thumbSize <= 0 || thumbSize > MEDIA_SIZE_LIMITS.THUMB_MAX_BYTES)) {
      throw new PolicyError(413, 'Thumbnail size exceeds 1 MB limit.');
    }
    thumbMimeType = requestedThumbMime === 'image/jpg' ? 'image/jpeg' : requestedThumbMime;
    thumbnailObjectKey = buildR2ObjectKey(scope, user.uid, entityId, fileId, thumbExt, true);
  }

  return {
    mediaId: `med_${fileId.slice(0, 24)}`,
    bucketKind,
    mediaType,
    objectKey,
    thumbnailObjectKey,
    isPrivate,
    mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
    thumbMimeType,
    maxAllowedBytes,
    cacheControl: isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable',
    expiresInSeconds: 300,
  };
}

export function canUserReadPrivateObject(
  user: VerifiedFirebaseUser,
  objectKey: string
): boolean {
  const cleanKey = objectKey.replace(/^\/+/, '');
  if (!cleanKey.startsWith('private/verifications/')) {
    return false;
  }
  if (user.role === 'admin' || user.role === 'moderator') {
    return true;
  }
  const segments = cleanKey.split('/');
  const ownerUid = segments[2];
  return Boolean(ownerUid && ownerUid === user.uid);
}

export function canUserDeleteKeyDirectly(
  user: VerifiedFirebaseUser,
  objectKey: string
): boolean {
  const cleanKey = objectKey.replace(/^\/+/, '');
  if (user.role === 'admin' || user.role === 'moderator') {
    return true;
  }
  if (cleanKey.startsWith(`users/${user.uid}/avatar/`)) {
    return true;
  }
  if (cleanKey.startsWith(`private/verifications/${user.uid}/`)) {
    return true;
  }
  return false;
}

const MEMORY_RATE_WINDOWS = new Map<string, number[]>();
const AUTH_REQUEST_WINDOWS = new Map<string, number[]>();

export function checkAuthenticatedRequestLimit(
  uid: string,
  nowMs = Date.now(),
  maxRequests = 120,
  windowMs = 60_000
): { allowed: boolean; remaining: number; resetAtMs: number } {
  const cutoff = nowMs - windowMs;
  const timestamps = (AUTH_REQUEST_WINDOWS.get(uid) ?? []).filter((t) => t > cutoff);
  if (timestamps.length >= maxRequests) {
    AUTH_REQUEST_WINDOWS.set(uid, timestamps);
    return { allowed: false, remaining: 0, resetAtMs: (timestamps[0] ?? nowMs) + windowMs };
  }
  timestamps.push(nowMs);
  if (AUTH_REQUEST_WINDOWS.size > 2_000) AUTH_REQUEST_WINDOWS.clear();
  AUTH_REQUEST_WINDOWS.set(uid, timestamps);
  return { allowed: true, remaining: maxRequests - timestamps.length, resetAtMs: nowMs + windowMs };
}

export async function checkUploadRateLimit(
  uid: string,
  kv?: KVNamespaceBinding,
  maxRequests = 30,
  windowMs = 15 * 60 * 1000,
  nowMs = Date.now()
): Promise<{ allowed: boolean; remaining: number; resetAtMs: number }> {
  const windowBucket = Math.floor(nowMs / windowMs);
  const resetAtMs = (windowBucket + 1) * windowMs;

  if (kv) {
    const kvKey = `upload_rl:${uid}:${windowBucket}`;
    const raw = await kv.get(kvKey);
    const current = raw ? Number.parseInt(raw, 10) || 0 : 0;
    if (current >= maxRequests) {
      return { allowed: false, remaining: 0, resetAtMs };
    }
    await kv.put(kvKey, String(current + 1), {
      expirationTtl: Math.ceil(windowMs / 1000) + 60,
    });
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - (current + 1)),
      resetAtMs,
    };
  }

  const cutoff = nowMs - windowMs;
  const timestamps = (MEMORY_RATE_WINDOWS.get(uid) ?? []).filter((t) => t > cutoff);
  if (timestamps.length >= maxRequests) {
    MEMORY_RATE_WINDOWS.set(uid, timestamps);
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: (timestamps[0] ?? nowMs) + windowMs,
    };
  }
  timestamps.push(nowMs);
  MEMORY_RATE_WINDOWS.set(uid, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    resetAtMs,
  };
}
