# Goa Connect CMS — Normalized Firestore Schema & Worker API Contracts (Phase 1)

## 1. Firestore Collection Model (`nextdoor/data/...`)

All CMS entities live under the existing `nextdoor/data/` namespace to remain compliant with the Firebase Spark plan and preserve mobile client backward compatibility (`mobile/` continues reading `nextdoor/data/news`, `nextdoor/data/posts`, `nextdoor/data/localities`, etc.).

### RBAC & Governance
- `nextdoor/data/cmsRoles/{roleId}` — 8 canonical CMS roles (`super_admin`, `admin`, `editor_in_chief`, `news_editor`, `content_editor`, `moderator`, `source_manager`, `analyst`) + permission lists (`CmsPermission[]`).
- `nextdoor/data/cmsAdminUsers/{uid}` — staff roster (`cmsRole`, legacy claim `role`, `assignedLocalityIds`, `isActive`, `assignedBy`).
- `nextdoor/data/cmsAuditLogs/{logId}` — immutable audit log for role changes, bootstraps, category updates, locality/alias mutations, and source updates.

### Goa 3-District Geography & Aliases
- `nextdoor/data/localities/{locationId}` — hierarchical locations with `parentId`, `ancestors[]`, `entityType` (`country | state | district | taluka | revenue_village | panchayat | municipality | town | ward | neighbourhood | landmark`), `localizedNames` (`kok`, `mr`, `hi`), `boundaryVersion`, `legacyIds`, and `pilotPriority` (Ponda pilot).
- `nextdoor/data/cmsLocationAliases/{aliasId}` — Konkani/Marathi/traditional village names, panchayat spans, colonies, and legacy boundary IDs mapped to canonical `locationId`s.
- **Official District Realignment**:
  - `loc_in_ga_ng` (**North Goa**, HQ Panaji): `Tiswadi`, `Bardez`, `Pernem`, `Bicholim`, `Sattari`.
  - `loc_in_ga_sg` (**South Goa**, HQ Margao): **`Ponda`** (shifted to South Goa), `Salcete`, `Mormugao`.
  - `loc_in_ga_kv` (**Kushavati**, HQ Quepem, notified 31 Dec 2025): `Quepem`, `Sanguem`, `Canacona`, `Dharbandora`.
  - Legacy prefix resolver (`resolveCanonicalLocalityId` / `expandLocalityIdsWithLegacy`) preserves backward compatibility for `loc_in_ga_ng_ponda*` and `loc_in_ga_sg_{quepem,sanguem,canacona,dharbandora}*`.

### Categories & Source Registry
- `nextdoor/data/cmsContentCategories/{categoryId}` — bilingual/trilingual categories (`name`, `localizedNames`, `contentTypes[]`, `mappedFeedCategory`, `requiresHumanVerification`).
- `nextdoor/data/cmsSources/{sourceId}` — typed source registry (`news_publisher`, `government_department`, `district_administration`, `police`, `weather_department`, `electricity_department`, `tourism_department`, `event_organizer`, `community_organization`, `manual_source`), explicit `copyrightPolicy`, `attributionRequirement`, `ingestionMethod`, verified `feedUrl` (null when portal lacks RSS), `trustLevel`, and `publishingMode`.

---

## 2. Role Permission Matrix (Server-Enforced in Worker)

| Role | `view_dashboard` | `manage_sources` | `approve_news_content` | `publish_official_notice` | `publish_public_alert` | `moderate_community` | `manage_localities` | `manage_roles` | `view_analytics` |
|---|---|---|---|---|---|---|---|---|---|
| `super_admin` | YES | YES | YES | YES | YES | YES | YES | YES | YES |
| `admin` | YES | YES | YES | YES | YES | YES | YES | YES (non-super) | YES |
| `editor_in_chief` | YES | YES | YES | YES | YES | YES | NO | NO | YES |
| `news_editor` | YES | NO (`trigger_ingestion` only) | YES | NO | NO | NO | NO | NO | YES |
| `content_editor` | YES | NO | NO (`create`/`edit` only) | NO | NO | NO | NO | NO | NO |
| `moderator` | YES | NO | NO | NO | NO | YES (+ `escalate_sensitive`) | NO | NO | NO |
| `source_manager` | YES | YES | NO | NO | NO | NO | NO | NO | NO |
| `analyst` | YES | NO | NO | NO | NO | NO | NO | NO | YES |

---

## 3. Worker Phase 1 API Contracts (`/v1/admin/cms/*`)

All routes verify the Firebase RS256 ID token (`Authorization: Bearer <token>`), reject anonymous users, and check granular `CmsPermission` via `assertCmsPermission(...)`.

| Method & Path | Permission Required | Purpose |
|---|---|---|
| `GET /v1/admin/cms/me` | `view_dashboard` | Returns caller UID, resolved `cmsRole`, legacy claim role, and active permissions. |
| `GET /v1/admin/cms/roles` | `view_dashboard` | Lists all 8 CMS role definitions and supported languages (`en`, `kok`, `mr`, `hi`). |
| `POST /v1/admin/cms/bootstrap` | `manage_system_settings` | Idempotently seeds `cmsRoles`, `cmsContentCategories`, and Verified Goa Source Directory rows. |
| `GET /v1/admin/cms/staff` | `manage_roles` or `view_audit_logs` | Lists staff records from `cmsAdminUsers`. |
| `POST /v1/admin/cms/staff/assign` | `manage_roles` | Assigns staff `cmsRole` + territory IDs, syncs Firebase custom claims (when SA secret present), logs audit entry. |
| `GET /v1/admin/cms/categories` | `view_dashboard` | Lists configured CMS categories and supported languages. |
| `POST /v1/admin/cms/categories` | `manage_system_settings` | Creates or updates a localized CMS category and audit-logs the change. |
| `GET /v1/admin/cms/locations` | `view_dashboard` | Lists Goa `localities` and `cmsLocationAliases`. |
| `POST /v1/admin/cms/locations` | `manage_localities` | Upserts hierarchical location metadata (`entityType`, `boundaryVersion`, `localizedNames`). |
| `POST /v1/admin/cms/locations/:id/aliases` | `manage_localities` | Attaches multilingual/traditional/panchayat/legacy aliases to a location. |
| `GET /v1/admin/cms/sources` | `view_dashboard` | Lists normalized CMS source registry items. |
| `POST /v1/admin/cms/sources` | `manage_sources` | Creates/updates a source after SSRF validation of `websiteUrl`, `feedUrl`, and `apiEndpoint`. |
| `GET /v1/admin/cms/audit-logs` | `view_audit_logs` | Lists reverse-chronological CMS governance audit logs. |
