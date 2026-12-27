import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Logo } from '../components/Logo';
import { Button, Card, T } from '../components/ui';
import { ensureMicPermission, ensureNotificationPermission, runCalibration } from '../lib/detector';
import { useSettings } from '../lib/store';
import { useTheme } from '../lib/theme';

export default function Onboarding() {
  const { t } = useTranslation();
  const c = useTheme();
  const { settings, update } = useSettings();
  const [step, setStep] = useState(0);
  const [mic, setMic] = useState(false);
  const [notif, setNotif] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [result, setResult] = useState<{ ambient: number; gate: number } | null>(null);

  useEffect(() => {
    if (countdown === null || countdown <= 0) return;
    const id = setTimeout(() => setCountdown((n) => (n ?? 1) - 1), 1000);
    return () => clearTimeout(id);
  }, [countdown]);

  const calibrate = async () => {
    setCountdown(10);
    try {
      const r = await runCalibration(settings, 10);
      setResult(r);
      update({ gateDb: r.gate });
    } catch (e) {
      Alert.alert(t('appName'), e instanceof Error ? e.message : String(e));
    } finally {
      setCountdown(null);
    }
  };

  const finish = () => {
    update({ onboarded: true });
    router.replace('/');
  };

  const dots = (
    <View style={styles.dots}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.dot, { backgroundColor: i === step ? c.primary : c.track, width: i === step ? 22 : 8 }]} />
      ))}
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={styles.body}>
        {step === 0 && (
          <>
            <View style={{ alignItems: 'center', marginBottom: 24 }}>
              <Logo size={132} />
            </View>
            <T style={styles.title}>{t('onboarding.welcomeTitle')}</T>
            <T muted style={styles.text}>{t('onboarding.welcomeBody')}</T>
            <Card style={{ marginTop: 20 }}>
              <T style={{ fontWeight: '700', marginBottom: 4 }}>🔒 {t('onboarding.privacyTitle')}</T>
              <T muted>{t('onboarding.privacyBody')}</T>
            </Card>
          </>
        )}
        {step === 1 && (
          <>
            <T style={[styles.title, { fontSize: 48 }]}>🎙️🔔</T>
            <T style={styles.title}>{t('onboarding.permTitle')}</T>
            <T muted style={styles.text}>{t('onboarding.permBody')}</T>
            <View style={{ gap: 12, marginTop: 24 }}>
              <Button
                title={mic ? t('onboarding.granted') : t('onboarding.grantMic')}
                variant={mic ? 'soft' : 'primary'}
                onPress={async () => setMic(await ensureMicPermission())}
              />
              <Button
                title={notif ? t('onboarding.granted') : t('onboarding.grantNotif')}
                variant={notif ? 'soft' : 'primary'}
                onPress={async () => setNotif(await ensureNotificationPermission())}
              />
            </View>
          </>
        )}
        {step === 2 && (
          <>
            <T style={[styles.title, { fontSize: 48 }]}>🎚️</T>
            <T style={styles.title}>{t('onboarding.calTitle')}</T>
            <T muted style={styles.text}>{t('onboarding.calBody')}</T>
            <View style={{ marginTop: 24, gap: 12 }}>
              {countdown !== null ? (
                <Card style={{ alignItems: 'center' }}>
                  <T style={{ fontSize: 40, fontWeight: '800' }}>{countdown}</T>
                  <T muted>{t('detection.calibrating', { n: countdown })}</T>
                </Card>
              ) : result ? (
                <Card style={{ alignItems: 'center' }}>
                  <T style={{ fontWeight: '700' }}>✅ {t('detection.calibrated', { ambient: result.ambient, gate: result.gate })}</T>
                </Card>
              ) : (
                <Button title={t('onboarding.startCal')} onPress={calibrate} />
              )}
            </View>
          </>
        )}
      </View>
      <View style={styles.footer}>
        {dots}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {step > 0 && <Button title={t('common.back')} variant="ghost" onPress={() => setStep(step - 1)} style={{ flex: 1 }} />}
          {step < 2 ? (
            <Button title={t('common.next')} onPress={() => setStep(step + 1)} style={{ flex: 2 }} />
          ) : (
            <Button
              title={result ? t('onboarding.finish') : t('onboarding.skip')}
              variant={result ? 'primary' : 'soft'}
              disabled={countdown !== null}
              onPress={finish}
              style={{ flex: 2 }}
            />
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, padding: 24, justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '800', textAlign: 'center', marginBottom: 12 },
  text: { fontSize: 16, textAlign: 'center', lineHeight: 24 },
  footer: { padding: 24, gap: 16 },
  dots: { flexDirection: 'row', gap: 6, justifyContent: 'center' },
  dot: { height: 8, borderRadius: 4 },
});
