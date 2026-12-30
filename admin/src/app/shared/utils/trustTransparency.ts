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
