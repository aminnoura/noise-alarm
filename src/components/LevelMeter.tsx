import { StyleSheet, View } from 'react-native';

import { useTheme } from '../lib/theme';

const MIN = -80;
const MAX = -10;
const pct = (db: number) => Math.min(1, Math.max(0, (db - MIN) / (MAX - MIN)));

/** Horizontal loudness bar with a marker at the loudness gate. */
export function LevelMeter({ db, gateDb, active }: { db: number; gateDb: number; active: boolean }) {
  const c = useTheme();
  const loud = db >= gateDb;
  return (
    <View style={[styles.track, { backgroundColor: c.track }]}>
      <View
        style={[
          styles.fill,
          { width: `${pct(active ? db : MIN) * 100}%`, backgroundColor: loud ? c.accent : c.primary },
        ]}
      />
      <View style={[styles.gate, { start: `${pct(gateDb) * 100}%`, backgroundColor: c.text }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 14, borderRadius: 7, overflow: 'hidden', marginVertical: 8 },
  fill: { height: '100%', borderRadius: 7 },
  gate: { position: 'absolute', top: 0, bottom: 0, width: 2, opacity: 0.5 },
});
