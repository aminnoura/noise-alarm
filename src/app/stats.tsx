import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { BarChart } from '../components/BarChart';
import { Card, H, Screen, T } from '../components/ui';
import { useHistory } from '../lib/db';
import { falseAlarmRate, perDay, perHour, startOfDay, topSound } from '../lib/stats';

export default function Stats() {
  const { t } = useTranslation();
  const since = useMemo(() => startOfDay(Date.now()) - 30 * 86_400_000, []);
  const { alerts } = useHistory(since);
  const now = Date.now();

  const days = perDay(alerts, 30, now);
  const hours = perHour(alerts);
  const top = topSound(alerts);
  const real = alerts.filter((a) => !a.falseAlarm);
  const thisWeek = days.slice(-7).reduce((s, d) => s + d.count, 0);
  const lastWeek = days.slice(-14, -7).reduce((s, d) => s + d.count, 0);

  return (
    <Screen>
      <View style={styles.tiles}>
        <Tile label={t('stats.total')} value={String(real.length)} />
        <Tile label={t('stats.thisWeek')} value={String(thisWeek)} sub={`${t('stats.lastWeek')}: ${lastWeek}`} />
      </View>
      <View style={styles.tiles}>
        <Tile label={t('stats.topHabit')} value={top?.sound ? t(`sounds.${top.sound}`) : t('stats.none')} sub={top ? `× ${top.count}` : undefined} />
        <Tile label={t('stats.falseRate')} value={`${Math.round(falseAlarmRate(alerts) * 100)}%`} />
      </View>
      <Card>
        <H>{t('stats.last30')}</H>
        <BarChart
          values={days.map((d) => d.count)}
          labels={days.map((d) => String(new Date(d.day).getDate()))}
          labelEvery={5}
          highlightLast
        />
      </Card>
      <Card>
        <H>{t('stats.byHour')}</H>
        <BarChart values={hours} labels={hours.map((_, h) => String(h))} labelEvery={3} />
      </Card>
    </Screen>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card style={{ flex: 1 }}>
      <T muted style={{ fontSize: 13 }}>{label}</T>
      <T style={{ fontSize: 24, fontWeight: '800', marginTop: 4 }} numberOfLines={1}>{value}</T>
      {sub ? <T muted style={{ fontSize: 12, marginTop: 2 }}>{sub}</T> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 12 },
});
