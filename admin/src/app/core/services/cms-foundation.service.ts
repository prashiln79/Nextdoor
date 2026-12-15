import { Injectable, inject } from '@angular/core';
import { getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  type CmsAdminUserRecord,
  type CmsAuditLogRecord,
  type CmsCategoryRecord,
  type CmsRole,
  type CmsRoleDefinition,
  type CmsSourceRegistryRecord,
  type Locality,
  type LocationAliasRecord,
  type SupportedLanguage,
} from '../../shared';
import { FirebaseService } from '../firebase/firebase.service';
import { adminCollection } from '../firebase/firestore-paths';

@Injectable({ providedIn: 'root' })
export class CmsFoundationService {
  private readonly fb = inject(FirebaseService);

  async fetchRolesAndLanguages(): Promise<{
    roles: CmsRoleDefinition[];
    languages: Array<{ code: string; label: string; nativeLabel: string; active: boolean }>;
  }> {
    return this.fb.callWorker('/v1/admin/cms/roles', undefined, 'GET');
  }

  async bootstrapPhase1(): Promise<{
    ok: boolean;
    rolesCount: number;
    categoriesCount: number;
    sourcesSeeded: number;
  }> {
    return this.fb.callWorker('/v1/admin/cms/bootstrap', {}, 'POST');
  }

  async fetchStaffMembers(): Promise<CmsAdminUserRecord[]> {
    try {
      const res = await this.fb.callWorker<{ items: CmsAdminUserRecord[] }>(
        '/v1/admin/cms/staff',
        undefined,
        'GET'
      );
      return res.items;
    } catch {
      const snap = await getDocs(query(adminCollection(this.fb.db, 'cmsAdminUsers'), limit(150)));
      return snap.docs.map((d) => d.data() as CmsAdminUserRecord);
    }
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
    try {
      const res = await this.fb.callWorker<{ items: CmsCategoryRecord[] }>(
        '/v1/admin/cms/categories',
        undefined,
        'GET'
      );
      return res.items;
    } catch {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'cmsContentCategories'), limit(100))
      );
      return snap.docs.map((d) => d.data() as CmsCategoryRecord);
    }
  }

  async saveCategory(payload: Partial<CmsCategoryRecord>): Promise<CmsCategoryRecord> {
    const res = await this.fb.callWorker<{ category: CmsCategoryRecord }>(
      '/v1/admin/cms/categories',
      payload,
      'POST'
    );
    return res.category;
  }

  async fetchLocationAliases(): Promise<LocationAliasRecord[]> {
    try {
      const res = await this.fb.callWorker<{ aliases: LocationAliasRecord[] }>(
        '/v1/admin/cms/locations',
        undefined,
        'GET'
      );
      return res.aliases;
    } catch {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'cmsLocationAliases'), limit(200))
      );
      return snap.docs.map((d) => d.data() as LocationAliasRecord);
    }
  }

  async upsertLocationNode(payload: Partial<Locality> & { id: string; name: string }): Promise<Locality> {
    const res = await this.fb.callWorker<{ location: Locality }>(
      '/v1/admin/cms/locations',
      payload,
      'POST'
    );
    return res.location;
  }

  async addLocationAlias(
    locationId: string,
    payload: {
      alias: string;
      language: SupportedLanguage;
      aliasType: LocationAliasRecord['aliasType'];
    }
  ): Promise<LocationAliasRecord> {
    const res = await this.fb.callWorker<{ alias: LocationAliasRecord }>(
      `/v1/admin/cms/locations/${encodeURIComponent(locationId)}/aliases`,
      payload,
      'POST'
    );
    return res.alias;
  }

  async fetchCmsSources(): Promise<CmsSourceRegistryRecord[]> {
    const res = await this.fb.callWorker<{ items: CmsSourceRegistryRecord[] }>(
      '/v1/admin/cms/sources',
      undefined,
      'GET'
    );
    return res.items;
  }

  async fetchCmsAuditLogs(): Promise<CmsAuditLogRecord[]> {
    try {
      const res = await this.fb.callWorker<{ items: CmsAuditLogRecord[] }>(
        '/v1/admin/cms/audit-logs',
        undefined,
        'GET'
      );
      return res.items;
    } catch {
      const snap = await getDocs(
        query(adminCollection(this.fb.db, 'cmsAuditLogs'), orderBy('createdAt', 'desc'), limit(100))
      ).catch(() => getDocs(query(adminCollection(this.fb.db, 'cmsAuditLogs'), limit(100))));
      return snap.docs.map((d) => d.data() as CmsAuditLogRecord);
    }
  }

  // ── Phase 2 Content Studio & Editorial Workflow ─────────────────────────

  async fetchContentList(filters?: {
    contentType?: string;
    workflowState?: string;
    localityId?: string;
    search?: string;
  }): Promise<Record<string, unknown>[]> {
    const params = new URLSearchParams();
    if (filters?.contentType) params.set('contentType', filters.contentType);
    if (filters?.workflowState) params.set('workflowState', filters.workflowState);
    if (filters?.localityId) params.set('localityId', filters.localityId);
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    const res = await this.fb.callWorker<{ items: Record<string, unknown>[] }>(
      `/v1/admin/cms/content${qs ? `?${qs}` : ''}`,
      undefined,
      'GET'
    );
    return res.items;
  }

  async fetchContentItem(id: string): Promise<Record<string, unknown>> {
    const res = await this.fb.callWorker<{ item: Record<string, unknown> }>(
      `/v1/admin/cms/content/${encodeURIComponent(id)}`,
      undefined,
      'GET'
    );
    return res.item;
  }

  async saveContentDraft(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await this.fb.callWorker<{ item: Record<string, unknown> }>(
      '/v1/admin/cms/content',
      payload,
      'POST'
    );
    return res.item;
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
    const res = await this.fb.callWorker<{ item: Record<string, unknown> }>(
      `/v1/admin/cms/content/${encodeURIComponent(id)}/transition`,
      payload,
      'POST'
    );
    return res.item;
  }

  async fetchContentVersions(id: string): Promise<Record<string, unknown>[]> {
    const res = await this.fb.callWorker<{ items: Record<string, unknown>[] }>(
      `/v1/admin/cms/content/${encodeURIComponent(id)}/versions`,
      undefined,
      'GET'
    );
    return res.items;
  }

  // ── Phase 3-6: Clusters, Events, Contributors, Moderation, Analytics & AI ──

  async fetchClusters(): Promise<Record<string, unknown>[]> {
    const res = await this.fb.callWorker<{ items: Record<string, unknown>[] }>(
      '/v1/admin/cms/clusters',
      undefined,
      'GET'
    );
    return res.items;
  }

  async rebuildClusters(): Promise<{ count: number }> {
    return this.fb.callWorker('/v1/admin/cms/clusters/rebuild', {}, 'POST');
  }

  async fetchEvents(): Promise<{
    series: Record<string, unknown>[];
    occurrences: Record<string, unknown>[];
  }> {
    return this.fb.callWorker('/v1/admin/cms/events', undefined, 'GET');
  }

  async seedGoaFestivals(): Promise<{ seeded: number }> {
    return this.fb.callWorker('/v1/admin/cms/events/seed-goa', {}, 'POST');
  }

  async saveEvent(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.fb.callWorker('/v1/admin/cms/events', payload, 'POST');
  }

  async fetchContributors(): Promise<Record<string, unknown>[]> {
    const res = await this.fb.callWorker<{ items: Record<string, unknown>[] }>(
      '/v1/admin/cms/contributors',
      undefined,
      'GET'
    );
    return res.items;
  }

  async saveContributor(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.fb.callWorker('/v1/admin/cms/contributors', payload, 'POST');
  }

  async fetchModerationCases(): Promise<Record<string, unknown>[]> {
    const res = await this.fb.callWorker<{ items: Record<string, unknown>[] }>(
      '/v1/admin/cms/moderation-cases',
      undefined,
      'GET'
    );
    return res.items;
  }

  async fetchAnalytics(): Promise<Record<string, number>> {
    return this.fb.callWorker('/v1/admin/cms/analytics', undefined, 'GET');
  }

  async suggestAiDraft(payload: { title: string; body: string }): Promise<Record<string, unknown>> {
    return this.fb.callWorker('/v1/admin/cms/ai/suggest', payload, 'POST');
  }

  async fetchCostStatus(): Promise<Record<string, unknown>> {
    return this.fb.callWorker('/v1/admin/cms/cost-status', undefined, 'GET');
  }
}
