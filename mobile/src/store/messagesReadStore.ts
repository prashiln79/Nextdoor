import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

function storageKey(uid: string | null | undefined): string {
  const safeUid = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '_') : 'guest';
  return `goa_connect_msg_seen_v1:${safeUid}`;
}

interface MessagesReadState {
  activeUid: string | null;
  seenByInquiryId: Record<string, number>;
  hydrateForUser: (uid: string | null) => Promise<void>;
  markSeen: (uid: string | null, inquiryId: string, seenAtMs?: number) => void;
  clearForUser: (uid: string | null) => Promise<void>;
}

export const useMessagesReadStore = create<MessagesReadState>((set, get) => ({
  activeUid: null,
  seenByInquiryId: {},

  hydrateForUser: async (uid) => {
    set({ activeUid: uid });
    if (!uid) {
      set({ seenByInquiryId: {} });
      return;
    }
    try {
      const raw = await AsyncStorage.getItem(storageKey(uid));
      if (get().activeUid !== uid) return;
      if (!raw) {
        set({ seenByInquiryId: {} });
        return;
      }
      const parsed = JSON.parse(raw) as Record<string, number>;
      if (parsed && typeof parsed === 'object') {
        set({ seenByInquiryId: parsed });
      }
    } catch {
      // Ignore corrupt cache
    }
  },

  markSeen: (uid, inquiryId, seenAtMs = Date.now()) => {
    if (!uid || !inquiryId) return;
    const prev = get().seenByInquiryId;
    const existing = prev[inquiryId] ?? 0;
    const nextTs = Math.max(existing, seenAtMs);
    if (nextTs === existing) return;
    const next = { ...prev, [inquiryId]: nextTs };
    set({ seenByInquiryId: next });
    void AsyncStorage.setItem(storageKey(uid), JSON.stringify(next)).catch(() => undefined);
  },

  clearForUser: async (uid) => {
    if (get().activeUid === uid) {
      set({ activeUid: null, seenByInquiryId: {} });
    }
    if (!uid) return;
    await AsyncStorage.removeItem(storageKey(uid)).catch(() => undefined);
  },
}));
