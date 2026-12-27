import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';

import NoiseDetector from '../../../modules/noise-detector';
import { Button, Card, Divider, H, Screen, SliderRow, Stepper, T, ToggleRow } from '../../components/ui';
import { runCalibration } from '../../lib/detector';
import { SOUNDS, SoundGroup, soundKeyFor } from '../../lib/labels';
import { thresholdFor } from '../../lib/settings';
import { useSettings } from '../../lib/store';

const GROUPS: SoundGroup[] = ['mouth', 'hand'];

export default function DetectionSettings() {
  const { t } = useTranslation();
  const { settings: s, update } = useSettings();
  const [countdown, setCountdown] = useState<number | null>(null);
  const [learning, setLearning] = useState<Record<string, number>>({});

  useEffect(() => {
    setLearning(NoiseDetector.getLearning());
  }, []);

  useEffect(() => {
    if (countdown === null || countdown <= 0) return;
    const id = setTimeout(() => setCountdown((n) => (n ?? 1) - 1), 1000);
    return () => clearTimeout(id);
  }, [countdown]);

  const calibrate = async () => {
    setCountdown(10);
    try {
      const r = await runCalibration(s, 10);
      update({ gateDb: r.gate });
      Alert.alert(t('detection.calibrate'), t('detection.calibrated', { ambient: r.ambient, gate: r.gate }));
    } catch (e) {
      Alert.alert(t('detection.calibrate'), e instanceof Error ? e.message : String(e));
    } finally {
      setCountdown(null);
    }
  };

  const learned = Object.entries(learning).filter(([, v]) => v > 0);

  return (
    <Screen>
      {GROUPS.map((g) => (
        <Card key={g}>
          <H>{t(`groups.${g}`)}</H>
          {SOUNDS.filter((d) => d.group === g).map((d) => (
            <ToggleRow
              key={d.key}
              title={t(`sounds.${d.key}`)}
              value={s.enabledSounds[d.key]}
              onChange={(v) => update((p) => ({ enabledSounds: { ...p.enabledSounds, [d.key]: v } }))}
            />
          ))}
          <Divider />
          <SliderRow
            label={t('detection.sensitivity')}
            value={s.sensitivity[g]}
            onChange={(v) => update((p) => ({ sensitivity: { ...p.sensitivity, [g]: v } }))}
            left={t('detection.low')}
            right={t('detection.high')}
            display={`≥ ${Math.round(thresholdFor(s.sensitivity[g]) * 100)}%`}
          />
        </Card>
      ))}

      <Card>
        <Stepper
          label={t('detection.sustain')}
          value={s.sustainSec}
          min={2}
          max={10}
          onChange={(v) => update({ sustainSec: v })}
          format={(v) => t('common.seconds', { n: v })}
        />
        <Stepper
          label={t('detection.cooldown')}
          value={s.cooldownSec}
          min={10}
          max={300}
          step={10}
          onChange={(v) => update({ cooldownSec: v })}
          format={(v) => t('common.seconds', { n: v })}
        />
      </Card>

      <Card>
        <H>{t('detection.calibrate')}</H>
        <T muted style={{ marginBottom: 8 }}>{t('detection.calibrateDesc')}</T>
        <T style={{ fontWeight: '600', marginBottom: 12 }}>{t('detection.gate', { db: s.gateDb })}</T>
        <Button
          title={countdown !== null ? t('detection.calibrating', { n: countdown }) : t('detection.calibrate')}
          disabled={countdown !== null}
          onPress={calibrate}
        />
      </Card>

      <Card>
        <H>{t('detection.learning')}</H>
        {learned.length === 0 ? (
          <T muted>{t('detection.learningNone')}</T>
        ) : (
          <View style={{ gap: 6, marginBottom: 12 }}>
            {learned.map(([label, v]) => {
              const key = soundKeyFor(label);
              return (
                <T key={label}>
                  {key ? t(`sounds.${key}`) : label} ({label}): +{Math.round(v * 100)}%
                </T>
              );
            })}
          </View>
        )}
        {learned.length > 0 && (
          <Button
            title={t('detection.resetLearning')}
            variant="soft"
            onPress={() => {
              NoiseDetector.resetLearning();
              setLearning({});
            }}
          />
        )}
      </Card>
    </Screen>
  );
}
