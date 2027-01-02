import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import {
  deleteDoc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { FirebaseService } from '../firebase/firebase.service';
import { WebCacheActions } from '../../web/store/web-cache.actions';
import { adminCollection, adminDoc } from '../firebase/firestore-paths';
import {
  ALLOWED_CMS_WORKFLOW_TRANSITIONS,
  addCmsAuditLogToBatch,
  assertSafeExternalHttpUrl,
  buildAiEditorialSuggestionLocal,
  buildCmsEventSeriesDedupeKeys,
  buildCmsEventSeriesRecordLocal,
  buildLocalFavBusinessProfileLocal,
  buildSeededMarketplaceListingLocal,
  buildMobileAlertProjectionLocal,
  buildMobileNewsProjectionLocal,
  buildMobilePostProjectionLocal,
  buildStoryClustersLocal,
  findDuplicateMatch,
  hasCmsPermission,
  randomShortId,
  requiredPermissionForTransitionLocal,
  requireStaffContext,
  sanitizeCmsContentInputLocal,
  type CmsContentDoc,
} from './admin-firestore-helpers';
import {
  buildDefaultCmsCategories,
  GOA_ANNUAL_FESTIVALS_SEED,
  SUPPORTED_CMS_LANGUAGES,
  VERIFIED_GOA_SOURCE_SEED_LIST,
} from './cms-seed-constants';
import {
  formatPhase5PartialSyncError,
  hasPhase5PartialSyncFailure,
  runPhase5BulkSync,
} from './phase5-bulk-sync.helper';
import {
  CMS_ROLE_DESCRIPTIONS,
  CMS_ROLE_LABELS,
  CMS_ROLE_PERMISSIONS,
  GOA_LOCALITIES_SEED,
  computeDefaultListingExpiry,
  mapCmsRoleToLegacyUserRole,
  type BusinessProfile,
  type CmsAdminUserRecord,
  type CmsAuditLogRecord,
  type CmsCategoryRecord,
  type CmsContentType,
  type CmsRole,
  type CmsRoleDefinition,
  type CmsSourceRegistryRecord,
  type CmsWorkflowState,
  type Locality,
  type LocationAliasRecord,
  type MarketplaceListing,
  type MediaAttachment,
  type SupportedLanguage,
} from '../../shared';

@Injectable({ providedIn: 'root' })
export class CmsFoundationService {
  private readonly fb = inject(FirebaseService);
  private readonly store = inject(Store, { optional: true });

  async fetchRolesAndLanguages(): Promise<{
    roles: CmsRoleDefinition[];
    languages: Array<{ code: string; label: string; nativeLabel: string; active: boolean }>;
  }> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const roles = (Object.keys(CMS_ROLE_PERMISSIONS) as CmsRole[]).map((roleId) => ({
      id: roleId,
      label: CMS_ROLE_LABELS[roleId],
      description: CMS_ROLE_DESCRIPTIONS[roleId],
      permissions: [...CMS_ROLE_PERMISSIONS[roleId]],
      legacyClaimRole: mapCmsRoleToLegacyUserRole(roleId),
      updatedAt: 0,
    }));
    return {
      roles,
      languages: SUPPORTED_CMS_LANGUAGES.map((l) => ({ ...l })),
    };
  }

  async bootstrapPhase1(): Promise<{
    ok: boolean;
    rolesCount: number;
    categoriesCount: number;
    sourcesSeeded: number;
  }> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_system_settings' });
    const now = Date.now();
    const roleIds = Object.keys(CMS_ROLE_PERMISSIONS) as CmsRole[];
    const categories = buildDefaultCmsCategories(now);

    const [catSnaps, sourceSnaps] = await Promise.all([
      Promise.all(
        categories.map((cat) => getDoc(adminDoc(this.fb.db, 'cmsContentCategories', cat.id)))
      ),
      Promise.all(
        VERIFIED_GOA_SOURCE_SEED_LIST.map((src) =>
          getDoc(adminDoc(this.fb.db, 'cmsSources', src.id))
        )
      ),
    ]);

    const ops: Array<(batch: WriteBatch) => void> = [];
    for (const roleId of roleIds) {
      ops.push((batch) =>
        batch.set(adminDoc(this.fb.db, 'cmsRoles', roleId), {
          id: roleId,
          label: CMS_ROLE_LABELS[roleId],
          description: CMS_ROLE_DESCRIPTIONS[roleId],
          permissions: [...CMS_ROLE_PERMISSIONS[roleId]],
          legacyClaimRole: mapCmsRoleToLegacyUserRole(roleId),
          updatedAt: now,
        })
      );
    }

    categories.forEach((cat, idx) => {
      if (!catSnaps[idx]?.exists()) {
        ops.push((batch) =>
          batch.set(adminDoc(this.fb.db, 'cmsContentCategories', cat.id), cat)
        );
      }
    });

    let sourcesSeeded = 0;
    VERIFIED_GOA_SOURCE_SEED_LIST.forEach((src, idx) => {
      if (!sourceSnaps[idx]?.exists()) {
        sourcesSeeded += 1;
        ops.push((batch) =>
          batch.set(adminDoc(this.fb.db, 'cmsSources', src.id), {
            ...src,
            createdBy: staff.uid,
            createdAt: now,
            updatedAt: now,
          })
        );
      }
    });

    ops.push((batch) =>
      addCmsAuditLogToBatch(batch, this.fb.db, {
        actorUid: staff.uid,
        actorCmsRole: staff.cmsRole,
        action: 'cms_phase1_bootstrapped',
        targetCollection: 'cmsRoles',
        targetId: 'global',
        summary: `Seeded ${roleIds.length} roles, ${categories.length} categories, ${sourcesSeeded} Goa sources`,
        nowMs: now,
      })
    );

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(this.fb.db);
      for (const op of ops.slice(i, i + 400)) {
        op(batch);
      }
      await batch.commit();
    }

    return {
      ok: true,
      rolesCount: roleIds.length,
      categoriesCount: categories.length,
      sourcesSeeded,
    };
  }

  async fetchStaffMembers(): Promise<CmsAdminUserRecord[]> {
    const staff = await requireStaffContext(this.fb);
    if (
      !hasCmsPermission(staff.cmsRole, 'manage_roles') &&
      !hasCmsPermission(staff.cmsRole, 'view_audit_logs')
    ) {
      throw new Error('Insufficient permissions to inspect CMS staff.');
    }
    const snap = await getDocs(query(adminCollection(this.fb.db, 'cmsAdminUsers'), limit(200)));
    return snap.docs.map((d) => d.data() as CmsAdminUserRecord);
  }

  async assignStaffRole(payload: {
    uid: string;
    email?: string | null;
    displayName: string;
    cmsRole: CmsRole;
    assignedLocalityIds: string[];
    isActive: boolean;
  }): Promise<{ staff: CmsAdminUserRecord; claimsSynced: boolean }> {
    return this.fb.callWorker('/v1/admin/cms/staff/assign', payload, 'POST');
  }

  async fetchCategories(): Promise<CmsCategoryRecord[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsContentCategories'), limit(100))
    );
    const existing = snap.docs.map((d) => d.data() as CmsCategoryRecord);
    const items =
      existing.length > 0
        ? existing
        : (buildDefaultCmsCategories() as unknown as CmsCategoryRecord[]);
    return items.sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  }

  async saveCategory(payload: Partial<CmsCategoryRecord>): Promise<CmsCategoryRecord> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_system_settings' });
    const name = payload.name?.trim();
    if (!name || name.length < 2) {
      throw new Error('Category name is required.');
    }
    const slug = (
      payload.slug?.trim() ||
      name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    ).slice(0, 64);
    const id = payload.id?.trim() || `cat_${slug.replace(/-/g, '_')}`;
    const now = Date.now();
    const record: CmsCategoryRecord = {
      id,
      slug,
      name,
      localizedNames: payload.localizedNames ?? {},
      contentTypes:
        Array.isArray(payload.contentTypes) && payload.contentTypes.length > 0
          ? payload.contentTypes
          : ['editorial_original', 'publisher_news'],
      mappedFeedCategory: payload.mappedFeedCategory ?? 'local_news',
      requiresHumanVerification: Boolean(payload.requiresHumanVerification),
      sortOrder: Number(payload.sortOrder ?? 50),
      isActive: payload.isActive !== false,
      updatedAt: now,
    };
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsContentCategories', id), record);
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_category_saved',
      targetCollection: 'cmsContentCategories',
      targetId: id,
      summary: `${record.name} (verify=${record.requiresHumanVerification})`,
      nowMs: now,
    });
    await batch.commit();
    return record;
  }

  async fetchLocationAliases(): Promise<LocationAliasRecord[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsLocationAliases'), limit(300))
    );
    return snap.docs.map((d) => d.data() as LocationAliasRecord);
  }

  async upsertLocationNode(payload: Partial<Locality> & { id: string; name: string }): Promise<Locality> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_localities' });
    const id = payload.id.trim();
    const name = payload.name.trim();
    if (!id || !name) {
      throw new Error('Location id and name are required.');
    }
    const now = Date.now();
    const existingSnap = await getDoc(adminDoc(this.fb.db, 'localities', id)).catch(() => null);
    const existing = existingSnap?.exists() ? (existingSnap.data() as Locality) : null;
    const saved = {
      ...(existing ?? {}),
      ...payload,
      id,
      name,
      boundaryVersion: Number(payload.boundaryVersion ?? existing?.boundaryVersion ?? 1),
      updatedAt: now,
      createdAt: Number(existing?.createdAt ?? now),
    } as Locality;
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'localities', id), saved);
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_location_saved',
      targetCollection: 'localities',
      targetId: id,
      summary: `${name} (${String(payload.entityType ?? payload.level ?? 'location')})`,
      nowMs: now,
    });
    await batch.commit();
    return saved;
  }

  async addLocationAlias(
    locationId: string,
    payload: {
      alias: string;
      language: SupportedLanguage;
      aliasType: LocationAliasRecord['aliasType'];
    }
  ): Promise<LocationAliasRecord> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_localities' });
    const aliasText = payload.alias.trim();
    if (aliasText.length < 2) {
      throw new Error('Alias text is required.');
    }
    const now = Date.now();
    const id = `loc_alias_${now}_${randomShortId()}`;
    const record: LocationAliasRecord = {
      id,
      locationId,
      alias: aliasText,
      language: payload.language ?? 'en',
      aliasType: payload.aliasType ?? 'traditional_name',
      createdBy: staff.uid,
      createdAt: now,
    };
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsLocationAliases', id), record);
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_location_alias_added',
      targetCollection: 'cmsLocationAliases',
      targetId: id,
      summary: `${locationId} += "${aliasText}" (${record.language})`,
      nowMs: now,
    });
    await batch.commit();
    return record;
  }

  async fetchCmsSources(): Promise<CmsSourceRegistryRecord[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDocs(query(adminCollection(this.fb.db, 'cmsSources'), limit(200)));
    const items = snap.docs.map((d) => d.data() as CmsSourceRegistryRecord);
    if (items.length > 0) return items;
    return VERIFIED_GOA_SOURCE_SEED_LIST.map((src) => ({
      ...src,
      languages: [...src.languages] as SupportedLanguage[],
      localityIds: [...src.localityIds],
      categoryIds: [...src.categoryIds],
      createdBy: 'system',
      createdAt: 0,
      updatedAt: 0,
    })) as CmsSourceRegistryRecord[];
  }

  async fetchCmsAuditLogs(): Promise<CmsAuditLogRecord[]> {
    await requireStaffContext(this.fb, { permission: 'view_audit_logs' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsAuditLogs'), orderBy('createdAt', 'desc'), limit(150))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'cmsAuditLogs'), limit(150))));
    return snap.docs
      .map((d) => d.data() as CmsAuditLogRecord)
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  // ── Phase 2 Content Studio & Editorial Workflow ─────────────────────────

  async fetchContentList(filters?: {
    contentType?: string;
    workflowState?: string;
    localityId?: string;
    search?: string;
  }): Promise<Record<string, unknown>[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    let items: CmsContentDoc[] = [];
    try {
      const qs = new URLSearchParams({ limit: '500' });
      if (filters?.workflowState) qs.set('workflowState', filters.workflowState);
      if (filters?.contentType) qs.set('contentType', filters.contentType);
      const res = await this.fb.callWorker<{ source: string; count: number; items: CmsContentDoc[] }>(
        `/v1/admin/phase5/d1/cms-content?${qs.toString()}`,
        undefined,
        'GET'
      );
      if (Array.isArray(res?.items) && res.items.length > 0) {
        items = res.items;
      }
    } catch (err) {
      console.warn('[d1-read] fetchContentList D1 read failed, falling back to Firestore:', err);
    }
    if (items.length === 0) {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'cmsContent'), orderBy('updatedAt', 'desc'), limit(500))
      ).catch(() => getDocs(query(adminCollection(this.fb.db, 'cmsContent'), limit(500))));
      items = snap.docs.map((d) => d.data() as unknown as CmsContentDoc);
    }
    if (filters?.contentType) {
      items = items.filter((i) => i.contentType === filters.contentType);
    }
    if (filters?.workflowState) {
      items = items.filter((i) => i.workflowState === filters.workflowState);
    }
    if (filters?.localityId) {
      const targetLoc = filters.localityId;
      items = items.filter(
        (i) => i.primaryLocalityId === targetLoc || (i.localityIds ?? []).includes(targetLoc)
      );
    }
    if (filters?.search?.trim()) {
      const term = filters.search.trim().toLowerCase();
      items = items.filter(
        (i) =>
          (i.title ?? '').toLowerCase().includes(term) ||
          (i.summary ?? '').toLowerCase().includes(term) ||
          (i.sourceAttribution ?? '').toLowerCase().includes(term)
      );
    }
    items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return items.slice(0, 500) as unknown as Record<string, unknown>[];
  }

  async fetchContentItem(id: string): Promise<Record<string, unknown>> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDoc(adminDoc(this.fb.db, 'cmsContent', id));
    if (!snap.exists()) {
      throw new Error(`Content "${id}" not found.`);
    }
    return snap.data() as Record<string, unknown>;
  }

  async saveContentDraft(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const rawId = typeof payload['id'] === 'string' && payload['id'].trim() ? payload['id'].trim() : null;
    const existingSnap = rawId ? await getDoc(adminDoc(this.fb.db, 'cmsContent', rawId)) : null;
    const existing = existingSnap?.exists() ? (existingSnap.data() as CmsContentDoc) : null;

    const staff = await requireStaffContext(this.fb, {
      permission: existing ? 'edit_content' : 'create_editorial_content',
    });

    const nextDoc = sanitizeCmsContentInputLocal({
      input: payload as Partial<CmsContentDoc>,
      existing,
      uid: staff.uid,
    });
    const versionId = `${nextDoc.id}_v${nextDoc.currentVersion}`;
    const changeNote =
      typeof payload['changeNote'] === 'string' && payload['changeNote'].trim()
        ? payload['changeNote'].trim()
        : existing
          ? 'Updated draft'
          : 'Created draft';

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsContent', nextDoc.id), nextDoc);
    batch.set(adminDoc(this.fb.db, 'cmsContentVersions', versionId), {
      id: versionId,
      contentId: nextDoc.id,
      version: nextDoc.currentVersion,
      workflowState: nextDoc.workflowState,
      title: nextDoc.title,
      summary: nextDoc.summary,
      body: nextDoc.body,
      localityIds: nextDoc.localityIds,
      templateFields: nextDoc.templateFields,
      editedBy: staff.uid,
      editedByRole: staff.cmsRole,
      changeNote,
      createdAt: nextDoc.updatedAt,
    });
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: existing ? 'cms_content_updated' : 'cms_content_created',
      targetCollection: 'cmsContent',
      targetId: nextDoc.id,
      summary: `${nextDoc.contentType} v${nextDoc.currentVersion}: ${nextDoc.title}`,
      nowMs: nextDoc.updatedAt,
    });
    await batch.commit();
    await this.syncPhase5ToD1('cms_content', nextDoc as unknown as Record<string, unknown>);
    return nextDoc as unknown as Record<string, unknown>;
  }

  async transitionContent(
    id: string,
    payload: {
      targetState: string;
      verifyNow?: boolean;
      scheduledAt?: number | null;
      note?: string;
    }
  ): Promise<Record<string, unknown>> {
    const snap = await getDoc(adminDoc(this.fb.db, 'cmsContent', id));
    if (!snap.exists()) {
      throw new Error(`Content "${id}" not found.`);
    }
    const existing = snap.data() as CmsContentDoc;
    const targetState = payload.targetState as CmsWorkflowState;
    const allowed = ALLOWED_CMS_WORKFLOW_TRANSITIONS[existing.workflowState] ?? [];
    if (!allowed.includes(targetState)) {
      throw new Error(
        `Invalid editorial transition from "${existing.workflowState}" to "${targetState}".`
      );
    }

    const requiredPerm = requiredPermissionForTransitionLocal(
      existing.contentType as CmsContentType,
      targetState
    );
    const staff = await requireStaffContext(this.fb, { permission: requiredPerm });

    const needsVerification =
      existing.requiresHumanVerification ||
      existing.contentType === 'official_notice' ||
      existing.contentType === 'public_alert' ||
      existing.contentType === 'service_update';
    const isVerifiedAlready = Boolean(existing.verifiedBy && existing.verifiedAt);
    const willBeVerified = isVerifiedAlready || Boolean(payload.verifyNow);
    if (
      (targetState === 'published' || targetState === 'scheduled') &&
      needsVerification &&
      !willBeVerified
    ) {
      throw new Error(
        'Official notices and public alerts require human verification before publishing or scheduling.'
      );
    }

    const now = Date.now();
    const nextVersion = existing.currentVersion + 1;
    const updated: CmsContentDoc = {
      ...existing,
      workflowState: targetState,
      verifiedBy: willBeVerified ? existing.verifiedBy ?? staff.uid : null,
      verifiedAt: willBeVerified ? existing.verifiedAt ?? now : null,
      scheduledAt:
        targetState === 'scheduled'
          ? payload.scheduledAt ?? existing.scheduledAt ?? now + 3600_000
          : existing.scheduledAt,
      publishedAt: targetState === 'published' ? now : existing.publishedAt,
      currentVersion: nextVersion,
      updatedBy: staff.uid,
      updatedAt: now,
    };

    const versionId = `${id}_v${nextVersion}`;
    const pubHistId = `pubhist_${now}_${randomShortId()}`;
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsContent', id), updated);
    batch.set(adminDoc(this.fb.db, 'cmsContentVersions', versionId), {
      id: versionId,
      contentId: id,
      version: nextVersion,
      workflowState: updated.workflowState,
      title: updated.title,
      summary: updated.summary,
      body: updated.body,
      localityIds: updated.localityIds,
      templateFields: updated.templateFields,
      editedBy: staff.uid,
      editedByRole: staff.cmsRole,
      changeNote: payload.note?.trim() || `Transition -> ${targetState}`,
      createdAt: now,
    });
    batch.set(adminDoc(this.fb.db, 'cmsPublicationHistory', pubHistId), {
      id: pubHistId,
      contentId: id,
      fromState: existing.workflowState,
      toState: targetState,
      actorUid: staff.uid,
      actorRole: staff.cmsRole,
      note: payload.note?.trim() || '',
      createdAt: now,
    });

    let postProjToSync: Record<string, unknown> | null = null;
    if (
      targetState === 'published' ||
      existing.workflowState === 'published' ||
      targetState === 'archived' ||
      targetState === 'expired'
    ) {
      if (updated.contentType === 'public_alert') {
        const alertProj = buildMobileAlertProjectionLocal(updated, now);
        batch.set(adminDoc(this.fb.db, 'localityAlerts', String(alertProj['id'])), alertProj);
      } else {
        if (
          updated.contentType === 'news' ||
          updated.contentType === 'publisher_news' ||
          updated.contentType === 'official_notice' ||
          updated.contentType === 'service_update' ||
          updated.contentType === 'sponsored_content'
        ) {
          const newsProj = buildMobileNewsProjectionLocal(updated, now);
          batch.set(adminDoc(this.fb.db, 'news', String(newsProj['id'])), newsProj);
        }
        if (
          updated.contentType === 'community_update' ||
          updated.contentType === 'local_guide' ||
          updated.contentType === 'guide' ||
          updated.contentType === 'editorial_original' ||
          updated.contentType === 'official_notice' ||
          updated.contentType === 'service_update' ||
          updated.contentType === 'event'
        ) {
          postProjToSync = buildMobilePostProjectionLocal(updated, now);
        }
      }
    }

    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: `cms_content_${targetState}`,
      targetCollection: 'cmsContent',
      targetId: id,
      summary: `${existing.workflowState} -> ${targetState}: ${updated.title}`,
      nowMs: now,
    });

    await batch.commit();
    await this.syncPhase5ToD1('cms_content', updated as unknown as Record<string, unknown>);
    let syncWarning: string | undefined;
    if (postProjToSync) {
      try {
        const postRef = adminDoc(this.fb.db, 'posts', String(postProjToSync['id']));
        const existingPost = await getDoc(postRef);
        if (existingPost.exists()) {
          await updateDoc(postRef, {
            moderationStatus: targetState === 'published' ? 'active' : 'hidden',
            ...(targetState === 'published' ? { createdAt: now } : {}),
            updatedAt: now,
          });
        } else if (targetState === 'published') {
          await setDoc(postRef, postProjToSync);
        }
      } catch (err) {
        syncWarning = `Posts projection skipped: ${err instanceof Error ? err.message : 'schema/permission restriction'}`;
        console.warn('[cms] posts projection failed', id, err);
      }
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return {
      ...(updated as unknown as Record<string, unknown>),
      ...(syncWarning ? { syncWarning } : {}),
    };
  }

  /**
   * Re-projects an already-published CMS item into `news` / `localityAlerts` / `posts`
   * with a fresh `publishedAt` / `sourcePublishedAt` timestamp so it surfaces immediately on feeds.
   */
  async republishContentToFeed(id: string): Promise<{ ok: boolean; syncWarning?: string }> {
    const snap = await getDoc(adminDoc(this.fb.db, 'cmsContent', id));
    if (!snap.exists()) {
      throw new Error(`Content "${id}" not found.`);
    }
    const existing = snap.data() as CmsContentDoc;
    const requiredPerm = requiredPermissionForTransitionLocal(
      existing.contentType as CmsContentType,
      'published'
    );
    const staff = await requireStaffContext(this.fb, { permission: requiredPerm });
    const now = Date.now();
    const updated: CmsContentDoc = {
      ...existing,
      workflowState: 'published',
      publishedAt: now,
      verifiedBy: existing.verifiedBy ?? staff.uid,
      verifiedAt: existing.verifiedAt ?? now,
      updatedBy: staff.uid,
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsContent', id), updated);
    let postProjToSync: Record<string, unknown> | null = null;
    if (updated.contentType === 'public_alert') {
      const alertProj = buildMobileAlertProjectionLocal(updated, now);
      batch.set(adminDoc(this.fb.db, 'localityAlerts', String(alertProj['id'])), alertProj);
    } else {
      if (
        updated.contentType === 'news' ||
        updated.contentType === 'publisher_news' ||
        updated.contentType === 'official_notice' ||
        updated.contentType === 'service_update' ||
        updated.contentType === 'sponsored_content'
      ) {
        const newsProj = buildMobileNewsProjectionLocal(updated, now);
        batch.set(adminDoc(this.fb.db, 'news', String(newsProj['id'])), newsProj);
      }
      if (
        updated.contentType === 'community_update' ||
        updated.contentType === 'local_guide' ||
        updated.contentType === 'guide' ||
        updated.contentType === 'editorial_original' ||
        updated.contentType === 'official_notice' ||
        updated.contentType === 'service_update' ||
        updated.contentType === 'event'
      ) {
        postProjToSync = buildMobilePostProjectionLocal(updated, now);
      }
    }
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_content_republished_to_feed',
      targetCollection: 'cmsContent',
      targetId: id,
      summary: `Republished to live feeds: ${updated.title}`,
      nowMs: now,
    });
    await batch.commit();
    await this.syncPhase5ToD1('cms_content', updated as unknown as Record<string, unknown>);

    let syncWarning: string | undefined;
    if (postProjToSync) {
      try {
        const postRef = adminDoc(this.fb.db, 'posts', String(postProjToSync['id']));
        const existingPost = await getDoc(postRef);
        if (existingPost.exists()) {
          await updateDoc(postRef, {
            moderationStatus: 'active',
            createdAt: now,
            updatedAt: now,
          });
        } else {
          await setDoc(postRef, postProjToSync);
        }
      } catch (err) {
        syncWarning = `Posts projection skipped: ${err instanceof Error ? err.message : 'schema/permission restriction'}`;
        console.warn('[cms] republish posts projection failed', id, err);
      }
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return { ok: true, ...(syncWarning ? { syncWarning } : {}) };
  }

  async fetchContentVersions(id: string): Promise<Record<string, unknown>[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsContentVersions'), where('contentId', '==', id), limit(100))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'cmsContentVersions'), limit(250))));
    return snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .filter((v) => v['contentId'] === id)
      .sort((a, b) => Number(b['version'] ?? 0) - Number(a['version'] ?? 0));
  }

  // ── Phase 3-6: Clusters, Events, Contributors, Moderation, Analytics & AI ──

  async fetchClusters(): Promise<Record<string, unknown>[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsStoryClusters'), orderBy('sourceCount', 'desc'), limit(100))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'cmsStoryClusters'), limit(100))));
    return snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .sort((a, b) => Number(b['sourceCount'] ?? 1) - Number(a['sourceCount'] ?? 1));
  }

  async rebuildClusters(): Promise<{ count: number }> {
    const staff = await requireStaffContext(this.fb, { permission: 'approve_news_content' });
    let rawItems: Record<string, unknown>[] = [];
    try {
      const res = await this.fb.callWorker<{ source: string; count: number; items: Record<string, unknown>[] }>(
        '/v1/admin/news/d1/articles?limit=200',
        undefined,
        'GET'
      );
      if (Array.isArray(res?.items) && res.items.length > 0) {
        rawItems = res.items;
      }
    } catch (err) {
      console.warn('[d1-read] rebuildClusters D1 read failed, falling back to Firestore:', err);
    }
    if (rawItems.length === 0) {
      const snap = await getDocs(query(adminCollection(this.fb.db, 'newsArticles'), limit(200)));
      rawItems = snap.docs.map((d) => d.data() as Record<string, unknown>);
    }
    const candidates = rawItems
      .filter((a) => typeof a['id'] === 'string' && typeof a['title'] === 'string')
      .map((a) => ({
        id: String(a['id']),
        title: String(a['title']),
        localityIds: Array.isArray(a['localityIds']) ? (a['localityIds'] as string[]) : ['loc_in_ga'],
        publishedAt: Number(a['originalPublishedAt'] ?? a['importedAt'] ?? Date.now()),
      }));

    const clusters = buildStoryClustersLocal(candidates);
    const batch = writeBatch(this.fb.db);
    for (const cluster of clusters.slice(0, 60)) {
      batch.set(adminDoc(this.fb.db, 'cmsStoryClusters', cluster.id), cluster);
    }
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_clusters_rebuilt',
      targetCollection: 'cmsStoryClusters',
      targetId: 'batch',
      summary: `Built ${clusters.length} story clusters from ${candidates.length} articles`,
    });
    await batch.commit();
    return { count: clusters.length };
  }

  async fetchEvents(): Promise<{
    series: Record<string, unknown>[];
    occurrences: Record<string, unknown>[];
  }> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    try {
      const res = await this.fb.callWorker<{
        source: string;
        series: Record<string, unknown>[];
        occurrences: Record<string, unknown>[];
      }>('/v1/admin/phase5/d1/events?limit=500', undefined, 'GET');
      if (Array.isArray(res?.series) && (res.series.length > 0 || (res.occurrences?.length ?? 0) > 0)) {
        return {
          series: res.series,
          occurrences: res.occurrences ?? [],
        };
      }
    } catch (err) {
      console.warn('[d1-read] fetchEvents D1 read failed, falling back to Firestore:', err);
    }
    const [seriesSnap, occSnap] = await Promise.all([
      getDocs(query(adminCollection(this.fb.db, 'cmsEvents'), limit(150))),
      getDocs(query(adminCollection(this.fb.db, 'cmsEventOccurrences'), limit(200))),
    ]);
    return {
      series: seriesSnap.docs.map((d) => d.data() as Record<string, unknown>),
      occurrences: occSnap.docs.map((d) => d.data() as Record<string, unknown>),
    };
  }

  async seedGoaFestivals(): Promise<{ seeded: number }> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_events' });
    const now = Date.now();
    const year = new Date(now).getUTCFullYear();
    const existingOccSnaps = await Promise.all(
      GOA_ANNUAL_FESTIVALS_SEED.map((evt) =>
        getDoc(adminDoc(this.fb.db, 'cmsEventOccurrences', `${evt.id}_${year}`))
      )
    );
    const batch = writeBatch(this.fb.db);
    const seededEvents: Record<string, unknown>[] = [];
    const seededOccurrences: Record<string, unknown>[] = [];
    GOA_ANNUAL_FESTIVALS_SEED.forEach((evt, idx) => {
      const eventRecord: Record<string, unknown> = {
        ...evt,
        localityIds: [...evt.localityIds],
        createdBy: staff.uid,
        updatedAt: now,
      };
      batch.set(adminDoc(this.fb.db, 'cmsEvents', evt.id), eventRecord);
      seededEvents.push(eventRecord);
      if (!existingOccSnaps[idx]?.exists()) {
        const occId = `${evt.id}_${year}`;
        const occRecord: Record<string, unknown> = {
          id: occId,
          eventId: evt.id,
          eventName: evt.name,
          year,
          month: evt.typicalMonth,
          localityIds: [...evt.localityIds],
          confirmationStatus: evt.defaultConfirmationStatus,
          startDateIso: `${year}-${String(evt.typicalMonth).padStart(2, '0')}-01`,
          updatedAt: now,
        };
        batch.set(adminDoc(this.fb.db, 'cmsEventOccurrences', occId), occRecord);
        seededOccurrences.push(occRecord);
      }
    });
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_goa_festivals_seeded',
      targetCollection: 'cmsEvents',
      targetId: String(year),
      summary: `Seeded ${GOA_ANNUAL_FESTIVALS_SEED.length} recurring Goa festival series`,
      nowMs: now,
    });
    await batch.commit();
    const syncResult = await runPhase5BulkSync(
      (path, body, method) => this.fb.callWorker(path, body, method),
      [
        { type: 'cms_event', records: seededEvents },
        { type: 'cms_occurrence', records: seededOccurrences },
      ],
      { rebuildSnapshot: 'events' }
    );
    if (hasPhase5PartialSyncFailure(syncResult)) {
      throw formatPhase5PartialSyncError(
        syncResult,
        `Goa festivals seed (${seededEvents.length} event(s), ${seededOccurrences.length} occurrence(s))`
      );
    }
    return { seeded: GOA_ANNUAL_FESTIVALS_SEED.length };
  }

  async uploadCmsImageToR2(
    file: File,
    scope: 'event_image' | 'news_image' | 'business_image' | 'marketplace_image',
    entityId: string
  ): Promise<string> {
    await requireStaffContext(this.fb, {
      permission:
        scope === 'event_image'
          ? 'manage_events'
          : scope === 'business_image' || scope === 'marketplace_image'
            ? 'moderate_community'
            : 'edit_content',
    });
    const allowedMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const mimeType = file.type.toLowerCase();
    if (!allowedMime.includes(mimeType)) {
      throw new Error('Only JPG, PNG, and WEBP images are supported.');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('Image size must be 10 MB or smaller.');
    }
    const safeEntityId = entityId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'cms_media';
    const presign = await this.fb.callWorker<{
      uploadUrl: string;
      publicUrl: string | null;
      requiredHeaders: Record<string, string>;
    }>(
      '/v1/media/presign-upload',
      {
        scope,
        entityId: safeEntityId,
        mimeType,
        fileSize: file.size,
      },
      'POST'
    );
    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Image upload failed (${putRes.status}).`);
    }
    if (!presign.publicUrl) {
      throw new Error('Uploaded image did not return a public CDN URL.');
    }
    return presign.publicUrl;
  }

  async uploadCmsMediaAttachmentToR2(
    file: File,
    scope: 'business_image' | 'marketplace_image',
    entityId: string
  ): Promise<MediaAttachment> {
    await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const allowedMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    const mimeType = file.type.toLowerCase();
    if (!allowedMime.includes(mimeType)) {
      throw new Error('Only JPG, PNG, and WEBP images are supported.');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('Image size must be 10 MB or smaller.');
    }
    const safeEntityId = entityId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'cms_media';
    const presign = await this.fb.callWorker<{
      mediaId: string;
      objectKey: string;
      uploadUrl: string;
      publicUrl: string | null;
      requiredHeaders: Record<string, string>;
    }>('/v1/media/presign-upload', {
      scope,
      entityId: safeEntityId,
      mimeType,
      fileSize: file.size,
    });
    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: file,
    });
    if (!putRes.ok) {
      throw new Error(`Image upload failed (${putRes.status}).`);
    }
    if (!presign.publicUrl) {
      throw new Error('Uploaded image did not return a public CDN URL.');
    }
    return {
      mediaId: presign.mediaId,
      objectKey: presign.objectKey,
      url: presign.publicUrl,
      type: 'image',
      mimeType,
      fileSize: file.size,
    };
  }

  async saveEvent(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_events' });
    const name = typeof payload['name'] === 'string' ? payload['name'].trim() : '';
    if (!name) throw new Error('Event name is required.');
    const rawCoverUrl = typeof payload['coverUrl'] === 'string' ? payload['coverUrl'].trim() : '';
    const coverUrl = rawCoverUrl ? assertSafeExternalHttpUrl(rawCoverUrl) : null;
    const now = Date.now();
    const id =
      typeof payload['id'] === 'string' && payload['id'].trim()
        ? payload['id'].trim()
        : `evt_${now.toString(36)}_${randomShortId()}`;
    const record = {
      id,
      name,
      category: typeof payload['category'] === 'string' ? payload['category'] : 'cultural',
      recurrencePattern:
        typeof payload['recurrencePattern'] === 'string'
          ? payload['recurrencePattern']
          : 'one_time',
      typicalMonth: Number(payload['typicalMonth'] ?? new Date(now).getUTCMonth() + 1),
      localityIds:
        Array.isArray(payload['localityIds']) && payload['localityIds'].length > 0
          ? payload['localityIds']
          : ['loc_in_ga_sg_ponda'],
      description: typeof payload['description'] === 'string' ? payload['description'].trim() : '',
      coverUrl,
      createdBy: staff.uid,
      updatedAt: now,
    };
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsEvents', id), record);
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_event_saved',
      targetCollection: 'cmsEvents',
      targetId: id,
      summary: record.name,
      nowMs: now,
    });
    await batch.commit();
    await this.syncPhase5ToD1('cms_event', record as unknown as Record<string, unknown>, true);
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return { event: record };
  }

  async importEventsFromJson(
    rawItems: ReadonlyArray<Record<string, unknown>>
  ): Promise<{
    createdCount: number;
    occurrencesCreatedCount: number;
    skippedDuplicateCount: number;
  }> {
    const staff = await requireStaffContext(this.fb, { permission: 'manage_events' });
    if (rawItems.length === 0) {
      return { createdCount: 0, occurrencesCreatedCount: 0, skippedDuplicateCount: 0 };
    }

    const existingSnap = await getDocs(query(adminCollection(this.fb.db, 'cmsEvents'), limit(300)));
    const existingKeys = new Map<string, string>();
    for (const d of existingSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const label = String(data['name'] ?? data['title'] ?? d.id);
      for (const k of buildCmsEventSeriesDedupeKeys({
        id: d.id,
        name: data['name'],
        title: data['title'],
        typicalMonth: data['typicalMonth'],
      })) {
        existingKeys.set(k, label);
      }
    }

    const batchKeys = new Map<string, string>();
    const now = Date.now();
    const ops: Array<(batch: WriteBatch) => void> = [];
    const createdEvents: Record<string, unknown>[] = [];
    const createdOccurrences: Record<string, unknown>[] = [];
    let createdCount = 0;
    let occurrencesCreatedCount = 0;
    let skippedDuplicateCount = 0;

    for (let idx = 0; idx < rawItems.length; idx += 1) {
      const raw = rawItems[idx];
      if (!raw || typeof raw !== 'object') continue;
      const normalized = buildCmsEventSeriesRecordLocal({
        ...raw,
        createdBy: staff.uid,
        nowMs: now + idx,
      });
      const keys = buildCmsEventSeriesDedupeKeys({
        id: normalized.series.id,
        name: normalized.series.name,
        typicalMonth: normalized.series.typicalMonth,
      });
      const dup = findDuplicateMatch(keys, existingKeys, batchKeys);
      if (dup) {
        skippedDuplicateCount += 1;
        continue;
      }
      for (const k of keys) {
        batchKeys.set(k, normalized.series.name);
      }

      ops.push((batch) =>
        batch.set(adminDoc(this.fb.db, 'cmsEvents', normalized.series.id), normalized.series)
      );
      createdEvents.push(normalized.series as unknown as Record<string, unknown>);
      createdCount += 1;

      if (normalized.occurrence) {
        const occ = normalized.occurrence;
        ops.push((batch) =>
          batch.set(adminDoc(this.fb.db, 'cmsEventOccurrences', occ.id), occ)
        );
        createdOccurrences.push(occ as unknown as Record<string, unknown>);
        occurrencesCreatedCount += 1;
      }
    }

    if (createdCount > 0) {
      ops.push((batch) =>
        addCmsAuditLogToBatch(batch, this.fb.db, {
          actorUid: staff.uid,
          actorCmsRole: staff.cmsRole,
          action: 'cms_events_json_imported',
          targetCollection: 'cmsEvents',
          targetId: `json_import_${now}`,
          summary: `Imported ${createdCount} event(s) (${occurrencesCreatedCount} occurrence(s), ${skippedDuplicateCount} duplicate(s) skipped) via JSON`,
          nowMs: now,
        })
      );

      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(this.fb.db);
        for (const op of ops.slice(i, i + 400)) {
          op(batch);
        }
        await batch.commit();
      }
      this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
      const syncResult = await runPhase5BulkSync(
        (path, body, method) => this.fb.callWorker(path, body, method),
        [
          { type: 'cms_event', records: createdEvents },
          { type: 'cms_occurrence', records: createdOccurrences },
        ],
        { rebuildSnapshot: 'events' }
      );
      if (hasPhase5PartialSyncFailure(syncResult)) {
        throw formatPhase5PartialSyncError(
          syncResult,
          `Events JSON import (${createdCount} event(s), ${occurrencesCreatedCount} occurrence(s))`
        );
      }
    }

    return { createdCount, occurrencesCreatedCount, skippedDuplicateCount };
  }

  async fetchContributors(): Promise<Record<string, unknown>[]> {
    await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const snap = await getDocs(query(adminCollection(this.fb.db, 'cmsContributors'), limit(150)));
    return snap.docs.map((d) => d.data() as Record<string, unknown>);
  }

  async saveContributor(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const uid = typeof payload['uid'] === 'string' ? payload['uid'].trim() : '';
    if (!uid) throw new Error('Contributor uid is required.');
    const now = Date.now();
    const record = {
      uid,
      displayName:
        typeof payload['displayName'] === 'string' && payload['displayName'].trim()
          ? payload['displayName'].trim()
          : 'Goa Contributor',
      localityId:
        typeof payload['localityId'] === 'string' && payload['localityId'].trim()
          ? payload['localityId'].trim()
          : 'loc_in_ga_sg_ponda',
      roleTag: typeof payload['roleTag'] === 'string' ? payload['roleTag'] : 'field_reporter',
      trustScore: Math.max(0, Math.min(100, Number(payload['trustScore'] ?? 60))),
      updatedAt: now,
    };
    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'cmsContributors', uid), record);
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_contributor_saved',
      targetCollection: 'cmsContributors',
      targetId: uid,
      summary: `${record.displayName} (${record.roleTag})`,
      nowMs: now,
    });
    await batch.commit();
    return { contributor: record };
  }

  async fetchModerationCases(): Promise<Record<string, unknown>[]> {
    await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsModerationCases'), limit(150))
    );
    return snap.docs.map((d) => d.data() as Record<string, unknown>);
  }

  async fetchAnalytics(): Promise<Record<string, number>> {
    await requireStaffContext(this.fb, { permission: 'view_analytics' });
    const [contentSnap, casesSnap, eventsSnap, sourcesSnap] = await Promise.all([
      getDocs(query(adminCollection(this.fb.db, 'cmsContent'), limit(300))),
      getDocs(query(adminCollection(this.fb.db, 'cmsModerationCases'), limit(150))),
      getDocs(query(adminCollection(this.fb.db, 'cmsEvents'), limit(150))),
      getDocs(query(adminCollection(this.fb.db, 'cmsSources'), limit(150))),
    ]);
    const content = contentSnap.docs.map((d) => d.data() as unknown as CmsContentDoc);
    const published = content.filter((c) => c.workflowState === 'published');
    const pondaCoverage = published.filter(
      (c) =>
        (c.primaryLocalityId ?? '').includes('ponda') ||
        (c.localityIds ?? []).some((l) => l.includes('ponda'))
    ).length;

    return {
      totalContent: content.length,
      publishedCount: published.length,
      pendingApprovalCount: content.filter((c) => c.workflowState === 'pending_approval').length,
      pondaPilotPublishedCount: pondaCoverage,
      moderationQueueCount: casesSnap.docs.filter((d) => d.data()['status'] !== 'resolved').length,
      eventsCount: eventsSnap.size,
      activeSourcesCount: sourcesSnap.docs.filter((d) => d.data()['isActive'] !== false).length,
    };
  }

  async suggestAiDraft(payload: { title: string; body: string }): Promise<Record<string, unknown>> {
    await requireStaffContext(this.fb, { permission: 'create_editorial_content' });
    if (!payload.title?.trim() && !payload.body?.trim()) {
      throw new Error('Provide title or body for AI draft suggestion.');
    }
    return buildAiEditorialSuggestionLocal(payload);
  }

  async fetchCostStatus(): Promise<Record<string, unknown>> {
    return this.fb.callWorker('/v1/admin/cms/cost-status', undefined, 'GET');
  }

  async fetchBusinessesEnabledFlag(): Promise<boolean> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDoc(adminDoc(this.fb.db, 'appSettings', 'global')).catch(() => null);
    if (!snap || !snap.exists()) return false;
    const raw = snap.data() as { featureFlags?: { businessesEnabled?: boolean } };
    return Boolean(raw.featureFlags?.businessesEnabled);
  }

  async fetchBusinessesForCms(maxItems = 200): Promise<BusinessProfile[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    // Fast path: D1-backed list (all statuses, 0 Firestore reads after backfill)
    try {
      const res = await this.fb.callWorker<{ items?: BusinessProfile[] }>(
        `/v1/admin/businesses/d1/list?maxItems=${Math.min(1000, Math.max(1, maxItems))}`,
        undefined,
        'GET'
      );
      if (Array.isArray(res.items) && res.items.length > 0) {
        return res.items
          .slice(0, maxItems)
          .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      }
    } catch {
      // Fall through to Firestore if D1 endpoint is unavailable or empty
    }
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'businesses'), orderBy('updatedAt', 'desc'), limit(maxItems))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'businesses'), limit(maxItems))));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessProfile, 'id'>) }))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }

  async saveLocalFavBusiness(
    payload: Record<string, unknown> & { activateNow?: boolean; verifyNow?: boolean }
  ): Promise<BusinessProfile> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    const initialRecord = buildLocalFavBusinessProfileLocal({
      id: typeof payload['id'] === 'string' ? payload['id'] : undefined,
      ownerId: staff.uid,
      name: payload['name'],
      category: payload['category'],
      description: payload['description'],
      serviceAreaText: payload['serviceAreaText'],
      address: payload['address'],
      services: payload['services'],
      localityId: payload['localityId'],
      contactPhone: payload['contactPhone'],
      websiteUrl: payload['websiteUrl'],
      openingHours: payload['openingHours'],
      logoUrl: payload['logoUrl'],
      coverUrl: payload['coverUrl'],
      isVerified: Boolean(payload.verifyNow),
      status: payload.activateNow ? 'active' : 'pending',
      nowMs: now,
    });

    const ref = adminDoc(this.fb.db, 'businesses', initialRecord.id);
    try {
      await setDoc(ref, initialRecord);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permission|insufficient/i.test(msg)) {
        throw new Error(
          'Firestore denied Local Faves creation. Ensure "businessesEnabled" is enabled in System Settings (and deploy updated Firestore rules to allow pre-launch Admin seeding).'
        );
      }
      throw err;
    }

    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_local_fav_saved',
      targetCollection: 'businesses',
      targetId: initialRecord.id,
      summary: `${initialRecord.name} (${initialRecord.category}, status=${initialRecord.status}, verified=${initialRecord.isVerified})`,
      nowMs: initialRecord.updatedAt,
    });
    await auditBatch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.syncBusinessToD1(
      initialRecord.id,
      initialRecord as unknown as Record<string, unknown>
    );
    return initialRecord;
  }

  async updateBusinessStatus(
    businessId: string,
    patch: { status: 'pending' | 'active' | 'suspended'; isVerified: boolean }
  ): Promise<void> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    await updateDoc(adminDoc(this.fb.db, 'businesses', businessId), {
      status: patch.status,
      isVerified: patch.isVerified,
      verificationStatus: patch.isVerified ? 'verified' : 'unverified',
      verifiedBy: patch.isVerified ? staff.uid : null,
      verifiedAt: patch.isVerified ? now : null,
      updatedAt: now,
    });
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_local_fav_status_updated',
      targetCollection: 'businesses',
      targetId: businessId,
      summary: `status=${patch.status}, verified=${patch.isVerified}`,
      nowMs: now,
    });
    await auditBatch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.syncBusinessToD1(businessId);
  }

  /**
   * Deletes multiple Local Fave business records in chunked batches (admin only).
   */
  async bulkDeleteBusinesses(businessIds: readonly string[]): Promise<number> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    if (staff.cmsRole !== 'admin' && staff.cmsRole !== 'super_admin') {
      throw new Error('Only administrators can bulk delete Local Fave businesses.');
    }
    const unique = Array.from(new Set(businessIds.map((id) => id.trim()).filter(Boolean)));
    if (unique.length === 0) return 0;

    const now = Date.now();
    const chunkSize = 200;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const batch = writeBatch(this.fb.db);
      for (const id of chunk) {
        batch.delete(adminDoc(this.fb.db, 'businesses', id));
      }
      await batch.commit();
    }

    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_local_fav_bulk_deleted',
      targetCollection: 'businesses',
      targetId: unique[0]!,
      summary: `Bulk deleted ${unique.length} Local Fave business(es)`,
      nowMs: now,
    });
    await auditBatch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.bulkDeleteBusinessesFromD1(unique);
    return unique.length;
  }

  /**
   * Bulk suspends or activates Local Fave businesses in chunked batches.
   */
  async bulkUpdateBusinessStatus(
    businessIds: readonly string[],
    status: 'suspended' | 'active'
  ): Promise<number> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const unique = Array.from(new Set(businessIds.map((id) => id.trim()).filter(Boolean)));
    if (unique.length === 0) return 0;

    const now = Date.now();
    const chunkSize = 200;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const batch = writeBatch(this.fb.db);
      for (const id of chunk) {
        batch.update(adminDoc(this.fb.db, 'businesses', id), {
          status,
          updatedAt: now,
        });
      }
      await batch.commit();
    }

    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: status === 'suspended' ? 'cms_local_fav_bulk_suspended' : 'cms_local_fav_bulk_activated',
      targetCollection: 'businesses',
      targetId: unique[0]!,
      summary: `Bulk set status=${status} on ${unique.length} Local Fave business(es)`,
      nowMs: now,
    });
    await auditBatch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.bulkSyncBusinessesToD1(unique);
    return unique.length;
  }

  private async syncBusinessToD1(
    businessId: string,
    fullRecord?: Record<string, unknown>,
    rebuild = true
  ): Promise<void> {
    try {
      let business = fullRecord;
      if (!business) {
        const snap = await getDoc(adminDoc(this.fb.db, 'businesses', businessId));
        if (!snap.exists()) {
          throw new Error(`Business ${businessId} missing in Firestore during D1 sync.`);
        }
        business = { id: businessId, ...snap.data() };
      }
      await this.fb.callWorker(
        '/v1/admin/businesses/d1/upsert',
        { business, rebuild },
        'POST'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Saved in Firestore, but Cloudflare D1 sync failed for ${businessId}: ${msg}`
      );
    }
  }

  private async deleteBusinessFromD1(businessId: string, rebuild = true): Promise<void> {
    try {
      const qs = rebuild ? '' : '?rebuild=false';
      await this.fb.callWorker(
        `/v1/admin/businesses/d1/${encodeURIComponent(businessId)}${qs}`,
        undefined,
        'DELETE'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Deleted in Firestore, but Cloudflare D1 delete failed for ${businessId}: ${msg}`
      );
    }
  }

  private async syncPhase5ToD1(
    type: 'cms_content' | 'cms_event' | 'cms_occurrence' | 'marketplace',
    record: Record<string, unknown>,
    rebuild = false
  ): Promise<void> {
    const id = String(record['id'] ?? '').trim();
    if (!id) throw new Error(`Cannot sync ${type} to D1 without an id.`);
    try {
      await this.fb.callWorker(
        '/v1/admin/phase5/d1/upsert',
        { type, record: { ...record, id }, rebuild },
        'POST'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Saved in Firestore, but Cloudflare D1 sync failed for ${type}/${id}: ${msg}`
      );
    }
  }

  private async deletePhase5FromD1(
    type: 'cms_content' | 'cms_event' | 'marketplace',
    id: string
  ): Promise<void> {
    try {
      await this.fb.callWorker(
        `/v1/admin/phase5/d1/${type}/${encodeURIComponent(id)}`,
        undefined,
        'DELETE'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Deleted in Firestore, but Cloudflare D1 delete failed for ${type}/${id}: ${msg}`
      );
    }
  }

  private async bulkSyncBusinessesToD1(businessIds: readonly string[]): Promise<void> {
    const failures: string[] = [];
    for (const id of businessIds) {
      try {
        await this.syncBusinessToD1(id, undefined, false);
      } catch (err) {
        failures.push(err instanceof Error ? err.message : String(err));
      }
    }
    try {
      await this.fb.callWorker('/v1/admin/businesses/snapshot/rebuild', {}, 'POST');
    } catch (err) {
      failures.push(`Snapshot rebuild failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (failures.length > 0) {
      throw new Error(
        `Bulk Firestore update succeeded, but D1/R2 sync had ${failures.length} error(s): ${failures[0]}`
      );
    }
  }

  private async bulkDeleteBusinessesFromD1(businessIds: readonly string[]): Promise<void> {
    const failures: string[] = [];
    for (const id of businessIds) {
      try {
        await this.deleteBusinessFromD1(id, false);
      } catch (err) {
        failures.push(err instanceof Error ? err.message : String(err));
      }
    }
    try {
      await this.fb.callWorker('/v1/admin/businesses/snapshot/rebuild', {}, 'POST');
    } catch (err) {
      failures.push(`Snapshot rebuild failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (failures.length > 0) {
      throw new Error(
        `Bulk Firestore delete succeeded, but D1/R2 sync had ${failures.length} error(s): ${failures[0]}`
      );
    }
  }

  async updateBusinessDetails(
    businessId: string,
    patch: {
      name: string;
      category: string;
      description: string;
      address: string | null;
      serviceAreaText: string;
      openingHours: string | null;
      contactPhone: string | null;
      websiteUrl: string | null;
      coverUrl?: string | null;
      status: 'pending' | 'active' | 'suspended';
      isVerified: boolean;
    }
  ): Promise<void> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    await updateDoc(adminDoc(this.fb.db, 'businesses', businessId), {
      name: patch.name.trim().slice(0, 140),
      category: patch.category,
      description: patch.description.trim().slice(0, 2000),
      address: patch.address?.trim() ? patch.address.trim().slice(0, 300) : null,
      serviceAreaText: patch.serviceAreaText.trim().slice(0, 120),
      openingHours: patch.openingHours?.trim() ? patch.openingHours.trim().slice(0, 200) : null,
      contactPhone: patch.contactPhone?.trim() ? patch.contactPhone.trim().slice(0, 40) : null,
      websiteUrl: patch.websiteUrl?.trim() ? patch.websiteUrl.trim().slice(0, 400) : null,
      ...(patch.coverUrl !== undefined
        ? { coverUrl: patch.coverUrl?.trim() ? patch.coverUrl.trim().slice(0, 600) : null }
        : {}),
      status: patch.status,
      isVerified: patch.isVerified,
      verificationStatus: patch.isVerified ? 'verified' : 'unverified',
      verifiedBy: patch.isVerified ? staff.uid : null,
      verifiedAt: patch.isVerified ? now : null,
      updatedAt: now,
    });
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_local_fav_updated',
      targetCollection: 'businesses',
      targetId: businessId,
      summary: `${patch.name.trim()} (${patch.category})`,
      nowMs: now,
    });
    await auditBatch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.syncBusinessToD1(businessId);
  }

  async updateCmsEventDetails(
    eventId: string,
    patch: {
      name: string;
      category: string;
      description: string;
      recurrencePattern: string;
      typicalMonth: number | null;
    }
  ): Promise<void> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    await updateDoc(adminDoc(this.fb.db, 'cmsEvents', eventId), {
      name: patch.name.trim().slice(0, 160),
      title: patch.name.trim().slice(0, 160),
      category: patch.category.trim(),
      description: patch.description.trim().slice(0, 2500),
      recurrencePattern: patch.recurrencePattern.trim(),
      typicalMonth: patch.typicalMonth,
      updatedAt: now,
    });
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_event_updated',
      targetCollection: 'cmsEvents',
      targetId: eventId,
      summary: patch.name.trim(),
      nowMs: now,
    });
    await auditBatch.commit();
    const freshEventSnap = await getDoc(adminDoc(this.fb.db, 'cmsEvents', eventId));
    if (freshEventSnap.exists()) {
      await this.syncPhase5ToD1('cms_event', { id: eventId, ...freshEventSnap.data() }, true);
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
  }

  async updateSeededMarketplaceDetails(
    listingId: string,
    patch: {
      title: string;
      category: string;
      description: string;
      priceInr: number;
      isFree: boolean;
      status: 'active' | 'reserved' | 'sold' | 'removed';
    }
  ): Promise<void> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    await updateDoc(adminDoc(this.fb.db, 'marketplaceListings', listingId), {
      title: patch.title.trim().slice(0, 140),
      category: patch.category,
      description: patch.description.trim().slice(0, 2000),
      priceInr: patch.isFree ? 0 : Math.max(0, Math.round(patch.priceInr)),
      isFree: patch.isFree,
      status: patch.status,
      updatedAt: now,
    });
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_marketplace_updated',
      targetCollection: 'marketplaceListings',
      targetId: listingId,
      summary: `${patch.title.trim()} (${patch.category})`,
      nowMs: now,
    });
    await auditBatch.commit();
    const freshMktSnap = await getDoc(adminDoc(this.fb.db, 'marketplaceListings', listingId));
    if (freshMktSnap.exists()) {
      await this.syncPhase5ToD1('marketplace', { id: listingId, ...freshMktSnap.data() }, true);
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
  }

  async fetchMarketplaceEnabledFlag(): Promise<boolean> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    const snap = await getDoc(adminDoc(this.fb.db, 'appSettings', 'global')).catch(() => null);
    if (!snap || !snap.exists()) return false;
    const raw = snap.data() as { featureFlags?: { marketplaceEnabled?: boolean } };
    return Boolean(raw.featureFlags?.marketplaceEnabled);
  }

  async fetchMarketplaceListingsForCms(maxItems = 500): Promise<MarketplaceListing[]> {
    await requireStaffContext(this.fb, { permission: 'view_dashboard' });
    try {
      const res = await this.fb.callWorker<{ source: string; count: number; items: MarketplaceListing[] }>(
        `/v1/admin/phase5/d1/marketplace?limit=${Math.min(500, maxItems)}`,
        undefined,
        'GET'
      );
      if (Array.isArray(res?.items) && res.items.length > 0) {
        return res.items;
      }
    } catch (err) {
      console.warn('[d1-read] fetchMarketplaceListingsForCms D1 read failed, falling back to Firestore:', err);
    }
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'marketplaceListings'), orderBy('updatedAt', 'desc'), limit(maxItems))
    ).catch(() => getDocs(query(adminCollection(this.fb.db, 'marketplaceListings'), limit(maxItems))));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MarketplaceListing, 'id'>) }))
      .filter((item) => item.status !== 'removed')
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }

  async saveSeededMarketplaceListing(
    payload: Record<string, unknown>
  ): Promise<MarketplaceListing> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    const record = buildSeededMarketplaceListingLocal({
      id: typeof payload['id'] === 'string' ? payload['id'] : undefined,
      sellerId: staff.uid,
      sellerName: typeof payload['sellerName'] === 'string' ? payload['sellerName'] : 'Goa Connect Local Seller',
      title: payload['title'],
      description: payload['description'],
      category: payload['category'],
      priceInr: payload['priceInr'],
      originalPriceInr: payload['originalPriceInr'],
      isFree: payload['isFree'],
      condition: payload['condition'],
      contactPreference: payload['contactPreference'],
      localityId: payload['localityId'],
      media: Array.isArray(payload['media']) ? (payload['media'] as MediaAttachment[]) : undefined,
      imageUrl: payload['imageUrl'],
      status: payload['status'] ?? 'active',
      nowMs: now,
    });

    const ref = adminDoc(this.fb.db, 'marketplaceListings', record.id);
    try {
      await setDoc(ref, record);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permission|insufficient/i.test(msg)) {
        throw new Error(
          'Firestore denied Marketplace listing creation. Ensure "marketplaceEnabled" is enabled in System Settings (and deploy updated Firestore rules to allow pre-launch Admin seeding).'
        );
      }
      throw err;
    }

    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_marketplace_listing_saved',
      targetCollection: 'marketplaceListings',
      targetId: record.id,
      summary: `${record.title} (${record.category}, INR ${record.priceInr}, status=${record.status})`,
      nowMs: now,
    });
    await auditBatch.commit();
    await this.syncPhase5ToD1('marketplace', record as unknown as Record<string, unknown>, true);
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return record;
  }

  async updateSeededMarketplaceStatus(
    listingId: string,
    status: 'active' | 'reserved' | 'sold' | 'removed',
    renewExpiry = false
  ): Promise<void> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    const now = Date.now();
    await updateDoc(adminDoc(this.fb.db, 'marketplaceListings', listingId), {
      status,
      ...(renewExpiry ? { expiresAt: computeDefaultListingExpiry(now) } : {}),
      updatedAt: now,
    });
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_marketplace_listing_status_updated',
      targetCollection: 'marketplaceListings',
      targetId: listingId,
      summary: `status=${status}${renewExpiry ? ' (renewed 30d)' : ''}`,
      nowMs: now,
    });
    await auditBatch.commit();
    const freshListingSnap = await getDoc(adminDoc(this.fb.db, 'marketplaceListings', listingId));
    if (freshListingSnap.exists()) {
      await this.syncPhase5ToD1(
        'marketplace',
        { id: listingId, ...freshListingSnap.data() },
        true
      );
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
  }

  async deleteSeededMarketplaceListing(listingId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    await deleteDoc(adminDoc(this.fb.db, 'marketplaceListings', listingId));
    const now = Date.now();
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_marketplace_listing_deleted',
      targetCollection: 'marketplaceListings',
      targetId: listingId,
      summary: `Deleted marketplace listing ${listingId}`,
      nowMs: now,
    });
    await auditBatch.commit();
    await this.deletePhase5FromD1('marketplace', listingId);
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
  }

  async deleteBusiness(businessId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    await deleteDoc(adminDoc(this.fb.db, 'businesses', businessId));
    const now = Date.now();
    const auditBatch = writeBatch(this.fb.db);
    addCmsAuditLogToBatch(auditBatch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_local_fav_deleted',
      targetCollection: 'businesses',
      targetId: businessId,
      summary: `Deleted business ${businessId}`,
      nowMs: now,
    });
    await auditBatch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    await this.deleteBusinessFromD1(businessId);
  }

  async deleteCmsContent(contentId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const now = Date.now();
    const batch = writeBatch(this.fb.db);
    batch.delete(adminDoc(this.fb.db, 'cmsContent', contentId));
    batch.delete(adminDoc(this.fb.db, 'posts', `cms_${contentId}`));
    batch.delete(adminDoc(this.fb.db, 'news', `cms_${contentId}`));
    batch.delete(adminDoc(this.fb.db, 'localityAlerts', `cmsalert_${contentId}`));
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_content_deleted',
      targetCollection: 'cmsContent',
      targetId: contentId,
      summary: `Deleted CMS content ${contentId} and feed projections`,
      nowMs: now,
    });
    await batch.commit();
    await this.deletePhase5FromD1('cms_content', contentId);
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
  }

  async convertCmsContentToAlert(
    item: Record<string, unknown>,
    options: { severity?: 'advisory' | 'warning' | 'emergency'; expiresInDays?: number } = {}
  ): Promise<{ alertId: string }> {
    const staff = await requireStaffContext(this.fb, { permission: 'create_editorial_content' });
    const id = String(item['id'] ?? '').trim();
    if (!id) throw new Error('Missing content ID.');

    const now = Date.now();
    const alertId = `cmsalert_${id}`;
    const primaryLocalityId = String(item['primaryLocalityId'] ?? 'loc_in_ga');
    const locMeta = GOA_LOCALITIES_SEED.find((l) => l.id === primaryLocalityId);
    const rawLocIds = Array.isArray(item['localityIds']) ? (item['localityIds'] as string[]) : [];
    const localityAncestors = Array.from(
      new Set([
        'loc_in',
        'loc_in_ga',
        ...(locMeta?.ancestors ?? []),
        ...rawLocIds,
        primaryLocalityId,
      ])
    );
    const templateFields = (item['templateFields'] as Record<string, unknown>) ?? {};
    const severityRaw = options.severity ?? String(templateFields['severity'] ?? 'warning').toLowerCase();
    const severity: 'advisory' | 'warning' | 'emergency' =
      severityRaw === 'emergency' || severityRaw === 'advisory' ? severityRaw : 'warning';
    const expiresInMs = (options.expiresInDays ?? 7) * 24 * 60 * 60 * 1000;
    const title = String(item['title'] ?? 'Local Alert').trim();
    const summary = String(item['summary'] ?? '').trim();
    const body = summary || String(item['body'] ?? title).trim().slice(0, 500);

    const alertDoc: Record<string, unknown> = {
      id: alertId,
      localityId: primaryLocalityId,
      localityAncestors,
      localitySnapshot: {
        id: primaryLocalityId,
        name: locMeta?.name ?? 'Goa',
        level: locMeta?.level ?? 'state',
      },
      title,
      body,
      severity,
      active: true,
      isOfficial: true,
      expiresAt: typeof item['expiresAt'] === 'number' && (item['expiresAt'] as number) > now
        ? item['expiresAt']
        : now + expiresInMs,
      createdBy: staff.uid,
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(this.fb.db);
    batch.set(adminDoc(this.fb.db, 'localityAlerts', alertId), alertDoc);
    batch.update(adminDoc(this.fb.db, 'cmsContent', id), {
      contentType: 'public_alert',
      updatedAt: now,
    });
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_content_converted_to_alert',
      targetCollection: 'localityAlerts',
      targetId: alertId,
      summary: `Converted CMS content "${title}" (${id}) to ${severity} alert`,
      nowMs: now,
    });
    await batch.commit();
    const freshContentSnap = await getDoc(adminDoc(this.fb.db, 'cmsContent', id));
    if (freshContentSnap.exists()) {
      await this.syncPhase5ToD1('cms_content', { id, ...freshContentSnap.data() });
    }
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return { alertId };
  }

  async deleteCmsEventSeries(eventId: string): Promise<void> {
    const staff = await requireStaffContext(this.fb, { requireAdmin: true });
    const now = Date.now();
    const occSnap = await getDocs(
      query(adminCollection(this.fb.db, 'cmsEventOccurrences'), where('eventId', '==', eventId))
    ).catch(() => null);
    const batch = writeBatch(this.fb.db);
    batch.delete(adminDoc(this.fb.db, 'cmsEvents', eventId));
    batch.delete(adminDoc(this.fb.db, 'cmsEventSeries', eventId));
    for (const occDoc of occSnap?.docs ?? []) {
      batch.delete(occDoc.ref);
    }
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_event_deleted',
      targetCollection: 'cmsEventSeries',
      targetId: eventId,
      summary: `Deleted event series ${eventId} and ${occSnap?.size ?? 0} occurrence(s)`,
      nowMs: now,
    });
    await batch.commit();
    await this.deletePhase5FromD1('cms_event', eventId);
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
  }

  /**
   * Bulk-imports Local Faves / Goa Places via chunked Firestore writeBatch commits (max 400 ops/batch).
   */
  async bulkSaveLocalFavBusinesses(
    items: ReadonlyArray<Record<string, unknown>>,
    options: { activateNow: boolean; verifyNow: boolean }
  ): Promise<{ createdCount: number; failedCount: number; errors: string[] }> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    if (items.length === 0) return { createdCount: 0, failedCount: 0, errors: [] };

    const now = Date.now();
    const ops: Array<(batch: WriteBatch) => void> = [];
    const createdRecords: Array<Record<string, unknown>> = [];
    const errors: string[] = [];
    let createdCount = 0;

    for (let idx = 0; idx < items.length; idx += 1) {
      const payload = items[idx]!;
      try {
        const record = buildLocalFavBusinessProfileLocal({
          id: typeof payload['id'] === 'string' ? payload['id'] : undefined,
          ownerId: staff.uid,
          name: payload['name'],
          category: payload['category'],
          description: payload['description'],
          serviceAreaText: payload['serviceAreaText'],
          address: payload['address'],
          services: payload['services'],
          localityId: payload['localityId'],
          contactPhone: payload['contactPhone'],
          websiteUrl: payload['websiteUrl'],
          openingHours: payload['openingHours'],
          logoUrl: payload['logoUrl'],
          coverUrl: payload['coverUrl'],
          isVerified: options.verifyNow,
          status: options.activateNow ? 'active' : 'pending',
          nowMs: now + idx,
        });
        ops.push((batch) => batch.set(adminDoc(this.fb.db, 'businesses', record.id), record));
        createdRecords.push(record as unknown as Record<string, unknown>);
        createdCount += 1;
      } catch (err) {
        errors.push(
          `${String(payload['name'] ?? `row #${idx + 1}`)}: ${err instanceof Error ? err.message : 'failed'}`
        );
      }
    }

    if (createdCount > 0) {
      ops.push((batch) =>
        addCmsAuditLogToBatch(batch, this.fb.db, {
          actorUid: staff.uid,
          actorCmsRole: staff.cmsRole,
          action: 'cms_local_fav_bulk_imported',
          targetCollection: 'businesses',
          targetId: `bulk_${now}`,
          summary: `Bulk imported ${createdCount} Local Fave(s) (active=${options.activateNow}, verified=${options.verifyNow})`,
          nowMs: now,
        })
      );
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(this.fb.db);
        for (const op of ops.slice(i, i + 400)) op(batch);
        await batch.commit();
      }
      this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
      const syncFailures: string[] = [];
      for (const rec of createdRecords) {
        try {
          await this.syncBusinessToD1(String(rec['id'] ?? ''), rec, false);
        } catch (err) {
          syncFailures.push(err instanceof Error ? err.message : String(err));
        }
      }
      try {
        await this.fb.callWorker('/v1/admin/businesses/snapshot/rebuild', {}, 'POST');
      } catch (err) {
        syncFailures.push(
          `Snapshot rebuild failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      for (const msg of syncFailures) {
        errors.push(`[D1 sync] ${msg}`);
      }
    }

    return { createdCount, failedCount: errors.length, errors };
  }

  /**
   * Bulk-imports Marketplace listings via chunked Firestore writeBatch commits (max 400 ops/batch).
   */
  async bulkSaveMarketplaceListings(
    items: ReadonlyArray<Record<string, unknown>>,
    options: { status: 'active' | 'reserved' }
  ): Promise<{ createdCount: number; failedCount: number; errors: string[] }> {
    const staff = await requireStaffContext(this.fb, { permission: 'moderate_community' });
    if (items.length === 0) return { createdCount: 0, failedCount: 0, errors: [] };

    const now = Date.now();
    const ops: Array<(batch: WriteBatch) => void> = [];
    const createdListings: Record<string, unknown>[] = [];
    const errors: string[] = [];
    let createdCount = 0;

    for (let idx = 0; idx < items.length; idx += 1) {
      const payload = items[idx]!;
      try {
        const record = buildSeededMarketplaceListingLocal({
          id: typeof payload['id'] === 'string' ? payload['id'] : undefined,
          sellerId: staff.uid,
          sellerName: typeof payload['sellerName'] === 'string' ? payload['sellerName'] : 'Goa Connect Local Seller',
          title: payload['title'],
          description: payload['description'],
          category: payload['category'],
          priceInr: payload['priceInr'],
          originalPriceInr: payload['originalPriceInr'],
          isFree: payload['isFree'],
          condition: payload['condition'],
          contactPreference: payload['contactPreference'],
          localityId: payload['localityId'],
          media: Array.isArray(payload['media']) ? (payload['media'] as MediaAttachment[]) : undefined,
          imageUrl: payload['imageUrl'],
          status: options.status,
          nowMs: now + idx,
        });
        ops.push((batch) => batch.set(adminDoc(this.fb.db, 'marketplaceListings', record.id), record));
        createdListings.push(record as unknown as Record<string, unknown>);
        createdCount += 1;
      } catch (err) {
        errors.push(
          `${String(payload['title'] ?? `row #${idx + 1}`)}: ${err instanceof Error ? err.message : 'failed'}`
        );
      }
    }

    if (createdCount > 0) {
      ops.push((batch) =>
        addCmsAuditLogToBatch(batch, this.fb.db, {
          actorUid: staff.uid,
          actorCmsRole: staff.cmsRole,
          action: 'cms_marketplace_bulk_imported',
          targetCollection: 'marketplaceListings',
          targetId: `bulk_${now}`,
          summary: `Bulk imported ${createdCount} Marketplace listing(s) (status=${options.status})`,
          nowMs: now,
        })
      );
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(this.fb.db);
        for (const op of ops.slice(i, i + 400)) op(batch);
        await batch.commit();
      }
      this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
      const syncResult = await runPhase5BulkSync(
        (path, body, method) => this.fb.callWorker(path, body, method),
        [{ type: 'marketplace', records: createdListings }],
        { rebuildSnapshot: 'marketplace' }
      );
      if (hasPhase5PartialSyncFailure(syncResult)) {
        errors.push(...syncResult.errors);
      }
    }

    return { createdCount, failedCount: errors.length, errors };
  }

  /**
   * Bulk-imports Public Info & CMS Guide/Story items via chunked Firestore writeBatch commits.
   */
  async bulkSaveCmsContent(
    items: ReadonlyArray<Record<string, unknown>>,
    options: { publishImmediately: boolean; verifyNow: boolean; label?: string }
  ): Promise<{ createdCount: number; failedCount: number; errors: string[] }> {
    const staff = await requireStaffContext(this.fb, { permission: 'create_editorial_content' });
    if (items.length === 0) return { createdCount: 0, failedCount: 0, errors: [] };

    const now = Date.now();
    const ops: Array<(batch: WriteBatch) => void> = [];
    const createdDocs: Record<string, unknown>[] = [];
    const errors: string[] = [];
    let createdCount = 0;

    for (let idx = 0; idx < items.length; idx += 1) {
      const payload = items[idx]!;
      const itemNow = now + idx;
      try {
        const draft = sanitizeCmsContentInputLocal({
          input: payload as Partial<CmsContentDoc>,
          existing: null,
          uid: staff.uid,
          nowMs: itemNow,
        });
        const needsVerification =
          draft.requiresHumanVerification ||
          draft.contentType === 'official_notice' ||
          draft.contentType === 'public_alert' ||
          draft.contentType === 'service_update';
        const publish = options.publishImmediately && (!needsVerification || options.verifyNow);
        const doc: CmsContentDoc = publish
          ? {
              ...draft,
              workflowState: 'published',
              verifiedBy: options.verifyNow ? staff.uid : null,
              verifiedAt: options.verifyNow ? itemNow : null,
              publishedAt: itemNow,
            }
          : draft;

        const versionId = `${doc.id}_v${doc.currentVersion}`;
        ops.push((batch) => batch.set(adminDoc(this.fb.db, 'cmsContent', doc.id), doc));
        createdDocs.push(doc as unknown as Record<string, unknown>);
        ops.push((batch) =>
          batch.set(adminDoc(this.fb.db, 'cmsContentVersions', versionId), {
            id: versionId,
            contentId: doc.id,
            version: doc.currentVersion,
            workflowState: doc.workflowState,
            title: doc.title,
            summary: doc.summary,
            body: doc.body,
            localityIds: doc.localityIds,
            templateFields: doc.templateFields,
            editedBy: staff.uid,
            editedByRole: staff.cmsRole,
            changeNote: 'Bulk imported via Unified Data Discovery & Import Engine',
            createdAt: itemNow,
          })
        );
        if (publish) {
          if (doc.contentType === 'public_alert') {
            const alertProj = buildMobileAlertProjectionLocal(doc, itemNow);
            ops.push((batch) =>
              batch.set(adminDoc(this.fb.db, 'localityAlerts', String(alertProj['id'])), alertProj)
            );
          } else {
            if (
              doc.contentType === 'news' ||
              doc.contentType === 'publisher_news' ||
              doc.contentType === 'official_notice' ||
              doc.contentType === 'service_update' ||
              doc.contentType === 'sponsored_content'
            ) {
              const newsProj = buildMobileNewsProjectionLocal(doc, itemNow);
              ops.push((batch) =>
                batch.set(adminDoc(this.fb.db, 'news', String(newsProj['id'])), newsProj)
              );
            }
            if (
              doc.contentType === 'community_update' ||
              doc.contentType === 'local_guide' ||
              doc.contentType === 'guide' ||
              doc.contentType === 'editorial_original' ||
              doc.contentType === 'official_notice' ||
              doc.contentType === 'service_update' ||
              doc.contentType === 'event'
            ) {
              const postProj = buildMobilePostProjectionLocal(doc, itemNow);
              ops.push((batch) =>
                batch.set(adminDoc(this.fb.db, 'posts', String(postProj['id'])), postProj)
              );
            }
          }
        }
        createdCount += 1;
      } catch (err) {
        errors.push(
          `${String(payload['title'] ?? `row #${idx + 1}`)}: ${err instanceof Error ? err.message : 'failed'}`
        );
      }
    }

    if (createdCount > 0) {
      ops.push((batch) =>
        addCmsAuditLogToBatch(batch, this.fb.db, {
          actorUid: staff.uid,
          actorCmsRole: staff.cmsRole,
          action: 'cms_content_bulk_imported',
          targetCollection: 'cmsContent',
          targetId: `bulk_${now}`,
          summary: `Bulk imported ${createdCount} ${options.label ?? 'CMS'} item(s) (publish=${options.publishImmediately})`,
          nowMs: now,
        })
      );
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(this.fb.db);
        for (const op of ops.slice(i, i + 400)) op(batch);
        await batch.commit();
      }
      this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
      const syncResult = await runPhase5BulkSync(
        (path, body, method) => this.fb.callWorker(path, body, method),
        [{ type: 'cms_content', records: createdDocs }]
      );
      if (hasPhase5PartialSyncFailure(syncResult)) {
        errors.push(...syncResult.errors);
      }
    }

    return { createdCount, failedCount: errors.length, errors };
  }

  async fetchExistingNewsForDedupe(maxItems = 300): Promise<Record<string, unknown>[]> {
    try {
      const res = await this.fb.callWorker<{ source: string; count: number; items: Record<string, unknown>[] }>(
        `/v1/admin/news/d1/published?limit=${Math.min(200, maxItems)}`,
        undefined,
        'GET'
      );
      if (Array.isArray(res?.items) && res.items.length > 0) {
        return res.items;
      }
    } catch (err) {
      console.warn('[d1-read] fetchExistingNewsForDedupe D1 read failed, falling back to Firestore:', err);
    }
    const snap = await getDocs(
      query(adminCollection(this.fb.db, 'news'), limit(maxItems))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
  }

  async bulkSaveNewsItems(
    items: ReadonlyArray<Record<string, unknown>>,
    options: { publishImmediately: boolean }
  ): Promise<{ createdCount: number; failedCount: number; errors: string[] }> {
    const staff = await requireStaffContext(this.fb, { permission: 'create_editorial_content' });
    if (items.length === 0) return { createdCount: 0, failedCount: 0, errors: [] };

    const now = Date.now();
    const defaultRetentionMs = 30 * 24 * 60 * 60 * 1000;
    const ops: Array<(batch: WriteBatch) => void> = [];
    const errors: string[] = [];
    let createdCount = 0;

    items.forEach((raw, idx) => {
      try {
        const headline = String(raw['headline'] ?? '').trim();
        const sourceUrl = String(raw['sourceUrl'] ?? '').trim();
        if (!headline || !sourceUrl) {
          throw new Error('headline and sourceUrl are required.');
        }
        const id =
          typeof raw['id'] === 'string' && raw['id'].trim()
            ? raw['id'].trim()
            : `news_disc_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        const publishedAt =
          typeof raw['sourcePublishedAt'] === 'number' && Number.isFinite(raw['sourcePublishedAt'])
            ? raw['sourcePublishedAt']
            : now;
        const sourceName = String(raw['sourceName'] ?? 'Goa Connect News').trim();
        const localityId = String(raw['localityId'] ?? 'loc_in_ga');
        const localityAncestors = Array.isArray(raw['localityAncestors'])
          ? (raw['localityAncestors'] as string[])
          : ['loc_in', 'loc_in_ga', localityId];
        const localitySnapshot = (raw['localitySnapshot'] as Record<string, unknown>) ?? {
          id: localityId,
          name: 'Goa',
          level: 'state',
        };

        const categoryId = String(raw['category'] ?? 'goa_news');
        const categoryLabel = categoryId
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
        const canonicalUrl = String(raw['canonicalUrl'] ?? sourceUrl);
        const thumbnailUrl =
          typeof raw['thumbnailUrl'] === 'string' && raw['thumbnailUrl'].trim()
            ? raw['thumbnailUrl'].trim()
            : null;
        const localityIds = Array.isArray(raw['localityIds'])
          ? (raw['localityIds'] as string[])
          : [localityId];
        const excerpt = String(raw['excerpt'] ?? headline).trim().slice(0, 420);
        const expiresAt = options.publishImmediately ? now + defaultRetentionMs : null;

        const newsDoc: Record<string, unknown> = {
          id,
          headline,
          excerpt,
          category: categoryId,
          label: raw['label'] === 'official_update' ? 'official_update' : 'verified_news',
          sourceType: 'publisher',
          publisherId: null,
          publisherSnapshot: {
            name: sourceName,
            logoUrl: null,
            isVerified: true,
          },
          authorId: staff.uid,
          sourceName,
          sourceUrl,
          canonicalUrl,
          thumbnailUrl,
          localityId,
          localityIds,
          localityAncestors,
          localitySnapshot,
          sourcePublishedAt: publishedAt,
          ingestedAt: now,
          expiresAt,
          status: options.publishImmediately ? 'published' : 'draft',
          isWithdrawn: false,
          ...(raw['isBreaking'] === true ? { isBreaking: true } : {}),
          ...(typeof raw['importance'] === 'string' ? { importance: raw['importance'] } : {}),
          engagement: {
            likeCount: 0,
            commentCount: 0,
            shareCount: 0,
            bookmarkCount: 0,
          },
          createdAt: now,
          updatedAt: now,
        };

        const newsArticleDoc: Record<string, unknown> = {
          id,
          publisherId: 'pub_manual_discovery',
          publisherName: sourceName,
          publisherLogoUrl: null,
          publisherVerified: true,
          sourceId: null,
          sourceType: 'manual',
          externalArticleId: id,
          canonicalUrl,
          canonicalUrlHash: id,
          originalUrl: sourceUrl,
          title: headline,
          description: excerpt,
          thumbnailUrl,
          imageRightsStatus: thumbnailUrl ? 'publisher_rss_hotlink' : 'none',
          author: sourceName,
          categoryId,
          categoryLabel,
          localityIds,
          localitySnapshots: [localitySnapshot],
          originalPublishedAt: publishedAt,
          importedAt: now,
          publishedAt: options.publishImmediately ? now : null,
          expiresAt,
          updatedAt: now,
          contentFingerprint: `${sourceName.toLowerCase()}:${headline.toLowerCase().slice(0, 80)}`,
          validationStatus: 'passed',
          validationErrors: [],
          duplicateOfArticleId: null,
          reviewRequired: !options.publishImmediately,
          publishingStatus: options.publishImmediately ? 'published' : 'queued',
          isWithdrawn: false,
          moderationNotes: 'Imported via Goa Data Discovery & Import Engine',
          reviewedBy: options.publishImmediately ? staff.uid : null,
          reviewedAt: options.publishImmediately ? now : null,
          ...(raw['isBreaking'] === true ? { isBreaking: true } : {}),
        };

        ops.push((batch) => batch.set(adminDoc(this.fb.db, 'news', id), newsDoc));
        ops.push((batch) => batch.set(adminDoc(this.fb.db, 'newsArticles', id), newsArticleDoc));
        createdCount += 1;
      } catch (err) {
        errors.push(
          `${String(raw['headline'] ?? `row #${idx + 1}`)}: ${err instanceof Error ? err.message : 'failed'}`
        );
      }
    });

    if (createdCount > 0) {
      ops.push((batch) =>
        addCmsAuditLogToBatch(batch, this.fb.db, {
          actorUid: staff.uid,
          actorCmsRole: staff.cmsRole,
          action: 'news_bulk_imported',
          targetCollection: 'news',
          targetId: `bulk_news_${now}`,
          summary: `Bulk imported ${createdCount} news/video item(s) (publish=${options.publishImmediately})`,
          nowMs: now,
        })
      );
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(this.fb.db);
        for (const op of ops.slice(i, i + 400)) op(batch);
        await batch.commit();
      }
      void this.fb
        .callWorker('/v1/admin/news/snapshots/rebuild', { scope: 'both' }, 'POST')
        .catch(() => undefined);
      this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    }

    return { createdCount, failedCount: errors.length, errors };
  }

  async updateExistingDiscoveryRecord(params: {
    collector: 'local_faves' | 'events' | 'public_info' | 'cms_content' | 'marketplace' | 'news';
    explicitId?: string;
    matchTitle: string;
    patch: Record<string, unknown>;
  }): Promise<{ targetCollection: string; targetId: string }> {
    const staff = await requireStaffContext(this.fb, { permission: 'create_editorial_content' });
    const now = Date.now();
    const norm = (v: unknown) =>
      String(v ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const needle = norm(params.matchTitle);

    const colName =
      params.collector === 'local_faves'
        ? 'businesses'
        : params.collector === 'events'
          ? 'cmsEventSeries'
          : params.collector === 'marketplace'
            ? 'marketplaceListings'
            : params.collector === 'news'
              ? 'news'
              : 'cmsContent';

    let targetId = params.explicitId?.trim() || '';
    if (!targetId) {
      const snap = await getDocs(query(adminCollection(this.fb.db, colName), limit(500)));
      const rawUrl = String(params.patch['sourceUrl'] ?? params.patch['canonicalUrl'] ?? '').trim().toLowerCase();
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        const candidateTitle = norm(data['name'] ?? data['title'] ?? data['headline']);
        const candidateUrl = String(data['sourceUrl'] ?? data['canonicalUrl'] ?? '').trim().toLowerCase();
        if (
          (rawUrl && candidateUrl && rawUrl === candidateUrl) ||
          (needle && candidateTitle && candidateTitle === needle)
        ) {
          targetId = d.id;
          break;
        }
      }
    }
    if (!targetId) {
      throw new Error(`Could not locate existing record for "${params.matchTitle}" in ${colName}.`);
    }

    // Merge only non-empty incoming fields so existing data is never accidentally wiped
    const cleanPatch: Record<string, unknown> = { updatedAt: now };
    for (const [k, v] of Object.entries(params.patch)) {
      if (v === undefined || v === null || k === 'id' || k === 'createdAt') continue;
      if (typeof v === 'string' && !v.trim()) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      cleanPatch[k] = v;
    }

    const batch = writeBatch(this.fb.db);
    batch.update(adminDoc(this.fb.db, colName, targetId), cleanPatch);
    if (params.collector === 'news') {
      const artPatch: Record<string, unknown> = { updatedAt: now };
      if (cleanPatch['headline']) artPatch['title'] = cleanPatch['headline'];
      if (cleanPatch['excerpt']) artPatch['description'] = cleanPatch['excerpt'];
      if (cleanPatch['thumbnailUrl']) artPatch['thumbnailUrl'] = cleanPatch['thumbnailUrl'];
      if (cleanPatch['sourceUrl']) artPatch['originalUrl'] = cleanPatch['sourceUrl'];
      if (cleanPatch['category']) artPatch['categoryId'] = cleanPatch['category'];
      if (cleanPatch['isBreaking'] !== undefined) artPatch['isBreaking'] = cleanPatch['isBreaking'];
      batch.set(adminDoc(this.fb.db, 'newsArticles', targetId), artPatch, { merge: true });
    }
    addCmsAuditLogToBatch(batch, this.fb.db, {
      actorUid: staff.uid,
      actorCmsRole: staff.cmsRole,
      action: 'cms_discovery_record_updated',
      targetCollection: colName,
      targetId,
      summary: `Updated existing ${colName}/${targetId} ("${params.matchTitle}") from Data Discovery`,
      nowMs: now,
    });
    await batch.commit();
    this.store?.dispatch(WebCacheActions.invalidateFeedCaches());
    return { targetCollection: colName, targetId };
  }

  async discoverWithAi(input: {
    prompt: string;
    targetCollector: string;
    useSearchGrounding: boolean;
    sourceUrls?: string[];
    localityMode?: 'strict' | 'nearby' | 'district';
    localityId?: string;
    localityName?: string;
    talukaName?: string;
    districtName?: string;
    recency?: string;
    maxItems?: number;
    evidenceMode?: 'original_required' | 'official_preferred' | 'allow_secondary';
    minQualityScore?: number;
  }): Promise<{
    jsonText: string;
    model: string;
    grounded: boolean;
    fallbackFromGrounded?: boolean;
    groundingSources: Array<{ title: string; url: string }>;
    stageCounts?: {
      returned: number;
      parsed: number;
      validUrl: number;
      passedScore: number;
      notDuplicate: number;
    };
    verification?: Array<{
      title: string;
      collector: string;
      url: string | null;
      score: number;
      status: 'verified' | 'needs_review' | 'low_confidence' | 'rejected';
      reasons: string[];
      sourceReachable: boolean | null;
      localityConfirmed: boolean | null;
    }>;
    verificationSummary?: {
      total: number;
      verified: number;
      needsReview: number;
      lowConfidence: number;
      rejected: number;
    };
  }> {
    return this.fb.callWorker('/v1/admin/cms/ai-discover', input, 'POST');
  }

  async verifyJsonWithAi(input: {
    jsonText: string;
    targetCollector: string;
  }): Promise<{
    overallStatus: 'verified' | 'needs_review' | 'issues_found';
    summary: string;
    issues: Array<{
      severity: 'error' | 'warning' | 'info';
      collector: string;
      itemTitle: string;
      field: string;
      message: string;
      suggestion?: string;
    }>;
    fixedJsonText: string | null;
    model: string;
    verification: Array<{
      title: string;
      collector: string;
      url: string | null;
      score: number;
      status: 'verified' | 'needs_review' | 'low_confidence' | 'rejected';
      reasons: string[];
      sourceReachable: boolean | null;
      localityConfirmed: boolean | null;
    }>;
    verificationSummary: {
      total: number;
      verified: number;
      needsReview: number;
      lowConfidence: number;
      rejected: number;
    };
  }> {
    return this.fb.callWorker('/v1/admin/cms/ai-verify', input, 'POST');
  }
}
