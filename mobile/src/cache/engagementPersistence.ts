import AsyncStorage from '@react-native-async-storage/async-storage';
import { getUserEngagementStorageKey } from './cachePolicies';
import {
  useEngagementStore,
  type EngagementEntry,
} from '../store/engagementStore';

let activeUid: string | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let unsubStore: (() => void) | null = null;

async function writeEngagementSnapshot(
  uid: string | null,
  entities: Record<string, EngagementEntry>
): Promise<void> {
  try {
    const key = getUserEngagementStorageKey(uid);
    // Keep only the 300 most recently updated entries to bound AsyncStorage size.
    const entries = Object.entries(entities)
      .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0))
      .slice(0, 300);
    await AsyncStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Non-fatal: in-memory state and outbox still preserve pending mutations.
  }
}

function ensurePersistenceSubscription(): void {
  if (unsubStore) return;
  unsubStore = useEngagementStore.subscribe((state) => {
    if (!activeUid) return;
    const uidForSave = activeUid;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void writeEngagementSnapshot(uidForSave, state.entities);
    }, 300);
  });
}

/**
 * Restores persisted engagement state for the active user immediately on launch
 * so optimistic/queued likes, comments, and bookmarks survive app restarts.
 */
export async function hydrateEngagementForUser(uid: string | null): Promise<void> {
  activeUid = uid;
  ensurePersistenceSubscription();
  try {
    const raw = await AsyncStorage.getItem(getUserEngagementStorageKey(uid));
    if (activeUid !== uid) return; // Account switched mid-read
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, EngagementEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    useEngagementStore.setState((prev) => {
      const merged: Record<string, EngagementEntry> = { ...prev.entities };
      for (const [id, entry] of Object.entries(parsed)) {
        if (!entry || typeof entry !== 'object') continue;
        const existing = merged[id];
        if (!existing || (entry.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
          merged[id] = entry;
        }
      }
      return { entities: merged };
    });
  } catch {
    // Corrupt cache is safely ignored; server/outbox will repopulate.
  }
}

/** Clears persisted engagement state for a user on logout / account switch. */
export async function clearPersistedEngagementForUser(
  uid: string | null
): Promise<void> {
  if (activeUid === uid) {
    activeUid = null;
  }
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  useEngagementStore.getState().clearUserEngagement();
  try {
    await AsyncStorage.removeItem(getUserEngagementStorageKey(uid));
  } catch {
    // Non-fatal
  }
}
