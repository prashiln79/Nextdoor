import { useEffect, useState } from 'react';
import {
  getCachedFeatureFlags,
  refreshRemoteConfigFlags,
  subscribeFeatureFlags,
  type AppFeatureFlags,
} from './remoteConfig';

export function useFeatureFlags(): AppFeatureFlags {
  const [flags, setFlags] = useState<AppFeatureFlags>(() => getCachedFeatureFlags());

  useEffect(() => {
    const unsubscribe = subscribeFeatureFlags(setFlags);
    void refreshRemoteConfigFlags().then(setFlags).catch(() => undefined);
    return unsubscribe;
  }, []);

  return flags;
}
