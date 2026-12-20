import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  resolveCanonicalLocalityId,
  type EventItem,
} from '../../../shared';

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

/**
 * Resolves whether a document's locality scope intersects the active locality or its ancestors.
 */
export function matchesLocalityScope(
  docLocalityId: string,
  docAncestors: readonly string[] | undefined,
  activeLocalityId: string,
  activeAncestors: readonly string[]
): boolean {
  const canonicalActive = resolveCanonicalLocalityId(activeLocalityId);
  if (canonicalActive === 'loc_in_ga') return true;
  const canonicalDoc = resolveCanonicalLocalityId(docLocalityId);
  if (canonicalDoc === canonicalActive || docLocalityId === activeLocalityId) return true;
  if (docAncestors?.includes(canonicalActive) || docAncestors?.includes(activeLocalityId)) {
    return true;
  }
  if (activeAncestors.includes(canonicalDoc) || activeAncestors.includes(docLocalityId)) {
    return true;
  }
  return false;
}

/**
 * Projects a CMS event occurrence and parent event series onto the shared EventItem contract,
 * preserving optional cover imagery from either the occurrence or series record.
 */
export function mapCmsOccurrenceToEventItem(
  occId: string,
  occ: Record<string, unknown>,
  series: Record<string, unknown>,
  fallbackNowMs = Date.now()
): EventItem {
  const locIds = Array.isArray(occ['localityIds'])
    ? (occ['localityIds'] as string[])
    : Array.isArray(series['localityIds'])
      ? (series['localityIds'] as string[])
      : ['loc_in_ga'];
  const primaryLocId = resolveCanonicalLocalityId(locIds[0] ?? 'loc_in_ga');
  const seedLoc = seedById.get(primaryLocId) ?? seedById.get('loc_in_ga')!;
  const iso = typeof occ['startDateIso'] === 'string' ? occ['startDateIso'] : '';
  const parsedStart = iso ? Date.parse(iso) : NaN;
  const startAt = Number.isFinite(parsedStart)
    ? parsedStart
    : Number(occ['updatedAt'] ?? fallbackNowMs);
  const coverUrl =
    (typeof occ['coverUrl'] === 'string' && occ['coverUrl'].trim()) ||
    (typeof series['coverUrl'] === 'string' && series['coverUrl'].trim()) ||
    null;

  return {
    id: occId,
    title: String(occ['eventName'] ?? series['name'] ?? 'Goa Local Event'),
    description: String(series['description'] ?? 'Community event in Goa.'),
    category: (series['category'] as EventItem['category'] | undefined) ?? 'festivals',
    startAt,
    endAt: null,
    venue: seedLoc.name,
    localityId: seedLoc.id,
    localityAncestors: [...seedLoc.ancestors],
    localitySnapshot: buildLocalitySnapshot(seedLoc, seedById),
    coverUrl,
    organizerId: 'goa_connect',
    organizerName: 'Goa Connect Events',
    groupId: null,
    status: 'upcoming',
    rsvpCount: 0,
    createdAt: Number(occ['updatedAt'] ?? startAt),
    updatedAt: Number(occ['updatedAt'] ?? startAt),
  };
}
