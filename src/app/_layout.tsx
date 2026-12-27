import '../lib/i18n';

import * as SplashScreen from 'expo-splash-screen';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AppState } from 'react-native';

import { syncEvents } from '../lib/db';
import { applyLanguage } from '../lib/i18n';
import { listenForResponses, registerCategories } from '../lib/notifications';
import { syncScheduleReminders } from '../lib/schedule';
import { SettingsProvider, useSettings } from '../lib/store';
import { useIsDark, useTheme } from '../lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  return (
    <SettingsProvider>
      <Root />
    </SettingsProvider>
  );
}

function Root() {
  const { settings, ready } = useSettings();
  const { t, i18n } = useTranslation();
  const c = useTheme();
  const dark = useIsDark();

  useEffect(() => {
    if (!ready) return;
    if (applyLanguage(settings.language)) {
      Alert.alert(t('common.restartTitle'), t('common.restartBody'));
    }
    SplashScreen.hideAsync().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settings.language]);

  useEffect(() => {
    syncEvents().catch(() => {});
    const unsub = listenForResponses();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncEvents().catch(() => {});
    });
    return () => {
      unsub();
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    registerCategories().catch(() => {});
    syncScheduleReminders(settings.schedule).catch(() => {});
  }, [ready, settings.schedule, i18n.language]);

  if (!ready) return null;

  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.bg },
          headerTintColor: c.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: c.bg },
          headerBackButtonDisplayMode: 'minimal',
        }}>
        <Stack.Screen name="index" options={{ title: t('appName') }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="autostart" options={{ headerShown: false }} />
        <Stack.Screen name="history" options={{ title: t('history.title') }} />
        <Stack.Screen name="stats" options={{ title: t('stats.title') }} />
        <Stack.Screen name="settings/index" options={{ title: t('settings.title') }} />
        <Stack.Screen name="settings/alarm" options={{ title: t('settings.alarm') }} />
        <Stack.Screen name="settings/detection" options={{ title: t('settings.detection') }} />
        <Stack.Screen name="settings/schedule" options={{ title: t('settings.schedule') }} />
        <Stack.Screen name="settings/general" options={{ title: t('settings.general') }} />
      </Stack>
    </>
  );
}
