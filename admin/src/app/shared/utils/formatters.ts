import {
  CITIZEN_REPORT_TRANSITIONS,
  type AlertSeverity,
  type CitizenReportStatus,
  type EventCategory,
  type NotificationType,
} from '../constants/enums';
import type { LocalitySeedNode } from '../constants/goaLocalitiesSeed';
import type { EventItem, LocalityAlert, LocalitySnapshot } from '../types/models';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

export function formatINR(amount: number): string {
  if (!Number.isFinite(amount)) return '₹0';
  return inrFormatter.format(amount);
}

export function formatIndianDate(timestampMs: number): string {
  return dateFormatter.format(new Date(timestampMs));
}

export function formatIndianDateTime(timestampMs: number): string {
  return dateTimeFormatter.format(new Date(timestampMs));
}

export function formatRelativeTime(timestampMs: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return formatIndianDate(timestampMs);
}

export function isValidCitizenReportTransition(
  from: CitizenReportStatus,
  to: CitizenReportStatus
): boolean {
  const allowed = CITIZEN_REPORT_TRANSITIONS[from];
  return allowed.includes(to);
}

/**
 * Deterministic notification document ID guaranteeing idempotency across client & Worker handlers.
 */
export function getDeterministicNotificationId(
  type: NotificationType,
  dedupeKey: string,
  recipientId: string
): string {
  const raw = `${type}_${dedupeKey}_${recipientId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `notif_${raw}`.slice(0, 120);
}

/**
 * Builds a compact display snapshot for denormalized locality metadata.
 */
export function buildLocalitySnapshot(
  node: Pick<LocalitySeedNode, 'id' | 'name' | 'level' | 'ancestors'>,
  byId: ReadonlyMap<string, Pick<LocalitySeedNode, 'id' | 'name' | 'level'>>
): LocalitySnapshot {
  let talukaName: string | undefined;
  let districtName: string | undefined;
  let stateName: string | undefined;

  for (const ancestorId of node.ancestors) {
    const ancestor = byId.get(ancestorId);
    if (!ancestor) continue;
    if (ancestor.level === 'taluka') talukaName = ancestor.name;
    if (ancestor.level === 'district') districtName = ancestor.name;
    if (ancestor.level === 'state') stateName = ancestor.name;
  }

  return {
    id: node.id,
    name: node.name,
    level: node.level,
    ...(talukaName ? { talukaName } : {}),
    ...(districtName ? { districtName } : {}),
    ...(stateName ? { stateName } : {}),
  };
}

export function formatEpochToLocalDateInput(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatEpochToLocalTimeInput(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function isExpiredTimestamp(
  expiresAt: number | null | undefined,
  nowMs = Date.now()
): boolean {
  return (
    typeof expiresAt === 'number' &&
    Number.isFinite(expiresAt) &&
    expiresAt > 0 &&
    expiresAt <= nowMs
  );
}

/**
 * Resolves a local YYYY-MM-DD expiry date (and optional HH:mm time) to an epoch timestamp.
 * When no time is supplied, defaults to 23:59:59.999 local time so items remain visible
 * throughout the specified date and hide automatically once that date has passed.
 */
export function resolveExpiryTimestampFromDate(
  dateStr?: string | null,
  timeStr?: string | null
): number | null {
  const cleanDate = dateStr?.trim() ?? '';
  if (!cleanDate) return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanDate);
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  let hour = 23;
  let minute = 59;
  const cleanTime = timeStr?.trim() ?? '';
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(cleanTime);
  if (timeMatch) {
    hour = Math.min(23, Math.max(0, Number(timeMatch[1])));
    minute = Math.min(59, Math.max(0, Number(timeMatch[2])));
  }
  const dt = new Date(year, month - 1, day, hour, minute, 59, 999);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

const DATE_PICKER_CACHE = new Map<string, Date>();

/** Parses a YYYY-MM-DD string into a memoized local Date for Material Datepicker ngModel. */
export function toDatePickerValue(ymd: string | null | undefined): Date | null {
  const clean = (ymd ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return null;
  const cached = DATE_PICKER_CACHE.get(clean);
  if (cached) return cached;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  DATE_PICKER_CACHE.set(clean, dt);
  return dt;
}

/** Converts a Datepicker Date (or typed string) back to canonical YYYY-MM-DD. */
export function fromDatePickerValue(val: Date | string | null | undefined): string {
  if (!val) return '';
  if (typeof val === 'string') {
    const clean = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    const parsed = new Date(clean);
    if (Number.isNaN(parsed.getTime())) return '';
    val = parsed;
  }
  if (!(val instanceof Date) || Number.isNaN(val.getTime())) return '';
  const y = val.getFullYear();
  const m = String(val.getMonth() + 1).padStart(2, '0');
  const d = String(val.getDate()).padStart(2, '0');
  const ymd = `${y}-${m}-${d}`;
  DATE_PICKER_CACHE.set(ymd, new Date(y, val.getMonth(), val.getDate()));
  return ymd;
}

/** Extracts YYYY-MM-DD from a local YYYY-MM-DDTHH:mm string. */
export function extractDateFromLocalDateTime(localDateTime: string | null | undefined): string {
  const clean = (localDateTime ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(clean) ? clean.slice(0, 10) : '';
}

/** Extracts HH:mm from a local YYYY-MM-DDTHH:mm string (or fallback). */
export function extractTimeFromLocalDateTime(
  localDateTime: string | null | undefined,
  fallback = '09:00'
): string {
  const clean = (localDateTime ?? '').trim();
  const m = /^\d{4}-\d{2}-\d{2}[T ](\d{2}:\d{2})/.exec(clean);
  return m ? m[1] : fallback;
}

/** Combines a YYYY-MM-DD date and HH:mm time into YYYY-MM-DDTHH:mm (or empty if no date). */
export function combineDateAndTimeLocal(
  ymd: string | null | undefined,
  hhmm?: string | null,
  fallbackTime = '09:00'
): string {
  const cleanDate = (ymd ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return '';
  const cleanTime = /^\d{2}:\d{2}$/.test((hhmm ?? '').trim())
    ? (hhmm ?? '').trim()
    : fallbackTime;
  return `${cleanDate}T${cleanTime}`;
}

export function resolveEventTimestampFromDate(
  dateStr?: string | null,
  timeStr?: string | null,
  defaultHour = 9
): number | null {
  const cleanDate = dateStr?.trim() ?? '';
  if (!cleanDate) return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanDate);
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  let hour = Math.min(23, Math.max(0, defaultHour));
  let minute = 0;
  const cleanTime = timeStr?.trim() ?? '';
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(cleanTime);
  if (timeMatch) {
    hour = Math.min(23, Math.max(0, Number(timeMatch[1])));
    minute = Math.min(59, Math.max(0, Number(timeMatch[2])));
  }
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function inferEventCategoryFromText(text: string): EventCategory {
  const lower = text.toLowerCase();
  if (/\b(carnival|shigmo|sao joao|diwali|christmas|navratri|zatra|jatra|feast|festival|iffi|serendipity)\b/.test(lower)) {
    return 'festivals';
  }
  if (/\b(concert|music|jazz|dj|band|symphony|recital|tiatr|singing|live performance)\b/.test(lower)) {
    return 'music';
  }
  if (/\b(football|cricket|marathon|run|cycling|tournament|championship|match|regatta|sports|badminton|swim)\b/.test(lower)) {
    return 'sports';
  }
  if (/\b(workshop|training|bootcamp|hackathon|seminar|symposium|class|masterclass)\b/.test(lower)) {
    return 'workshops';
  }
  if (/\b(school|college|university|student|exam|science fair|lecture|education|literary|book fair)\b/.test(lower)) {
    return 'educational';
  }
  if (/\b(temple|church|chapel|mosque|parish|feast mass|novena|puja|aarti|procession|devotional)\b/.test(lower)) {
    return 'religious_social';
  }
  if (/\b(gram sabha|panchayat|municipal|town hall|citizen meeting|clean-?up|blood donation|health camp|vaccination camp)\b/.test(lower)) {
    return 'community_meetings';
  }
  return 'cultural';
}

export function getDeterministicPublisherEventId(articleId: string): string {
  const safe = articleId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return `pubevent_${safe || 'item'}`;
}

export function formatEventDescriptionWithSource(
  rawDescription: string,
  title: string,
  publisherName?: string | null
): string {
  let text = (rawDescription || title).trim();
  const cleanPub = publisherName?.trim();
  if (cleanPub && !text.toLowerCase().includes(cleanPub.toLowerCase())) {
    const suffix = `\n\nSource: ${cleanPub}`;
    if (text.length + suffix.length <= 2500) {
      text = `${text}${suffix}`;
    }
  }
  if (text.length < 5) {
    text = `${title.trim()} — Goa Connect Event`.trim();
  }
  if (text.length < 5) {
    text = text.padEnd(5, '.');
  }
  return text.slice(0, 2500);
}

function normalizeNullableHttpUrl(rawUrl?: string | null): string | null {
  const value = rawUrl?.trim() ?? '';
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value.slice(0, 1000) : null;
  } catch {
    return null;
  }
}

export function buildEventFromNewsInput(params: {
  eventId: string;
  title: string;
  description: string;
  category: EventCategory;
  startAt: number;
  endAt?: number | null;
  venue: string;
  localityNode: Pick<LocalitySeedNode, 'id' | 'name' | 'level' | 'ancestors'>;
  snapshot: LocalitySnapshot;
  coverUrl?: string | null;
  organizerId: string;
  organizerName: string;
  status?: EventItem['status'];
  rsvpCount?: number;
  createdAt?: number;
  nowMs?: number;
}): EventItem {
  const now = params.nowMs ?? Date.now();
  let cleanTitle = params.title.trim().slice(0, 140);
  if (cleanTitle.length < 3) {
    cleanTitle = `${cleanTitle || 'Goa'} Event`.slice(0, 140);
  }
  const cleanDesc = formatEventDescriptionWithSource(
    params.description,
    cleanTitle,
    params.organizerName
  );
  let cleanVenue = (params.venue || params.localityNode.name || 'Goa').trim().slice(0, 200);
  if (cleanVenue.length < 2) {
    cleanVenue = (params.localityNode.name || 'Goa').slice(0, 200);
  }
  let cleanOrgName = (params.organizerName || 'Goa Connect').trim().slice(0, 80);
  if (cleanOrgName.length < 2) {
    cleanOrgName = 'Goa Connect';
  }
  const ancestors = Array.from(
    new Set(
      (params.localityNode.ancestors.length > 0
        ? params.localityNode.ancestors
        : ['loc_in', 'loc_in_ga', params.localityNode.id]
      ).slice(0, 6)
    )
  );
  const startAt = Number.isFinite(params.startAt) && params.startAt > 0 ? params.startAt : now + 3600_000;
  const endAt =
    typeof params.endAt === 'number' && Number.isFinite(params.endAt) && params.endAt >= startAt
      ? params.endAt
      : null;

  return {
    id: params.eventId.slice(0, 120),
    title: cleanTitle,
    description: cleanDesc,
    category: params.category,
    startAt,
    endAt,
    venue: cleanVenue,
    localityId: params.localityNode.id,
    localityAncestors: ancestors,
    localitySnapshot: params.snapshot,
    coverUrl: normalizeNullableHttpUrl(params.coverUrl),
    organizerId: params.organizerId.slice(0, 128),
    organizerName: cleanOrgName,
    groupId: null,
    status: params.status ?? 'upcoming',
    rsvpCount: Math.max(0, Math.floor(params.rsvpCount ?? 0)),
    createdAt: params.createdAt ?? now,
    updatedAt: now,
  };
}

export function inferAlertSeverityFromText(text: string): AlertSeverity {
  const lower = text.toLowerCase();
  if (
    /\b(red alert|cyclone|evacuat|flood|landslide|curfew|emergency|wildfire|explosion|major accident)\b/.test(
      lower
    )
  ) {
    return 'emergency';
  }
  if (
    /\b(power outage|power cut|electricity|shutdown|water supply|road closed|diversion|orange alert|yellow alert|heavy rain|warning|alert|advisory|disruption|closure)\b/.test(
      lower
    )
  ) {
    return 'warning';
  }
  return 'advisory';
}

export function getDeterministicPublisherAlertId(articleId: string): string {
  const safe = articleId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return `pubalert_${safe || 'item'}`;
}

export function formatAlertBodyWithSource(
  rawBody: string,
  title: string,
  publisherName?: string | null
): string {
  let text = (rawBody || title).trim();
  const cleanPub = publisherName?.trim();
  if (cleanPub && !text.toLowerCase().includes(cleanPub.toLowerCase())) {
    const suffix = ` — Source: ${cleanPub}`;
    if (text.length + suffix.length <= 1000) {
      text = `${text}${suffix}`;
    }
  }
  if (text.length < 10) {
    text = `${title.trim()} (${cleanPub || 'Goa Connect Advisory'})`.trim();
  }
  if (text.length < 10) {
    text = text.padEnd(10, '.');
  }
  return text.slice(0, 1000);
}

export function buildLocalityAlertFromNewsInput(params: {
  alertId: string;
  title: string;
  body: string;
  publisherName?: string | null;
  severity: AlertSeverity;
  localityNode: Pick<LocalitySeedNode, 'id' | 'name' | 'level' | 'ancestors'>;
  snapshot: LocalitySnapshot;
  expiresAt: number | null;
  createdBy: string;
  nowMs?: number;
}): LocalityAlert {
  const now = params.nowMs ?? Date.now();
  let cleanTitle = params.title.trim().slice(0, 140);
  if (cleanTitle.length < 5) {
    cleanTitle = `${cleanTitle || 'Alert'} Advisory`.slice(0, 140);
  }
  const cleanBody = formatAlertBodyWithSource(params.body, cleanTitle, params.publisherName);
  const ancestors = Array.from(
    new Set(
      (params.localityNode.ancestors.length > 0
        ? params.localityNode.ancestors
        : ['loc_in', 'loc_in_ga', params.localityNode.id]
      ).slice(0, 6)
    )
  );
  return {
    id: params.alertId.slice(0, 120),
    localityId: params.localityNode.id,
    localityAncestors: ancestors,
    localitySnapshot: params.snapshot,
    title: cleanTitle,
    body: cleanBody,
    severity: params.severity,
    active: true,
    expiresAt: params.expiresAt,
    createdBy: params.createdBy,
    createdAt: now,
  };
}

export function sanitizeNewsDisplayText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const candidate =
      rec['rendered'] ??
      rec['#text'] ??
      rec['text'] ??
      rec['value'] ??
      rec['summary'] ??
      rec['title'];
    return candidate !== undefined ? sanitizeNewsDisplayText(candidate) : '';
  }
  const text = String(raw)
    .replace(/\[object Object\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}
