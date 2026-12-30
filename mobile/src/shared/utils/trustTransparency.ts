/**
 * Shared Trust, Source Transparency & Verification System utilities.
 * Keeps publisher identity verification strictly separate from article/claim verification.
 */

export type TrustStatus =
  | 'official_source'
  | 'verified_publisher'
  | 'cross_checked'
  | 'sourced'
  | 'community_reported'
  | 'unverified';

export type TrustTone = 'green' | 'blue' | 'neutral' | 'amber';

export interface TrustStatusMeta {
  status: TrustStatus;
  label: string;
  shortLabel: string;
  tone: TrustTone;
  explanation: string;
}

export const TRUST_STATUS_META: Record<TrustStatus, TrustStatusMeta> = {
  official_source: {
    status: 'official_source',
    label: 'Official source',
    shortLabel: 'Official',
    tone: 'green',
    explanation: 'Directly published by a relevant government department or official authority.',
  },
  verified_publisher: {
    status: 'verified_publisher',
    label: 'Verified publisher',
    shortLabel: 'Verified publisher',
    tone: 'green',
    explanation: 'Publisher identity reviewed and approved by Goa Connect.',
  },
  cross_checked: {
    status: 'cross_checked',
    label: 'Cross-checked',
    shortLabel: 'Cross-checked',
    tone: 'blue',
    explanation: 'Independently corroborated by multiple sources.',
  },
  sourced: {
    status: 'sourced',
    label: 'Sourced',
    shortLabel: 'Sourced',
    tone: 'neutral',
    explanation: 'Identifiable original source is available.',
  },
  community_reported: {
    status: 'community_reported',
    label: 'Community reported',
    shortLabel: 'Community',
    tone: 'amber',
    explanation: 'Submitted by a resident and not independently confirmed.',
  },
  unverified: {
    status: 'unverified',
    label: 'Unverified',
    shortLabel: 'Unverified',
    tone: 'amber',
    explanation: 'Source or claim has not been established yet.',
  },
};

export interface TrustNewsInput {
  sourceType?: string | null;
  label?: string | null;
  sourceUrl?: string | null;
  canonicalUrl?: string | null;
  sourceName?: string | null;
  status?: string | null;
  sourcePublishedAt?: number | null;
  updatedAt?: number | null;
  ingestedAt?: number | null;
  publisherSnapshot?: { name?: string | null; isVerified?: boolean } | null;
  corroboratingSources?: ReadonlyArray<{ name?: string; url?: string } | string> | null;
  verificationStatus?: string | null;
  correctionNote?: string | null;
  correctedAt?: number | null;
}

export interface ResolvedNewsTrust {
  articleStatus: TrustStatus;
  meta: TrustStatusMeta;
  isPublisherVerified: boolean;
  isCorrected: boolean;
  corroboratingCount: number;
  hasSourceLink: boolean;
}

/**
 * Resolves article-level trust WITHOUT treating publisher verification
 * or publisher name alone as proof that an individual claim is verified or official.
 */
export function resolveNewsTrustStatus(article: TrustNewsInput): ResolvedNewsTrust {
  const isPublisherVerified = Boolean(article.publisherSnapshot?.isVerified);
  const rawSourceUrl = String(article.canonicalUrl || article.sourceUrl || '').trim();
  const hasSourceLink = /^https?:\/\//i.test(rawSourceUrl);
  const corroboratingCount = Array.isArray(article.corroboratingSources)
    ? article.corroboratingSources.filter(Boolean).length
    : 0;
  const isCorrected = article.status === 'corrected' || Boolean(article.correctedAt);

  const sourceType = String(article.sourceType ?? '').trim().toLowerCase();
  const label = String(article.label ?? '').trim().toLowerCase();
  const explicitVerification = String(article.verificationStatus ?? '').trim().toLowerCase();

  let articleStatus: TrustStatus;
  if (
    sourceType === 'official' &&
    (label === 'official_update' || label === 'global_advisory')
  ) {
    articleStatus = 'official_source';
  } else if (corroboratingCount >= 1 || explicitVerification === 'cross_checked') {
    articleStatus = 'cross_checked';
  } else if (sourceType === 'citizen' || label === 'citizen_report') {
    articleStatus = 'community_reported';
  } else if (label === 'under_review' || !hasSourceLink) {
    articleStatus = 'unverified';
  } else {
    articleStatus = 'sourced';
  }

  return {
    articleStatus,
    meta: TRUST_STATUS_META[articleStatus],
    isPublisherVerified,
    isCorrected,
    corroboratingCount,
    hasSourceLink,
  };
}

export interface ResolvedPostTrust {
  status: TrustStatus;
  meta: TrustStatusMeta;
  isResidentVerified: boolean;
}

/**
 * Community posts are always classified separately from factual verification.
 * Likes, shares, and author popularity never elevate trust status.
 */
export function resolvePostTrustStatus(post: {
  authorSnapshot?: { badges?: { verifiedResident?: boolean; verifiedPublisher?: boolean } } | null;
  type?: string | null;
}): ResolvedPostTrust {
  const isResidentVerified = Boolean(post.authorSnapshot?.badges?.verifiedResident);
  const status: TrustStatus = 'community_reported';
  return {
    status,
    meta: TRUST_STATUS_META[status],
    isResidentVerified,
  };
}

export type CitizenReportTrustLabel =
  | 'Resident reported'
  | 'Under review'
  | 'Acknowledged by authority'
  | 'Officially confirmed'
  | 'Resolved';

export interface ResolvedCitizenReportTrust {
  label: CitizenReportTrustLabel;
  tone: TrustTone;
  hasOfficialEvidence: boolean;
}

export function resolveCitizenReportTrustStatus(report: {
  status?: string | null;
  authorityEvidenceUrl?: string | null;
  officialReference?: string | null;
  resolutionNote?: string | null;
}): ResolvedCitizenReportTrust {
  const status = String(report.status ?? 'submitted').trim().toLowerCase();
  const hasOfficialEvidence = Boolean(
    (report.authorityEvidenceUrl && /^https?:\/\//i.test(report.authorityEvidenceUrl)) ||
      (report.officialReference && report.officialReference.trim())
  );

  if (status === 'resolved') {
    return { label: 'Resolved', tone: 'green', hasOfficialEvidence };
  }
  if ((status === 'confirmed' || status === 'verified') && hasOfficialEvidence) {
    return { label: 'Officially confirmed', tone: 'green', hasOfficialEvidence: true };
  }
  if (status === 'acknowledged' && hasOfficialEvidence) {
    return { label: 'Acknowledged by authority', tone: 'blue', hasOfficialEvidence: true };
  }
  if (status === 'under_review' || status === 'in_progress') {
    return { label: 'Under review', tone: 'amber', hasOfficialEvidence };
  }
  return { label: 'Resident reported', tone: 'amber', hasOfficialEvidence: false };
}

export type AlertLifecycleStatus = 'active' | 'expired' | 'resolved';

export function resolveAlertLifecycleStatus(
  alert: { status?: string | null; expiresAt?: number | null; isActive?: boolean },
  nowMs = Date.now()
): AlertLifecycleStatus {
  const rawStatus = String(alert.status ?? '').trim().toLowerCase();
  if (rawStatus === 'resolved') return 'resolved';
  if (alert.isActive === false) return 'expired';
  if (typeof alert.expiresAt === 'number' && alert.expiresAt > 0 && alert.expiresAt <= nowMs) {
    return 'expired';
  }
  return 'active';
}

export function extractSourceProvenance(article: TrustNewsInput): {
  sourceName: string;
  sourceUrl: string | null;
  hasSourceLink: boolean;
  sourceType: string;
  publishedAt: number | null;
  updatedAt: number | null;
  ingestedAt: number | null;
  corroboratingCount: number;
} {
  const rawUrl = String(article.canonicalUrl || article.sourceUrl || '').trim();
  const hasSourceLink = /^https?:\/\//i.test(rawUrl);
  return {
    sourceName: String(article.publisherSnapshot?.name || article.sourceName || 'Unknown source'),
    sourceUrl: hasSourceLink ? rawUrl : null,
    hasSourceLink,
    sourceType: String(article.sourceType || 'publisher'),
    publishedAt: typeof article.sourcePublishedAt === 'number' ? article.sourcePublishedAt : null,
    updatedAt: typeof article.updatedAt === 'number' ? article.updatedAt : null,
    ingestedAt: typeof article.ingestedAt === 'number' ? article.ingestedAt : null,
    corroboratingCount: Array.isArray(article.corroboratingSources)
      ? article.corroboratingSources.filter(Boolean).length
      : 0,
  };
}

/**
 * Authorization helper: ordinary users can never assign official or verified status.
 */
export function canAssignTrustStatus(
  role: string | null | undefined,
  targetStatus: TrustStatus
): boolean {
  const normalized = String(role ?? '').trim().toLowerCase();
  const isStaff =
    normalized === 'admin' ||
    normalized === 'super_admin' ||
    normalized === 'moderator' ||
    normalized === 'editor' ||
    normalized === 'news_editor' ||
    normalized === 'fact_checker';
  if (targetStatus === 'community_reported' || targetStatus === 'unverified') {
    return true;
  }
  return isStaff;
}
