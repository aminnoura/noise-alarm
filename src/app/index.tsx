import { Redirect } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

import NoiseDetector from '../../modules/noise-detector';
import { Card, Chip, H, LinkRow, Screen, T } from '../components/ui';
import { LevelMeter } from '../components/LevelMeter';
import { ProgressRing } from '../components/ProgressRing';
import { useHistory } from '../lib/db';
import { startListening, stopListening, useDetector } from '../lib/detector';
import { soundKeyFor } from '../lib/labels';
import { goalStreak, longestQuietToday, startOfDay } from '../lib/stats';
import { useSettings } from '../lib/store';
import { useTheme } from '../lib/theme';

const SNOOZE_OPTIONS = [15, 30, 60, 90, 120];

function formatDuration(ms: number): string {
  const m = Math.floor(ms / 60000);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

export default function Home() {
  const { settings } = useSettings();
  const { t } = useTranslation();
  const c = useTheme();
  const { state, level } = useDetector();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const since = useMemo(() => startOfDay(Date.now()) - 120 * 86_400_000, []);
  const { alerts, sessions } = useHistory(since);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Pulse while listening.
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!state.running) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [state.running, pulse]);

  if (!settings.onboarded) return <Redirect href="/onboarding" />;

  const todayStart = startOfDay(now);
  const today = alerts.filter((a) => a.ts >= todayStart && !a.falseAlarm);
  const quiet = longestQuietToday(alerts, sessions, now);
  const streak = goalStreak(alerts, sessions, settings.dailyGoal, now);
  const snoozed = state.snoozedUntil > now;
  const last = today[0];

  const toggle = async () => {
    setBusy(true);
    try {
      if (state.running) await stopListening();
      else await startListening(settings);
    } catch (e) {
      Alert.alert(t('appName'), e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const statusText = !state.running
    ? t('home.off')
    : snoozed
      ? t('home.snoozedUntil', { time: new Date(state.snoozedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })
      : state.pausedReason
        ? t(`home.paused.${state.pausedReason}`)
        : t('home.listening');

  const topKey = level.top ? soundKeyFor(level.top) : null;
  const heard = level.top && level.db >= settings.gateDb
    ? t('home.heard', { label: topKey ? t(`sounds.${topKey}`) : level.top, score: Math.round(level.score * 100) })
    : t('home.quiet');

  const ringColor = !state.running ? c.muted : snoozed || state.pausedReason ? c.accent : c.primary;

  return (
    <Screen>
      <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
        <View style={styles.bigWrap}>
          {state.running && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.pulse,
                {
                  backgroundColor: ringColor,
                  opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }),
                  transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) }],
                },
              ]}
            />
          )}
          <Pressable
            onPress={toggle}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={state.running ? t('home.stop') : t('home.start')}
            style={({ pressed }) => [
              styles.big,
              { backgroundColor: state.running ? ringColor : c.card, borderColor: ringColor, opacity: pressed || busy ? 0.8 : 1 },
            ]}>
            <Text style={{ fontSize: 54 }}>{state.running ? '👂' : '🤫'}</Text>
            <Text style={{ color: state.running ? '#fff' : c.text, fontWeight: '800', fontSize: 18, marginTop: 6 }}>
              {state.running ? t('home.stop') : t('home.start')}
            </Text>
          </Pressable>
        </View>
        <T style={{ marginTop: 18, fontWeight: '700', fontSize: 18, textAlign: 'center' }}>{statusText}</T>
        {state.batterySaver && state.running ? <T muted style={{ marginTop: 4 }}>🔋 {t('home.batterySaver')}</T> : null}
        {!state.running && state.error ? (
          <T style={{ marginTop: 8, color: c.danger, textAlign: 'center' }}>⚠️ {state.error}</T>
        ) : null}
      </Card>

      {state.running && (
        <Card>
          <H>{t('home.level')}</H>
          <LevelMeter db={level.db} gateDb={settings.gateDb} active={!snoozed} />
          <T muted>{heard}</T>
        </Card>
      )}

      {state.running && (
        <Card>
          <H>{t('home.meeting')}</H>
          {snoozed ? (
            <View style={styles.rowBetween}>
              <T style={{ fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                ⏸ {formatCountdown(state.snoozedUntil - now)}
              </T>
              <Chip label={t('home.resume')} active onPress={() => NoiseDetector.resume()} />
            </View>
          ) : (
            <View style={styles.chips}>
              {SNOOZE_OPTIONS.map((m) => (
                <Chip key={m} label={t('common.minutes', { n: m })} active={false} onPress={() => NoiseDetector.snooze(m)} />
              ))}
            </View>
          )}
        </Card>
      )}

      <Card>
        <H>{t('home.today')}</H>
        <View style={styles.today}>
          <ProgressRing value={today.length} max={settings.dailyGoal}>
            <Text style={{ fontSize: 30, fontWeight: '800', color: c.text }}>{today.length}</Text>
            <Text style={{ fontSize: 12, color: c.muted }}>{t('home.alerts')}</Text>
          </ProgressRing>
          <View style={{ flex: 1, gap: 10 }}>
            <T muted style={{ fontSize: 13 }}>{t('home.goal', { n: settings.dailyGoal })}</T>
            <View>
              <T muted style={{ fontSize: 13 }}>{t('home.quietStretch')}</T>
              <T style={{ fontWeight: '700', fontSize: 18 }}>{formatDuration(quiet)}</T>
            </View>
            <View>
              <T muted style={{ fontSize: 13 }}>{t('home.streak')}</T>
              <T style={{ fontWeight: '700', fontSize: 18 }}>🔥 {t('home.days', { count: streak })}</T>
            </View>
          </View>
        </View>
        {last ? (
          <T muted style={{ marginTop: 12, fontSize: 13 }}>
            {t('home.lastAlert', {
              label: last.sound ? t(`sounds.${last.sound}`) : last.label,
              time: new Date(last.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            })}
          </T>
        ) : null}
      </Card>

      <Card>
        <LinkRow href="/history" icon="🕘" title={t('home.history')} />
        <LinkRow href="/stats" icon="📊" title={t('home.stats')} />
        <LinkRow href="/settings" icon="⚙️" title={t('home.settings')} />
      </Card>
    </Screen>
  );
}

function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  bigWrap: { width: 190, height: 190, alignItems: 'center', justifyContent: 'center' },
  big: { width: 180, height: 180, borderRadius: 90, alignItems: 'center', justifyContent: 'center', borderWidth: 4 },
  pulse: { position: 'absolute', width: 180, height: 180, borderRadius: 90 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  today: { flexDirection: 'row', alignItems: 'center', gap: 20 },
});
