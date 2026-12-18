import type { CmsPermission, CmsRole, UserRole } from '../constants/enums';

export const CMS_ROLE_LABELS: Record<CmsRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  editor_in_chief: 'Editor-in-Chief',
  news_editor: 'News Editor',
  content_editor: 'Content Editor',
  moderator: 'Moderator',
  source_manager: 'Source Manager',
  analyst: 'Analyst',
};

export const CMS_ROLE_DESCRIPTIONS: Record<CmsRole, string> = {
  super_admin: 'Full platform governance, role assignment, emergency override, and system settings.',
  admin: 'Operational administration, official notice publishing, localization, and staff management.',
  editor_in_chief: 'Senior editorial oversight, official notices, public alerts, corrections, and escalation.',
  news_editor: 'Reviews, verifies, and publishes publisher/editorial news stories and schedules.',
  content_editor: 'Drafts and edits editorial articles, guides, and events for approval.',
  moderator: 'Reviews community submissions, reported posts, and escalates sensitive content.',
  source_manager: 'Manages source registry, RSS/Atom integrations, and fetch health monitoring.',
  analyst: 'Read-only access to coverage metrics, performance analytics, and audit trails.',
};

export const CMS_ROLE_PERMISSIONS: Record<CmsRole, readonly CmsPermission[]> = {
  super_admin: [
    'view_dashboard',
    'view_analytics',
    'manage_sources',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'publish_official_notice',
    'publish_public_alert',
    'publish_community_post',
    'moderate_community',
    'escalate_sensitive',
    'manage_events',
    'manage_localities',
    'manage_distribution',
    'manage_roles',
    'manage_system_settings',
    'view_audit_logs',
  ],
  admin: [
    'view_dashboard',
    'view_analytics',
    'manage_sources',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'publish_official_notice',
    'publish_public_alert',
    'publish_community_post',
    'moderate_community',
    'escalate_sensitive',
    'manage_events',
    'manage_localities',
    'manage_distribution',
    'manage_roles',
    'manage_system_settings',
    'view_audit_logs',
  ],
  editor_in_chief: [
    'view_dashboard',
    'view_analytics',
    'manage_sources',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'publish_official_notice',
    'publish_public_alert',
    'publish_community_post',
    'moderate_community',
    'escalate_sensitive',
    'manage_events',
    'manage_distribution',
    'view_audit_logs',
  ],
  news_editor: [
    'view_dashboard',
    'view_analytics',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'manage_events',
    'manage_distribution',
  ],
  content_editor: [
    'view_dashboard',
    'create_editorial_content',
    'edit_content',
    'manage_events',
  ],
  moderator: [
    'view_dashboard',
    'moderate_community',
    'escalate_sensitive',
    'view_audit_logs',
  ],
  source_manager: [
    'view_dashboard',
    'manage_sources',
    'trigger_ingestion',
  ],
  analyst: [
    'view_dashboard',
    'view_analytics',
    'view_audit_logs',
  ],
};

/**
 * Resolves the effective granular CMS role from Firebase custom claims (`cmsRole` + legacy `role`).
 */
export function resolveEffectiveCmsRole(
  claimsRole: UserRole | null | undefined,
  explicitCmsRole?: CmsRole | null
): CmsRole | null {
  if (explicitCmsRole && explicitCmsRole in CMS_ROLE_PERMISSIONS) {
    return explicitCmsRole;
  }
  if (claimsRole === 'admin') return 'admin';
  if (claimsRole === 'moderator') return 'moderator';
  return null;
}

export function hasCmsPermission(
  cmsRole: CmsRole | null | undefined,
  permission: CmsPermission
): boolean {
  if (!cmsRole) return false;
  const perms = CMS_ROLE_PERMISSIONS[cmsRole];
  return Array.isArray(perms) && perms.includes(permission);
}

/**
 * Maps a granular CMS role to the backward-compatible Firebase `role` claim used by existing mobile/Firestore rules.
 */
export function mapCmsRoleToLegacyUserRole(cmsRole: CmsRole): UserRole {
  if (cmsRole === 'super_admin' || cmsRole === 'admin') {
    return 'admin';
  }
  return 'moderator';
}

export function canAssignCmsRole(actorRole: CmsRole | null | undefined, targetRole: CmsRole): boolean {
  if (!hasCmsPermission(actorRole, 'manage_roles')) return false;
  if (targetRole === 'super_admin' && actorRole !== 'super_admin') {
    return false;
  }
  return true;
}
