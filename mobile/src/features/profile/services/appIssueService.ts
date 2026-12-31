import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  where,
} from '../../../config/firestoreClient';
import { getFirebaseDb } from '../../../config/firebase';
import { appCollection, appDoc } from '../../../config/firestorePaths';

export type AppIssueCategory =
  | 'bug'
  | 'crash'
  | 'ui'
  | 'performance'
  | 'notifications'
  | 'account'
  | 'feature_request'
  | 'other';

export type AppIssueStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface AppIssue {
  id: string;
  userId: string;
  userName: string;
  userEmail: string | null;
  localityName: string | null;
  category: AppIssueCategory;
  title: string;
  description: string;
  status: AppIssueStatus;
  platform: string;
  appVersion: string;
  osVersion: string | null;
  adminReply: string | null;
  adminRepliedAt: number | null;
  adminRepliedBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export const APP_ISSUE_CATEGORIES: ReadonlyArray<{
  value: AppIssueCategory;
  label: string;
}> = [
  { value: 'bug', label: 'Bug' },
  { value: 'crash', label: 'Crash' },
  { value: 'ui', label: 'UI / Display' },
  { value: 'performance', label: 'Slow / Lag' },
  { value: 'notifications', label: 'Notifications' },
  { value: 'account', label: 'Account / Login' },
  { value: 'feature_request', label: 'Suggestion' },
  { value: 'other', label: 'Other' },
];

export const APP_ISSUE_STATUS_META: Record<
  AppIssueStatus,
  { label: string; tone: 'neutral' | 'warning' | 'success' | 'error' }
> = {
  open: { label: 'Open', tone: 'warning' },
  in_progress: { label: 'In Progress', tone: 'neutral' },
  resolved: { label: 'Resolved', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
};

function generateIssueId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `iss_${Date.now()}_${rand}`;
}

export async function submitAppIssue(input: {
  userId: string;
  userName: string;
  userEmail: string | null;
  localityName: string | null;
  category: AppIssueCategory;
  title: string;
  description: string;
}): Promise<AppIssue> {
  const db = getFirebaseDb();
  const id = generateIssueId();
  const now = Date.now();
  const appVersion =
    Constants.expoConfig?.version ||
    (Constants.manifest2 as { extra?: { expoClient?: { version?: string } } } | null)?.extra
      ?.expoClient?.version ||
    'unknown';

  const issue: AppIssue = {
    id,
    userId: input.userId,
    userName: input.userName.trim().slice(0, 80) || 'Resident',
    userEmail: input.userEmail?.trim().slice(0, 160) || null,
    localityName: input.localityName?.trim().slice(0, 100) || null,
    category: input.category,
    title: input.title.trim().slice(0, 120),
    description: input.description.trim().slice(0, 2000),
    status: 'open',
    platform: Platform.OS,
    appVersion: String(appVersion).slice(0, 32),
    osVersion: Platform.Version != null ? String(Platform.Version).slice(0, 32) : null,
    adminReply: null,
    adminRepliedAt: null,
    adminRepliedBy: null,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(appDoc(db, 'appIssues', id), issue);
  return issue;
}

export async function fetchMyAppIssues(userId: string): Promise<AppIssue[]> {
  const db = getFirebaseDb();
  const q = query(
    appCollection(db, 'appIssues'),
    where('userId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(25)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({
    ...(d.data() as AppIssue),
    id: d.id,
  }));
}
