import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, AppState, Platform } from 'react-native';

import NoiseDetector from '../../../modules/noise-detector';
import { Button, Card, Divider, H, Screen, Segmented, Stepper, T, ToggleRow } from '../../components/ui';
import { exportCsv } from '../../lib/export';
import { Language } from '../../lib/settings';
import { useSettings } from '../../lib/store';

export default function GeneralSettings() {
  const { t } = useTranslation();
  const { settings: s, update } = useSettings();
  const [overlay, setOverlay] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const check = () => setOverlay(NoiseDetector.canDrawOverlays());
    check();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && check());
    return () => sub.remove();
  }, []);

  return (
    <Screen>
      <Card>
        <H>{t('general.language')}</H>
        <Segmented<Language>
          value={s.language}
          onChange={(v) => update({ language: v })}
          options={[
            { value: 'system', label: t('general.system') },
            { value: 'en', label: t('general.english') },
            { value: 'fa', label: t('general.persian') },
          ]}
        />
      </Card>

      <Card>
        <ToggleRow title={t('general.batterySaver')} desc={t('general.batterySaverDesc')} value={s.batterySaver} onChange={(v) => update({ batterySaver: v })} />
        {s.batterySaver && (
          <Stepper
            label={t('general.batteryThreshold', { n: Math.round(s.batteryThreshold * 100) })}
            value={Math.round(s.batteryThreshold * 100)}
            min={5}
            max={50}
            step={5}
            onChange={(v) => update({ batteryThreshold: v / 100 })}
            format={(v) => `${v}%`}
          />
        )}
        <Divider />
        <ToggleRow title={t('general.autoPause')} desc={t('general.autoPauseDesc')} value={s.autoPause} onChange={(v) => update({ autoPause: v })} />
      </Card>

      <Card>
        {Platform.OS === 'android' ? (
          <>
            <ToggleRow title={t('general.openOnBoot')} desc={t('general.openOnBootDesc')} value={s.openOnBoot} onChange={(v) => update({ openOnBoot: v })} />
            {s.openOnBoot && (
              <>
                <T muted style={{ fontSize: 13, marginVertical: 8 }}>{t('general.overlayDesc')}</T>
                <Button
                  title={overlay ? t('general.overlayGranted') : t('general.overlay')}
                  variant={overlay ? 'soft' : 'primary'}
                  disabled={overlay}
                  onPress={() => NoiseDetector.openOverlaySettings()}
                />
              </>
            )}
          </>
        ) : (
          <>
            <H>{t('general.openOnBoot')}</H>
            <T muted>{t('general.iosBootNote')}</T>
          </>
        )}
      </Card>

      <Card>
        <Stepper
          label={t('general.dailyGoal')}
          value={s.dailyGoal}
          min={0}
          max={50}
          onChange={(v) => update({ dailyGoal: v })}
        />
        <T muted style={{ fontSize: 13 }}>{t('general.dailyGoalDesc')}</T>
      </Card>

      <Card style={{ gap: 10 }}>
        <Button title={`⬇️ ${t('general.export')}`} variant="soft" onPress={() => exportCsv().catch((e) => Alert.alert('CSV', String(e)))} />
        <Button
          title={t('general.rerunOnboarding')}
          variant="ghost"
          onPress={() => {
            update({ onboarded: false });
            router.replace('/onboarding');
          }}
        />
      </Card>
    </Screen>
  );
}
