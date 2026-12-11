import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserPrivate, UserPublic } from "../../../shared";
import {
  getApp,
  getCrashlytics,
  onAuthStateChanged,
  setCrashlyticsUserId,
  type FirebaseAuthUser,
} from '../../../config/authClient';
import { getFirebaseAuth } from '../../../config/firebase';
import { fetchFollowedLocalities } from '../../localities/services/localityService';
import { useLocalityStore } from '../../../store/localityStore';
import { useUiPrefsStore } from '../../../store/uiPrefsStore';
import {
  ensureUserDocuments,
  readUserClaims,
  signOutAll,
  type UserClaimsState,
} from '../services/authService';

export type AuthSessionStatus =
  | 'initializing'
  | 'unauthenticated'
  | 'needs_onboarding'
  | 'suspended'
  | 'authenticated';

interface AuthContextValue {
  status: AuthSessionStatus;
  firebaseUser: FirebaseAuthUser | null;
  profile: UserPublic | null;
  privateProfile: UserPrivate | null;
  claims: UserClaimsState | null;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  status: 'initializing',
  firebaseUser: null,
  profile: null,
  privateProfile: null,
  claims: null,
  refreshProfile: async () => undefined,
  logout: async () => undefined,
});

export function AuthProvider({
  children,
  onBeforeLogout,
}: {
  children: React.ReactNode;
  onBeforeLogout?: (uid: string | null) => Promise<void>;
}): React.JSX.Element {
  const [status, setStatus] = useState<AuthSessionStatus>('initializing');
  const [firebaseUser, setFirebaseUser] = useState<FirebaseAuthUser | null>(null);
  const [profile, setProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);
  const [claims, setClaims] = useState<UserClaimsState | null>(null);

  const setHomeLocality = useLocalityStore((s) => s.setHomeLocality);
  const setActiveLocality = useLocalityStore((s) => s.setActiveLocality);
  const setFollowedLocalities = useLocalityStore((s) => s.setFollowedLocalities);
  const resetLocalityState = useLocalityStore((s) => s.resetLocalityState);
  const setLanguage = useUiPrefsStore((s) => s.setLanguage);

  const loadSession = useCallback(
    async (user: FirebaseAuthUser) => {
      try {
        const [{ publicProfile, privateProfile: priv }, userClaims, followed] =
          await Promise.all([
            ensureUserDocuments(user),
            readUserClaims(user),
            fetchFollowedLocalities(user.uid).catch(() => []),
          ]);

        setProfile(publicProfile);
        setPrivateProfile(priv);
        setClaims(userClaims);
        setLanguage(priv.preferredLanguage);

        if (publicProfile.homeLocalitySnapshot) {
          setHomeLocality(publicProfile.homeLocalitySnapshot);
          setActiveLocality(publicProfile.homeLocalitySnapshot);
        }
        if (followed.length > 0) {
          setFollowedLocalities(followed.map((item) => item.localitySnapshot));
        }

        try {
          await setCrashlyticsUserId(getCrashlytics(getApp()), user.uid);
        } catch {
          // Ignore non-native environments
        }

        if (
          userClaims.accountStatus === 'suspended' ||
          publicProfile.accountStatus === 'suspended'
        ) {
          setStatus('suspended');
          return;
        }

        if (!publicProfile.homeLocalityId || !publicProfile.homeLocalitySnapshot) {
          setStatus('needs_onboarding');
          return;
        }

        setStatus('authenticated');
      } catch (err) {
        console.warn('[AuthProvider] loadSession notice:', err);
        setStatus('needs_onboarding');
      }
    },
    [setActiveLocality, setFollowedLocalities, setHomeLocality, setLanguage]
  );

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    try {
      const auth = getFirebaseAuth();
      unsubscribe = onAuthStateChanged(auth, async (user) => {
        setFirebaseUser(user);
        if (!user) {
          setProfile(null);
          setPrivateProfile(null);
          setClaims(null);
          resetLocalityState();
          setStatus('unauthenticated');
          return;
        }
        await loadSession(user);
      });
    } catch {
      setStatus('unauthenticated');
    }
    return () => unsubscribe?.();
  }, [loadSession, resetLocalityState]);

  const refreshProfile = useCallback(async () => {
    if (firebaseUser) {
      await loadSession(firebaseUser);
    }
  }, [firebaseUser, loadSession]);

  const logout = useCallback(async () => {
    const prevUid = firebaseUser?.uid ?? null;
    try {
      await onBeforeLogout?.(prevUid);
    } finally {
      await signOutAll();
    }
  }, [firebaseUser?.uid, onBeforeLogout]);

  return (
    <AuthContext.Provider
      value={{
        status,
        firebaseUser,
        profile,
        privateProfile,
        claims,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
