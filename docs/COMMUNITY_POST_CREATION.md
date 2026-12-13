# Admin Community Post Creation

## Existing architecture

Admin community posts are stored in the existing `nextdoor/data/posts` collection and use the same fields the mobile Home feed reads. They are not written to the CMS article collection. Posts carry optional `publisherIdentity`, `externalLinks`, `workflowState`, and `scheduledAt` metadata; regular mobile posts remain compatible.

## Admin workflow

In **Community & Civic → Moderation & Alerts → Community Posts**, authorized staff can create, edit, publish, schedule, hide, restore, or archive admin managed posts. Categories and Goa locality targeting are stored in the existing `categoryTag`, `localityId`, `localityAncestors`, and `localitySnapshot` fields. Goa-wide posts use the Goa state locality and public visibility; narrower targets use locality visibility and feed ancestor matching.

**Bulk Create from JSON** accepts up to 10 text posts per import using the same existing post API. Each JSON item accepts `body`, optional `categoryTag`, optional `locationId`, and optional `externalLinks`; the admin selects one publisher and workflow status for the batch. Stable content-derived IDs make retries idempotent, and per-post results report partial failures without repeating completed creates.

| Admin state | Feed moderation state | Feed visibility |
| --- | --- | --- |
| Draft | `under_review` | Hidden |
| Pending Approval | `under_review` | Hidden |
| Published | `active` | Shown according to public/locality feed rules |
| Hidden | `hidden` | Hidden |
| Archived | `removed` | Hidden |

The UI accepts up to 10 images, 10 MB each. Images are resized and JPEG compressed in the browser, uploaded directly to R2 through the existing authenticated Worker presign route, and referenced from the existing post `media` list. External links are limited to five HTTPS/HTTP URLs and are rendered as links in feed cards and post detail.

## Publishing identities and permissions

- **Goa Connect Official** is available only to CMS roles with `publish_community_post` (super admin, admin, and editor-in-chief).
- Verified organization and government identities require an active verified publisher, verified identity and authorization tracks, and an authorized user UID. A reviewer records that UID and evidence URL in the publisher authorization verification flow; a reviewer cannot authorize their own account. Government identities must use government department or local authority publisher types.
- A community contributor can publish as their own contributor identity or as an explicitly authorized account.
- Admin managed posts keep the acting Firebase UID in `authorId` and show the verified publishing identity separately, so profile identity is not forged.
- `moderate_community` is required to create/edit drafts and manage posts; `publish_community_post` is additionally required for immediate publication. Scheduled publication is disabled by default and can be enabled in News Publishing Settings.

Every save and transition records the actor and state in `communityPostHistory` and the CMS audit log. Existing moderation actions still operate on the same post document and synchronize admin managed workflow state.

## Scheduled publication

Scheduled community posts are disabled by default in **News Publishing Settings**. When disabled, the composer hides the Scheduled option and the Worker rejects scheduled post writes. If an administrator enables the setting, up to 10 due posts are processed alongside the existing daily Cron run; publication can be delayed by up to one day. This avoids a separate hourly Cron Trigger. A short-lived Firestore claim prevents duplicate publication.

## Deployment

Deploy the Worker and admin application with the same Worker URL. Publish and refresh the Firestore security rules in `docs/firestore-security.rules` where those rules are maintained. Confirm the Worker has its existing Firebase service account secret and R2 bindings configured. No new Cloudflare product or paid plan is required.
