import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import NoiseDetector from '../../modules/noise-detector';
import { pushConfig } from './detector';
import i18n from './i18n';
import { DEFAULT_SETTINGS, mergeSettings, Settings } from './settings';

const KEY = 'settings:v1';

type Ctx = {
  settings: Settings;
  ready: boolean;
  update: (patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) => void;
};

const SettingsContext = createContext<Ctx>({ settings: DEFAULT_SETTINGS, ready: false, update: () => {} });

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const latest = useRef(settings);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        const s = mergeSettings(raw ? JSON.parse(raw) : null);
        latest.current = s;
        setSettings(s);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const update = useCallback<Ctx['update']>((patch) => {
    const prev = latest.current;
    const next = { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) };
    latest.current = next;
    setSettings(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  // Keep the native side in sync with settings and language.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      pushConfig(settings);
      if (Platform.OS === 'android') {
        NoiseDetector.setBootOptions(settings.openOnBoot, i18n.t('native.bootTitle'), i18n.t('native.bootBody'));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [settings, ready]);

  const value = useMemo(() => ({ settings, ready, update }), [settings, ready, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  return useContext(SettingsContext);
}
