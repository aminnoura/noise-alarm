import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';

import NoiseDetector from '../../modules/noise-detector';
import { startListening } from '../lib/detector';
import { useSettings } from '../lib/store';

/**
 * Deep link target (noisealarm://autostart?listen=1) used by the schedule reminder
 * and by the Android boot receiver: starts listening, then shows the home screen.
 */
export default function Autostart() {
  const { listen } = useLocalSearchParams<{ listen?: string }>();
  const { settings, ready } = useSettings();

  useEffect(() => {
    if (!ready) return;
    (async () => {
      if (listen === '1' && settings.onboarded && !NoiseDetector.getState().running) {
        try {
          await startListening(settings);
        } catch {
          // The home screen shows the stopped state; the user can start manually.
        }
      }
      router.replace('/');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator />
    </View>
  );
}
