import {
  buildUserTokenFirestoreAuth,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreSetDoc,
  setFirebaseCustomClaimsViaRest,
} from './firebaseRestAdmin';
import { extractBearerToken, type CmsRole, type VerifiedFirebaseUser } from './firebaseAuth';
import {
  CMS_ROLE_DESCRIPTIONS,
  CMS_ROLE_LABELS,
  CMS_ROLE_PERMISSIONS,
  SUPPORTED_CMS_LANGUAGES,
  VERIFIED_GOA_SOURCE_SEED_LIST,
  assertCmsPermission,
  buildDefaultCmsCategories,
  canAssignCmsRole,
  mapCmsRoleToLegacyUserRole,
  resolveEffectiveCmsRoleForUser,
  type CmsCategorySeedDoc,
  type VerifiedGoaSourceSeedRecord,
} from './cmsFoundation';
import { PolicyError } from './mediaPolicy';
import { assertSafeExternalUrl } from './urlSecurity';
import {
  buildMobileAlertProjection,
  buildMobileNewsProjection,
  sanitizeCmsContentInput,
  validateContentTransition,
  type CmsContentDocument,
  type CmsContentVersionDocument,
  type CmsWorkflowState,
} from './cmsContentEngine';
import {
  GOA_ANNUAL_FESTIVALS_SEED,
  buildAiEditorialSuggestion,
  buildStoryClusters,
  requiresSensitiveEscalation,
  type StoryClusterSummary,
} from './cmsPhase3to6';
import type { WorkerEnv } from '../types/env';

type JsonResponder = (
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>
) => Response;

async function parseJson<T>(request: Request): Promise<T> {
  const raw = await request.text();
  if (!raw.trim()) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new PolicyError(400, 'Request body must be valid JSON.');
  }
}

async function resolveFirestoreAuth(request: Request, env: WorkerEnv): Promise<string> {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return env.FIREBASE_SERVICE_ACCOUNT_JSON;
  }
  const idToken = extractBearerToken(request);
  return buildUserTokenFirestoreAuth(env.FIREBASE_PROJECT_ID, idToken);
}

async function writeCmsAuditLog(params: {
  saJson: string;
  actorUid: string;
  actorCmsRole: CmsRole | 'system';
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const now = Date.now();
  const id = `cmsaudit_${now}_${crypto.randomUUID().slice(0, 6)}`;
  await firestoreSetDoc(params.saJson, 'cmsAuditLogs', id, {
    id,
    actorUid: params.actorUid,
    actorCmsRole: params.actorCmsRole,
    action: params.action,
    targetCollection: params.targetCollection,
    targetId: params.targetId,
    summary: params.summary.slice(0, 500),
    createdAt: now,
  }).catch(() => undefined);
}

export async function handleCmsFoundationRoutes(params: {
  request: Request;
  env: WorkerEnv;
  user: VerifiedFirebaseUser;
  pathname: string;
  respond: JsonResponder;
}): Promise<Response | null> {
  const { request, env, user, pathname, respond } = params;
  if (!pathname.startsWith('/v1/admin/cms/')) {
    return null;
  }

  const saJson = await resolveFirestoreAuth(request, env);

  // 1. Current staff role & permissions matrix
  if (request.method === 'GET' && pathname === '/v1/admin/cms/me') {
    const effectiveRole = assertCmsPermission(user, 'view_dashboard');
    return respond(200, {
      uid: user.uid,
      email: user.email,
      legacyRole: user.role,
      cmsRole: effectiveRole,
      permissions: CMS_ROLE_PERMISSIONS[effectiveRole],
    });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/cms/roles') {
    assertCmsPermission(user, 'view_dashboard');
    const roles = (Object.keys(CMS_ROLE_PERMISSIONS) as CmsRole[]).map((roleId) => ({
      id: roleId,
      label: CMS_ROLE_LABELS[roleId],
      description: CMS_ROLE_DESCRIPTIONS[roleId],
      permissions: CMS_ROLE_PERMISSIONS[roleId],
      legacyClaimRole: mapCmsRoleToLegacyUserRole(roleId),
    }));
    return respond(200, { roles, languages: SUPPORTED_CMS_LANGUAGES });
  }

  // 2. Bootstrap Phase 1 normalized foundation collections in Firestore (idempotent)
  if (request.method === 'POST' && pathname === '/v1/admin/cms/bootstrap') {
    const actorRole = assertCmsPermission(user, 'manage_system_settings');
    const now = Date.now();
    const roleIds = Object.keys(CMS_ROLE_PERMISSIONS) as CmsRole[];
    for (const roleId of roleIds) {
      await firestoreSetDoc(saJson, 'cmsRoles', roleId, {
        id: roleId,
        label: CMS_ROLE_LABELS[roleId],
        description: CMS_ROLE_DESCRIPTIONS[roleId],
        permissions: [...CMS_ROLE_PERMISSIONS[roleId]],
        legacyClaimRole: mapCmsRoleToLegacyUserRole(roleId),
        updatedAt: now,
      });
    }

    const categories = buildDefaultCmsCategories(now);
    for (const cat of categories) {
      const existing = await firestoreGetDoc<CmsCategorySeedDoc>(
        saJson,
        'cmsContentCategories',
        cat.id
      ).catch(() => null);
      if (!existing) {
        await firestoreSetDoc(saJson, 'cmsContentCategories', cat.id, cat);
      }
    }

    let sourcesSeeded = 0;
    for (const src of VERIFIED_GOA_SOURCE_SEED_LIST) {
      const existing = await firestoreGetDoc<VerifiedGoaSourceSeedRecord>(
        saJson,
        'cmsSources',
        src.id
      ).catch(() => null);
      if (!existing) {
        await firestoreSetDoc(saJson, 'cmsSources', src.id, {
          ...src,
          createdBy: user.uid,
          createdAt: now,
          updatedAt: now,
        });
        sourcesSeeded += 1;
      }
    }

    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_phase1_bootstrapped',
      targetCollection: 'cmsRoles',
      targetId: 'global',
      summary: `Seeded ${roleIds.length} roles, ${categories.length} categories, ${sourcesSeeded} Goa sources`,
    });

    return respond(200, {
      ok: true,
      rolesCount: roleIds.length,
      categoriesCount: categories.length,
      sourcesSeeded,
    });
  }

  // 3. Staff & RBAC assignment
  if (request.method === 'GET' && pathname === '/v1/admin/cms/staff') {
    const actorRole = resolveEffectiveCmsRoleForUser(user);
    if (
      !actorRole ||
      (!CMS_ROLE_PERMISSIONS[actorRole].includes('manage_roles') &&
        !CMS_ROLE_PERMISSIONS[actorRole].includes('view_audit_logs'))
    ) {
      throw new PolicyError(403, 'Insufficient permissions to inspect CMS staff.');
    }
    const items = await firestoreListCollection<Record<string, unknown>>(saJson, 'cmsAdminUsers', 200);
    return respond(200, { items });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/staff/assign') {
    const actorRole = assertCmsPermission(user, 'manage_roles');
    const body = await parseJson<{
      uid?: string;
      email?: string | null;
      displayName?: string;
      cmsRole?: CmsRole;
      assignedLocalityIds?: string[];
      isActive?: boolean;
    }>(request);

    const targetUid = body.uid?.trim();
    if (!targetUid) {
      throw new PolicyError(400, 'uid is required.');
    }
    const targetRole = body.cmsRole;
    if (!targetRole || !(targetRole in CMS_ROLE_PERMISSIONS)) {
      throw new PolicyError(400, 'Valid cmsRole is required.');
    }
    if (!canAssignCmsRole(actorRole, targetRole)) {
      throw new PolicyError(
        403,
        `Role "${actorRole}" is not authorized to assign "${targetRole}".`
      );
    }

    const legacyRole = mapCmsRoleToLegacyUserRole(targetRole);
    const now = Date.now();
    const isActive = body.isActive !== false;
    const record = {
      uid: targetUid,
      email: body.email?.trim() || null,
      displayName: body.displayName?.trim() || 'Goa Connect Staff',
      cmsRole: targetRole,
      legacyRole,
      assignedLocalityIds: Array.isArray(body.assignedLocalityIds)
        ? body.assignedLocalityIds
        : ['loc_in_ga_sg_ponda'],
      isActive,
      assignedBy: user.uid,
      createdAt: now,
      updatedAt: now,
    };

    await firestoreSetDoc(saJson, 'cmsAdminUsers', targetUid, record);

    let claimsSynced = false;
    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      await setFirebaseCustomClaimsViaRest(env.FIREBASE_SERVICE_ACCOUNT_JSON, targetUid, {
        role: isActive ? legacyRole : 'user',
        cmsRole: isActive ? targetRole : null,
        accountStatus: isActive ? 'active' : 'suspended',
      });
      claimsSynced = true;
    }

    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_staff_role_assigned',
      targetCollection: 'cmsAdminUsers',
      targetId: targetUid,
      summary: `Assigned ${targetRole} (legacy=${legacyRole}, active=${isActive})`,
    });

    return respond(200, { staff: record, claimsSynced });
  }

  // 4. Configurable Categories
  if (request.method === 'GET' && pathname === '/v1/admin/cms/categories') {
    assertCmsPermission(user, 'view_dashboard');
    const existing = await firestoreListCollection<CmsCategorySeedDoc>(
      saJson,
      'cmsContentCategories',
      100
    );
    const items = existing.length > 0 ? existing : buildDefaultCmsCategories();
    items.sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
    return respond(200, { items, languages: SUPPORTED_CMS_LANGUAGES });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/categories') {
    const actorRole = assertCmsPermission(user, 'manage_system_settings');
    const body = await parseJson<Partial<CmsCategorySeedDoc>>(request);
    const name = body.name?.trim();
    if (!name || name.length < 2) {
      throw new PolicyError(400, 'Category name is required.');
    }
    const slug = (
      body.slug?.trim() ||
      name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    ).slice(0, 64);
    const id = body.id?.trim() || `cat_${slug.replace(/-/g, '_')}`;
    const now = Date.now();
    const record: CmsCategorySeedDoc = {
      id,
      slug,
      name,
      localizedNames: body.localizedNames ?? {},
      contentTypes: Array.isArray(body.contentTypes) && body.contentTypes.length > 0
        ? body.contentTypes
        : ['editorial_original', 'publisher_news'],
      mappedFeedCategory: body.mappedFeedCategory ?? 'local_news',
      requiresHumanVerification: Boolean(body.requiresHumanVerification),
      sortOrder: Number(body.sortOrder ?? 50),
      isActive: body.isActive !== false,
      updatedAt: now,
    };
    await firestoreSetDoc(saJson, 'cmsContentCategories', id, record);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_category_saved',
      targetCollection: 'cmsContentCategories',
      targetId: id,
      summary: `${record.name} (verify=${record.requiresHumanVerification})`,
    });
    return respond(200, { category: record });
  }

  // 5. Upgraded Goa Locality & Aliases Management
  if (request.method === 'GET' && pathname === '/v1/admin/cms/locations') {
    assertCmsPermission(user, 'view_dashboard');
    const [locations, aliases] = await Promise.all([
      firestoreListCollection<Record<string, unknown>>(saJson, 'localities', 500),
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsLocationAliases', 300),
    ]);
    return respond(200, { locations, aliases });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/locations') {
    const actorRole = assertCmsPermission(user, 'manage_localities');
    const body = await parseJson<Record<string, unknown>>(request);
    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!id || !name) {
      throw new PolicyError(400, 'Location id and name are required.');
    }
    const now = Date.now();
    const existing = await firestoreGetDoc<Record<string, unknown>>(saJson, 'localities', id).catch(
      () => null
    );
    const payload = {
      ...(existing ?? {}),
      ...body,
      id,
      name,
      boundaryVersion: Number(body.boundaryVersion ?? existing?.boundaryVersion ?? 1),
      updatedAt: now,
      createdAt: Number(existing?.createdAt ?? now),
    };
    await firestoreSetDoc(saJson, 'localities', id, payload);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_location_saved',
      targetCollection: 'localities',
      targetId: id,
      summary: `${name} (${String(body.entityType ?? body.level ?? 'location')})`,
    });
    return respond(200, { location: payload });
  }

  const aliasMatch = /^\/v1\/admin\/cms\/locations\/([^/]+)\/aliases$/.exec(pathname);
  if (request.method === 'POST' && aliasMatch) {
    const actorRole = assertCmsPermission(user, 'manage_localities');
    const locationId = decodeURIComponent(aliasMatch[1]!);
    const body = await parseJson<{
      alias?: string;
      language?: 'en' | 'kok' | 'mr' | 'hi';
      aliasType?: 'traditional_name' | 'panchayat' | 'colony' | 'spelling_variant' | 'legacy_id';
    }>(request);
    const aliasText = body.alias?.trim();
    if (!aliasText || aliasText.length < 2) {
      throw new PolicyError(400, 'Alias text is required.');
    }
    const now = Date.now();
    const id = `loc_alias_${now}_${crypto.randomUUID().slice(0, 6)}`;
    const record = {
      id,
      locationId,
      alias: aliasText,
      language: body.language ?? 'en',
      aliasType: body.aliasType ?? 'traditional_name',
      createdBy: user.uid,
      createdAt: now,
    };
    await firestoreSetDoc(saJson, 'cmsLocationAliases', id, record);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_location_alias_added',
      targetCollection: 'cmsLocationAliases',
      targetId: id,
      summary: `${locationId} += "${aliasText}" (${record.language})`,
    });
    return respond(201, { alias: record });
  }

  // 6. Upgraded Source Registry
  if (request.method === 'GET' && pathname === '/v1/admin/cms/sources') {
    assertCmsPermission(user, 'view_dashboard');
    const items = await firestoreListCollection<Record<string, unknown>>(saJson, 'cmsSources', 200);
    return respond(200, {
      items: items.length > 0 ? items : VERIFIED_GOA_SOURCE_SEED_LIST,
      hasCustomRecords: items.length > 0,
    });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/sources') {
    const actorRole = assertCmsPermission(user, 'manage_sources');
    const body = await parseJson<Partial<VerifiedGoaSourceSeedRecord> & { id?: string }>(request);
    const name = body.name?.trim();
    const websiteUrl = body.websiteUrl?.trim();
    if (!name || !websiteUrl) {
      throw new PolicyError(400, 'Source name and websiteUrl are required.');
    }
    assertSafeExternalUrl(websiteUrl);
    if (body.feedUrl && body.feedUrl.trim()) {
      assertSafeExternalUrl(body.feedUrl.trim());
    }
    if (body.apiEndpoint && body.apiEndpoint.trim()) {
      assertSafeExternalUrl(body.apiEndpoint.trim());
    }

    const now = Date.now();
    const id =
      body.id?.trim() ||
      `cmssrc_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32)}_${now.toString(36)}`;
    const existing = await firestoreGetDoc<Record<string, unknown>>(saJson, 'cmsSources', id).catch(
      () => null
    );

    const record = {
      id,
      publisherId: body.publisherId ?? null,
      name,
      sourceType: body.sourceType ?? 'news_publisher',
      websiteUrl,
      feedUrl: body.feedUrl?.trim() || null,
      apiEndpoint: body.apiEndpoint?.trim() || null,
      logoUrl: body.logoUrl?.trim() || null,
      languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['en'],
      localityIds: Array.isArray(body.localityIds) && body.localityIds.length > 0
        ? body.localityIds
        : ['loc_in_ga_sg_ponda'],
      categoryIds: Array.isArray(body.categoryIds) ? body.categoryIds : ['cat_local_news'],
      ingestionMethod: body.ingestionMethod ?? (body.feedUrl ? 'rss' : 'manual_monitor'),
      fetchFrequencyMinutes: Math.max(15, Math.min(1440, Number(body.fetchFrequencyMinutes ?? 60))),
      copyrightPolicy: body.copyrightPolicy ?? 'link_and_excerpt_only',
      attributionRequirement: body.attributionRequirement?.trim() || `Cite ${name} with original URL.`,
      verificationStatus: body.verificationStatus ?? 'pending',
      trustLevel: body.trustLevel ?? 'UNVERIFIED',
      publishingMode: body.publishingMode ?? 'REVIEW_REQUIRED',
      isActive: body.isActive !== false,
      lastSuccessfulFetchAt: existing?.lastSuccessfulFetchAt ?? null,
      lastError: existing?.lastError ?? null,
      itemsCollectedCount: Number(existing?.itemsCollectedCount ?? 0),
      createdBy: String(existing?.createdBy ?? user.uid),
      createdAt: Number(existing?.createdAt ?? now),
      updatedAt: now,
    };

    await firestoreSetDoc(saJson, 'cmsSources', id, record);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_source_saved',
      targetCollection: 'cmsSources',
      targetId: id,
      summary: `${name} (${record.sourceType}, method=${record.ingestionMethod})`,
    });
    return respond(200, { source: record });
  }

  // 7. CMS Content Studio & Editorial Workflow (Phase 2)
  if (request.method === 'GET' && pathname === '/v1/admin/cms/content') {
    assertCmsPermission(user, 'view_dashboard');
    const url = new URL(request.url);
    const contentType = url.searchParams.get('contentType')?.trim() || '';
    const workflowState = url.searchParams.get('workflowState')?.trim() || '';
    const localityId = url.searchParams.get('localityId')?.trim() || '';
    const search = url.searchParams.get('search')?.trim().toLowerCase() || '';

    let items = await firestoreListCollection<CmsContentDocument>(saJson, 'cmsContent', 250);
    if (contentType) {
      items = items.filter((i) => i.contentType === contentType);
    }
    if (workflowState) {
      items = items.filter((i) => i.workflowState === workflowState);
    }
    if (localityId) {
      items = items.filter(
        (i) => i.primaryLocalityId === localityId || i.localityIds.includes(localityId)
      );
    }
    if (search) {
      items = items.filter(
        (i) =>
          i.title.toLowerCase().includes(search) ||
          i.summary.toLowerCase().includes(search) ||
          (i.sourceAttribution ?? '').toLowerCase().includes(search)
      );
    }
    items.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    return respond(200, { items });
  }

  const contentDetailMatch = /^\/v1\/admin\/cms\/content\/([^/]+)$/.exec(pathname);
  if (request.method === 'GET' && contentDetailMatch) {
    assertCmsPermission(user, 'view_dashboard');
    const contentId = decodeURIComponent(contentDetailMatch[1]!);
    const item = await firestoreGetDoc<CmsContentDocument>(saJson, 'cmsContent', contentId);
    if (!item || !item.id) {
      throw new PolicyError(404, `Content "${contentId}" not found.`);
    }
    return respond(200, { item });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/content') {
    const body = await parseJson<Partial<CmsContentDocument> & { changeNote?: string }>(request);
    const existing =
      body.id && body.id.trim()
        ? await firestoreGetDoc<CmsContentDocument>(saJson, 'cmsContent', body.id.trim()).catch(
            () => null
          )
        : null;
    const actorRole = assertCmsPermission(
      user,
      existing ? 'edit_content' : 'create_editorial_content'
    );

    const nextDoc = sanitizeCmsContentInput({
      input: body,
      existing,
      uid: user.uid,
    });

    await firestoreSetDoc(saJson, 'cmsContent', nextDoc.id, nextDoc);

    const versionId = `${nextDoc.id}_v${nextDoc.currentVersion}`;
    const versionDoc: CmsContentVersionDocument = {
      id: versionId,
      contentId: nextDoc.id,
      version: nextDoc.currentVersion,
      workflowState: nextDoc.workflowState,
      title: nextDoc.title,
      summary: nextDoc.summary,
      body: nextDoc.body,
      localityIds: nextDoc.localityIds,
      templateFields: nextDoc.templateFields,
      editedBy: user.uid,
      editedByRole: actorRole,
      changeNote: body.changeNote?.trim() || (existing ? 'Updated draft' : 'Created draft'),
      createdAt: nextDoc.updatedAt,
    };
    await firestoreSetDoc(saJson, 'cmsContentVersions', versionId, versionDoc);

    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: existing ? 'cms_content_updated' : 'cms_content_created',
      targetCollection: 'cmsContent',
      targetId: nextDoc.id,
      summary: `${nextDoc.contentType} v${nextDoc.currentVersion}: ${nextDoc.title}`,
    });

    return respond(existing ? 200 : 201, { item: nextDoc, version: versionDoc });
  }

  const transitionMatch = /^\/v1\/admin\/cms\/content\/([^/]+)\/transition$/.exec(pathname);
  if (request.method === 'POST' && transitionMatch) {
    const contentId = decodeURIComponent(transitionMatch[1]!);
    const body = await parseJson<{
      targetState?: CmsWorkflowState;
      verifyNow?: boolean;
      scheduledAt?: number | null;
      note?: string;
    }>(request);

    if (!body.targetState) {
      throw new PolicyError(400, 'targetState is required.');
    }

    const existing = await firestoreGetDoc<CmsContentDocument>(saJson, 'cmsContent', contentId);
    if (!existing || !existing.id) {
      throw new PolicyError(404, `Content "${contentId}" not found.`);
    }

    const { effectiveRole, verifiedBy, verifiedAt } = validateContentTransition({
      user,
      doc: existing,
      targetState: body.targetState,
      verifyNow: body.verifyNow,
    });

    const now = Date.now();
    const nextVersion = existing.currentVersion + 1;
    const updated: CmsContentDocument = {
      ...existing,
      workflowState: body.targetState,
      verifiedBy,
      verifiedAt,
      scheduledAt:
        body.targetState === 'scheduled'
          ? body.scheduledAt ?? existing.scheduledAt ?? now + 3600_000
          : existing.scheduledAt,
      publishedAt:
        body.targetState === 'published' ? existing.publishedAt ?? now : existing.publishedAt,
      currentVersion: nextVersion,
      updatedBy: user.uid,
      updatedAt: now,
    };

    await firestoreSetDoc(saJson, 'cmsContent', contentId, updated);

    const versionId = `${contentId}_v${nextVersion}`;
    await firestoreSetDoc(saJson, 'cmsContentVersions', versionId, {
      id: versionId,
      contentId,
      version: nextVersion,
      workflowState: updated.workflowState,
      title: updated.title,
      summary: updated.summary,
      body: updated.body,
      localityIds: updated.localityIds,
      templateFields: updated.templateFields,
      editedBy: user.uid,
      editedByRole: effectiveRole,
      changeNote: body.note?.trim() || `Transition -> ${body.targetState}`,
      createdAt: now,
    });

    const pubHistId = `pubhist_${now}_${crypto.randomUUID().slice(0, 6)}`;
    await firestoreSetDoc(saJson, 'cmsPublicationHistory', pubHistId, {
      id: pubHistId,
      contentId,
      fromState: existing.workflowState,
      toState: body.targetState,
      actorUid: user.uid,
      actorRole: effectiveRole,
      note: body.note?.trim() || '',
      createdAt: now,
    });

    // Mobile backward-compatible projection when published, archived, or expired
    if (
      body.targetState === 'published' ||
      body.targetState === 'archived' ||
      body.targetState === 'expired'
    ) {
      if (updated.contentType === 'public_alert') {
        const alertProj = buildMobileAlertProjection(updated, now);
        await firestoreSetDoc(saJson, 'localityAlerts', String(alertProj.id), alertProj);
      } else {
        const newsProj = buildMobileNewsProjection(updated, now);
        await firestoreSetDoc(saJson, 'news', String(newsProj.id), newsProj);
      }
    }

    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: effectiveRole,
      action: `cms_content_${body.targetState}`,
      targetCollection: 'cmsContent',
      targetId: contentId,
      summary: `${existing.workflowState} -> ${body.targetState}: ${updated.title}`,
    });

    return respond(200, { item: updated });
  }

  const versionsMatch = /^\/v1\/admin\/cms\/content\/([^/]+)\/versions$/.exec(pathname);
  if (request.method === 'GET' && versionsMatch) {
    assertCmsPermission(user, 'view_dashboard');
    const contentId = decodeURIComponent(versionsMatch[1]!);
    const all = await firestoreListCollection<CmsContentVersionDocument>(
      saJson,
      'cmsContentVersions',
      250
    );
    const items = all
      .filter((v) => v.contentId === contentId)
      .sort((a, b) => b.version - a.version);
    return respond(200, { items });
  }

  // 8. Phase 3: Story Clustering & Source Health
  if (request.method === 'GET' && pathname === '/v1/admin/cms/clusters') {
    assertCmsPermission(user, 'view_dashboard');
    const items = await firestoreListCollection<StoryClusterSummary>(
      saJson,
      'cmsStoryClusters',
      100
    );
    items.sort((a, b) => (b.sourceCount ?? 1) - (a.sourceCount ?? 1));
    return respond(200, { items });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/clusters/rebuild') {
    const actorRole = assertCmsPermission(user, 'approve_news_content');
    const articles = await firestoreListCollection<Record<string, unknown>>(
      saJson,
      'newsArticles',
      200
    );
    const candidates = articles
      .filter((a) => typeof a['id'] === 'string' && typeof a['title'] === 'string')
      .map((a) => ({
        id: String(a['id']),
        title: String(a['title']),
        localityIds: Array.isArray(a['localityIds']) ? (a['localityIds'] as string[]) : ['loc_in_ga'],
        publishedAt: Number(a['originalPublishedAt'] ?? a['importedAt'] ?? Date.now()),
        sourceName: String(a['publisherName'] ?? ''),
      }));
    const clusters = buildStoryClusters(candidates);
    for (const c of clusters.slice(0, 60)) {
      await firestoreSetDoc(saJson, 'cmsStoryClusters', c.id, c);
    }
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_clusters_rebuilt',
      targetCollection: 'cmsStoryClusters',
      targetId: 'batch',
      summary: `Built ${clusters.length} story clusters from ${candidates.length} articles`,
    });
    return respond(200, { count: clusters.length, items: clusters });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/cms/sources/health') {
    assertCmsPermission(user, 'view_dashboard');
    const [cmsSources, newsSources] = await Promise.all([
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsSources', 150),
      firestoreListCollection<Record<string, unknown>>(saJson, 'publisherSources', 150),
    ]);
    return respond(200, {
      cmsSourcesCount: cmsSources.length,
      publisherSourcesCount: newsSources.length,
      failingSources: newsSources.filter((s) => Number(s['consecutiveFailures'] ?? 0) > 0),
    });
  }

  // 9. Phase 4: Goa Annual Events & Festivals
  if (request.method === 'GET' && pathname === '/v1/admin/cms/events') {
    assertCmsPermission(user, 'view_dashboard');
    const [series, occurrences] = await Promise.all([
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsEvents', 150),
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsEventOccurrences', 200),
    ]);
    return respond(200, { series, occurrences });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/events/seed-goa') {
    const actorRole = assertCmsPermission(user, 'manage_events');
    const now = Date.now();
    const year = new Date(now).getUTCFullYear();
    for (const evt of GOA_ANNUAL_FESTIVALS_SEED) {
      await firestoreSetDoc(saJson, 'cmsEvents', evt.id, {
        ...evt,
        createdBy: user.uid,
        updatedAt: now,
      });
      const occId = `${evt.id}_${year}`;
      const existingOcc = await firestoreGetDoc<Record<string, unknown>>(
        saJson,
        'cmsEventOccurrences',
        occId
      ).catch(() => null);
      if (!existingOcc) {
        await firestoreSetDoc(saJson, 'cmsEventOccurrences', occId, {
          id: occId,
          eventId: evt.id,
          eventName: evt.name,
          year,
          month: evt.typicalMonth,
          localityIds: evt.localityIds,
          confirmationStatus: evt.defaultConfirmationStatus,
          startDateIso: `${year}-${String(evt.typicalMonth).padStart(2, '0')}-01`,
          updatedAt: now,
        });
      }
    }
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_goa_festivals_seeded',
      targetCollection: 'cmsEvents',
      targetId: String(year),
      summary: `Seeded ${GOA_ANNUAL_FESTIVALS_SEED.length} recurring Goa festival series`,
    });
    return respond(200, { seeded: GOA_ANNUAL_FESTIVALS_SEED.length });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/events') {
    const actorRole = assertCmsPermission(user, 'manage_events');
    const body = await parseJson<{
      id?: string;
      name?: string;
      category?: string;
      recurrencePattern?: string;
      typicalMonth?: number;
      localityIds?: string[];
      description?: string;
    }>(request);
    const name = body.name?.trim();
    if (!name) throw new PolicyError(400, 'Event name is required.');
    const now = Date.now();
    const id = body.id?.trim() || `evt_${now.toString(36)}_${crypto.randomUUID().slice(0, 5)}`;
    const record = {
      id,
      name,
      category: body.category ?? 'cultural',
      recurrencePattern: body.recurrencePattern ?? 'one_time',
      typicalMonth: Number(body.typicalMonth ?? new Date(now).getUTCMonth() + 1),
      localityIds: Array.isArray(body.localityIds) && body.localityIds.length > 0
        ? body.localityIds
        : ['loc_in_ga_sg_ponda'],
      description: body.description?.trim() ?? '',
      createdBy: user.uid,
      updatedAt: now,
    };
    await firestoreSetDoc(saJson, 'cmsEvents', id, record);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_event_saved',
      targetCollection: 'cmsEvents',
      targetId: id,
      summary: record.name,
    });
    return respond(200, { event: record });
  }

  const occMatch = /^\/v1\/admin\/cms\/events\/([^/]+)\/occurrences$/.exec(pathname);
  if (request.method === 'POST' && occMatch) {
    assertCmsPermission(user, 'manage_events');
    const eventId = decodeURIComponent(occMatch[1]!);
    const body = await parseJson<{
      year?: number;
      month?: number;
      startDateIso?: string;
      confirmationStatus?: 'confirmed' | 'tentative' | 'organizer_confirmed';
      localityIds?: string[];
    }>(request);
    const year = Number(body.year ?? new Date().getUTCFullYear());
    const id = `${eventId}_${year}`;
    const record = {
      id,
      eventId,
      year,
      month: Number(body.month ?? 1),
      startDateIso: body.startDateIso ?? `${year}-01-01`,
      confirmationStatus: body.confirmationStatus ?? 'tentative',
      localityIds: Array.isArray(body.localityIds) ? body.localityIds : ['loc_in_ga_sg_ponda'],
      updatedBy: user.uid,
      updatedAt: Date.now(),
    };
    await firestoreSetDoc(saJson, 'cmsEventOccurrences', id, record);
    return respond(200, { occurrence: record });
  }

  // 10. Phase 5: Community Contributors & Sensitive Moderation Escalation
  if (request.method === 'GET' && pathname === '/v1/admin/cms/contributors') {
    assertCmsPermission(user, 'moderate_community');
    const items = await firestoreListCollection<Record<string, unknown>>(saJson, 'cmsContributors', 150);
    return respond(200, { items });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/contributors') {
    const actorRole = assertCmsPermission(user, 'moderate_community');
    const body = await parseJson<{
      uid?: string;
      displayName?: string;
      localityId?: string;
      roleTag?: 'field_reporter' | 'community_contributor' | 'ambassador';
      trustScore?: number;
    }>(request);
    const uid = body.uid?.trim();
    if (!uid) throw new PolicyError(400, 'Contributor uid is required.');
    const now = Date.now();
    const record = {
      uid,
      displayName: body.displayName?.trim() || 'Goa Contributor',
      localityId: body.localityId?.trim() || 'loc_in_ga_sg_ponda',
      roleTag: body.roleTag ?? 'field_reporter',
      trustScore: Math.max(0, Math.min(100, Number(body.trustScore ?? 60))),
      updatedAt: now,
    };
    await firestoreSetDoc(saJson, 'cmsContributors', uid, record);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_contributor_saved',
      targetCollection: 'cmsContributors',
      targetId: uid,
      summary: `${record.displayName} (${record.roleTag})`,
    });
    return respond(200, { contributor: record });
  }

  if (request.method === 'GET' && pathname === '/v1/admin/cms/moderation-cases') {
    assertCmsPermission(user, 'moderate_community');
    const items = await firestoreListCollection<Record<string, unknown>>(saJson, 'cmsModerationCases', 150);
    return respond(200, { items });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/moderation-cases') {
    const actorRole = assertCmsPermission(user, 'moderate_community');
    const body = await parseJson<{
      targetId?: string;
      title?: string;
      summary?: string;
      localityId?: string;
    }>(request);
    const title = body.title?.trim() || 'Community Submission';
    const esc = requiresSensitiveEscalation(`${title} ${body.summary ?? ''}`);
    const now = Date.now();
    const id = `modcase_${now.toString(36)}_${crypto.randomUUID().slice(0, 5)}`;
    const record = {
      id,
      targetId: body.targetId ?? id,
      title,
      summary: body.summary?.trim() ?? '',
      localityId: body.localityId ?? 'loc_in_ga_sg_ponda',
      status: esc.escalate ? 'escalated_to_editorial' : 'pending_review',
      matchedSensitiveKeywords: esc.matchedKeywords,
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
    };
    await firestoreSetDoc(saJson, 'cmsModerationCases', id, record);
    await writeCmsAuditLog({
      saJson,
      actorUid: user.uid,
      actorCmsRole: actorRole,
      action: 'cms_moderation_case_created',
      targetCollection: 'cmsModerationCases',
      targetId: id,
      summary: `${record.status}: ${title}`,
    });
    return respond(201, { moderationCase: record });
  }

  // 11. Phase 6: Editorial Analytics & AI-Assisted Triage
  if (request.method === 'GET' && pathname === '/v1/admin/cms/analytics') {
    assertCmsPermission(user, 'view_analytics');
    const [content, cases, events, sources] = await Promise.all([
      firestoreListCollection<CmsContentDocument>(saJson, 'cmsContent', 300),
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsModerationCases', 150),
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsEvents', 150),
      firestoreListCollection<Record<string, unknown>>(saJson, 'cmsSources', 150),
    ]);
    const published = content.filter((c) => c.workflowState === 'published');
    const pondaCoverage = published.filter(
      (c) =>
        c.primaryLocalityId.includes('ponda') ||
        c.localityIds.some((l) => l.includes('ponda'))
    ).length;

    return respond(200, {
      totalContent: content.length,
      publishedCount: published.length,
      pendingApprovalCount: content.filter((c) => c.workflowState === 'pending_approval').length,
      pondaPilotPublishedCount: pondaCoverage,
      moderationQueueCount: cases.filter((c) => c['status'] !== 'resolved').length,
      eventsCount: events.length,
      activeSourcesCount: sources.filter((s) => s['isActive'] !== false).length,
    });
  }

  if (request.method === 'POST' && pathname === '/v1/admin/cms/ai/suggest') {
    assertCmsPermission(user, 'create_editorial_content');
    const body = await parseJson<{ title?: string; body?: string }>(request);
    if (!body.title?.trim() && !body.body?.trim()) {
      throw new PolicyError(400, 'Provide title or body for AI draft suggestion.');
    }
    return respond(
      200,
      buildAiEditorialSuggestion({
        title: body.title ?? '',
        body: body.body ?? '',
      })
    );
  }

  // 12. CMS Audit Logs
  if (request.method === 'GET' && pathname === '/v1/admin/cms/audit-logs') {
    assertCmsPermission(user, 'view_audit_logs');
    const items = await firestoreListCollection<Record<string, unknown>>(saJson, 'cmsAuditLogs', 150);
    items.sort((a, b) => Number(b.createdAt ?? 0) - Number(a.createdAt ?? 0));
    return respond(200, { items });
  }

  return null;
}
