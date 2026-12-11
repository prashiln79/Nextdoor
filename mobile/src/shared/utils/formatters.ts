import {
  CITIZEN_REPORT_TRANSITIONS,
  type CitizenReportStatus,
  type NotificationType,
} from '../constants/enums';
import type { LocalitySeedNode } from '../constants/goaLocalitiesSeed';
import type { LocalitySnapshot } from '../types/models';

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
