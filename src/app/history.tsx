import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';

import { Card, Chip, T } from '../components/ui';
import { Alert as AlertItem, markFalseAlarm, useHistory } from '../lib/db';
import { exportCsv } from '../lib/export';
import { SOUNDS, SoundKey } from '../lib/labels';
import { useTheme } from '../lib/theme';

export default function History() {
  const { t } = useTranslation();
  const c = useTheme();
  const { alerts } = useHistory(0);
  const [filter, setFilter] = useState<SoundKey | 'all'>('all');
  const present = useMemo(() => new Set(alerts.map((a) => a.sound)), [alerts]);
  const shown = filter === 'all' ? alerts : alerts.filter((a) => a.sound === filter);

  const onExport = () => exportCsv().catch((e) => Alert.alert('CSV', String(e)));

  const renderItem = ({ item }: { item: AlertItem }) => {
    const d = new Date(item.ts);
    return (
      <Card style={[styles.item, item.falseAlarm && { opacity: 0.55 }]}>
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700' }}>{item.sound ? t(`sounds.${item.sound}`) : item.label}</T>
          <T muted style={{ fontSize: 13, marginTop: 2 }}>
            {d.toLocaleDateString()} · {d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </T>
          <T muted style={{ fontSize: 12, marginTop: 4 }}>
            {t('history.confidence', { n: Math.round(item.score * 100) })} · {t('history.duration', { n: item.durationSec.toFixed(1) })} ·{' '}
            {t('history.level', { n: item.level })}
          </T>
        </View>
        {item.falseAlarm ? (
          <Text style={[styles.badge, { color: c.muted, borderColor: c.border }]}>{t('history.falseAlarm')}</Text>
        ) : (
          <Pressable onPress={() => markFalseAlarm(item)} style={[styles.badge, { borderColor: c.primary }]}>
            <Text style={{ color: c.primary, fontWeight: '600', fontSize: 12 }}>{t('history.markFalse')}</Text>
          </Pressable>
        )}
      </Card>
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={onExport} hitSlop={10}>
              <Text style={{ color: c.primary, fontWeight: '600', fontSize: 16 }}>{t('history.export')}</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }}
        data={shown}
        keyExtractor={(a) => a.id}
        renderItem={renderItem}
        ListHeaderComponent={
          <View style={styles.filters}>
            <Chip label={t('history.all')} active={filter === 'all'} onPress={() => setFilter('all')} />
            {SOUNDS.filter((s) => present.has(s.key)).map((s) => (
              <Chip key={s.key} label={t(`sounds.${s.key}`)} active={filter === s.key} onPress={() => setFilter(s.key)} />
            ))}
          </View>
        }
        ListEmptyComponent={<T muted style={{ textAlign: 'center', marginTop: 40 }}>{t('history.empty')}</T>}
      />
    </>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, fontSize: 12, overflow: 'hidden' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
});
