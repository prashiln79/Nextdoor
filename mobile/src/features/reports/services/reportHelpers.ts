import {
  CITIZEN_REPORT_TRANSITIONS,
  isValidCitizenReportTransition,
  type CitizenReport,
  type CitizenReportCategory,
  type CitizenReportStatus,
} from '../../../shared';

export const CITIZEN_REPORT_DISCLAIMER =
  'Submitting a report on Goa Connect shares this local issue with your community and moderators. It does NOT confirm official government receipt or automatic municipal action.';

export const CITIZEN_REPORT_CATEGORY_LABELS: Record<CitizenReportCategory, string> = {
  road_damage: 'Road Damage',
  water_supply: 'Water Supply',
  electricity: 'Electricity / Outage',
  garbage: 'Garbage Collection',
  streetlight: 'Streetlight Issue',
  traffic: 'Traffic Disruption',
  infrastructure: 'Public Infrastructure',
  environment: 'Environment Concern',
  public_safety: 'Public Safety Alert',
};

export interface CitizenReportStatusMeta {
  label: string;
  tone: 'brand' | 'warning' | 'success' | 'error' | 'neutral';
  description: string;
}

export const CITIZEN_REPORT_STATUS_META: Record<
  CitizenReportStatus,
  CitizenReportStatusMeta
> = {
  submitted: {
    label: 'Submitted',
    tone: 'neutral',
    description: 'Logged by a community member and awaiting moderator triage.',
  },
  under_review: {
    label: 'Under Review',
    tone: 'warning',
    description: 'Moderators are verifying locality details and media evidence.',
  },
  verified: {
    label: 'Verified',
    tone: 'brand',
    description: 'Confirmed by Goa Connect moderators as an active local issue.',
  },
  forwarded_to_authority: {
    label: 'Forwarded to Authority',
    tone: 'brand',
    description: 'Shared with local civic or panchayat representatives for follow-up.',
  },
  action_taken: {
    label: 'Action Taken',
    tone: 'warning',
    description: 'On-ground repair or intervention has been initiated.',
  },
  resolved: {
    label: 'Resolved',
    tone: 'success',
    description: 'Marked resolved following community or authority confirmation.',
  },
  rejected: {
    label: 'Rejected',
    tone: 'error',
    description: 'Closed because it duplicated another report or violated guidelines.',
  },
};

export const CITIZEN_REPORT_LIFECYCLE_ORDER: readonly CitizenReportStatus[] = [
  'submitted',
  'under_review',
  'verified',
  'forwarded_to_authority',
  'action_taken',
  'resolved',
];

export function canTransitionCitizenReportStatus(
  from: CitizenReportStatus,
  to: CitizenReportStatus
): boolean {
  return isValidCitizenReportTransition(from, to);
}

export function getAllowedNextCitizenReportStatuses(
  current: CitizenReportStatus
): readonly CitizenReportStatus[] {
  return CITIZEN_REPORT_TRANSITIONS[current] ?? [];
}

export function parseOptionalCoordinates(
  includeCoords: boolean,
  latText: string,
  lngText: string
): { lat: number; lng: number } | null {
  if (!includeCoords) return null;
  const lat = Number.parseFloat(latText.trim());
  const lng = Number.parseFloat(lngText.trim());
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error('Enter valid decimal latitude and longitude coordinates, or turn off map pin.');
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error('Coordinates must be within valid latitude (-90..90) and longitude (-180..180).');
  }
  return { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) };
}

export function formatReportShareText(report: CitizenReport): string {
  const statusLabel = CITIZEN_REPORT_STATUS_META[report.status].label;
  return `${report.title} (${statusLabel})\nLocality: ${report.localitySnapshot.name}\nCategory: ${CITIZEN_REPORT_CATEGORY_LABELS[report.category]}\n\n${report.description}\n\nShared via Goa Connect`;
}
