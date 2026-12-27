import Slider from '@react-native-community/slider';
import { Href, router } from 'expo-router';
import { ReactNode } from 'react';
import { Pressable, ScrollView, StyleProp, StyleSheet, Switch, Text, TextStyle, View, ViewStyle } from 'react-native';

import { useTheme } from '../lib/theme';

export function Screen({ children, scroll = true }: { children: ReactNode; scroll?: boolean }) {
  const c = useTheme();
  if (!scroll) return <View style={[styles.screen, { backgroundColor: c.bg }]}>{children}</View>;
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.screen} contentInsetAdjustmentBehavior="automatic">
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useTheme();
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>;
}

export function H({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const c = useTheme();
  return <Text style={[styles.h, { color: c.muted }, style]}>{children}</Text>;
}

export function T({ children, style, muted, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean; numberOfLines?: number }) {
  const c = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[styles.t, { color: muted ? c.muted : c.text }, style]}>
      {children}
    </Text>
  );
}

export function Divider() {
  const c = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginVertical: 12 }} />;
}

export function ToggleRow({ title, desc, value, onChange, disabled }: { title: string; desc?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.row, disabled && { opacity: 0.5 }]}>
      <View style={{ flex: 1, paddingEnd: 12 }}>
        <T style={styles.rowTitle}>{title}</T>
        {desc ? <T muted style={styles.desc}>{desc}</T> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.primary, false: c.track }} />
    </View>
  );
}

export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const c = useTheme();
  return (
    <View style={[styles.segment, { backgroundColor: c.track }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[styles.segmentItem, active && { backgroundColor: c.card, shadowOpacity: 0.12 }]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}>
            <Text style={{ color: active ? c.primary : c.muted, fontWeight: active ? '700' : '500', fontSize: 14 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, { borderColor: active ? c.primary : c.border, backgroundColor: active ? c.primarySoft : 'transparent' }]}>
      <Text style={{ color: active ? c.primary : c.text, fontWeight: active ? '700' : '500', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Stepper({ label, value, onChange, min, max, step = 1, format }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string }) {
  const c = useTheme();
  const btn = (delta: number, sym: string) => {
    const next = Math.min(max, Math.max(min, value + delta));
    return (
      <Pressable onPress={() => onChange(next)} disabled={next === value} style={[styles.stepBtn, { backgroundColor: c.primarySoft, opacity: next === value ? 0.4 : 1 }]}>
        <Text style={{ color: c.primary, fontSize: 20, fontWeight: '700' }}>{sym}</Text>
      </Pressable>
    );
  };
  return (
    <View style={styles.row}>
      <T style={[styles.rowTitle, { flex: 1 }]}>{label}</T>
      {btn(-step, '−')}
      <T style={{ minWidth: 76, textAlign: 'center', fontWeight: '600' }}>{format ? format(value) : String(value)}</T>
      {btn(step, '+')}
    </View>
  );
}

export function SliderRow({ label, value, onChange, min = 0, max = 1, step = 0.05, left, right, display }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; left?: string; right?: string; display?: string }) {
  const c = useTheme();
  return (
    <View style={{ marginVertical: 6 }}>
      <View style={styles.row}>
        <T style={[styles.rowTitle, { flex: 1 }]}>{label}</T>
        {display ? <T muted>{display}</T> : null}
      </View>
      <Slider
        value={value}
        onSlidingComplete={onChange}
        minimumValue={min}
        maximumValue={max}
        step={step}
        minimumTrackTintColor={c.primary}
        maximumTrackTintColor={c.track}
        thumbTintColor={c.primary}
      />
      {left || right ? (
        <View style={[styles.row, { marginTop: -4 }]}>
          <T muted style={styles.desc}>{left}</T>
          <View style={{ flex: 1 }} />
          <T muted style={styles.desc}>{right}</T>
        </View>
      ) : null}
    </View>
  );
}

export function Button({ title, onPress, variant = 'primary', disabled, style }: { title: string; onPress: () => void; variant?: 'primary' | 'soft' | 'danger' | 'ghost'; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const c = useTheme();
  const bg = variant === 'primary' ? c.primary : variant === 'danger' ? c.danger : variant === 'soft' ? c.primarySoft : 'transparent';
  const fg = variant === 'primary' ? c.onPrimary : variant === 'danger' ? '#fff' : c.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }, style]}>
      <Text style={{ color: fg, fontWeight: '700', fontSize: 16 }}>{title}</Text>
    </Pressable>
  );
}

export function LinkRow({ href, title, desc, icon }: { href: Href; title: string; desc?: string; icon?: string }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <View style={[styles.row, { paddingVertical: 10 }]}>
        {icon ? <Text style={{ fontSize: 24, marginEnd: 12 }}>{icon}</Text> : null}
        <View style={{ flex: 1 }}>
          <T style={styles.rowTitle}>{title}</T>
          {desc ? <T muted style={styles.desc}>{desc}</T> : null}
        </View>
        <Text style={{ color: c.muted, fontSize: 22 }}>›</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, paddingBottom: 48, gap: 14, flexGrow: 1 },
  card: { borderRadius: 18, padding: 16, borderWidth: StyleSheet.hairlineWidth },
  h: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 },
  t: { fontSize: 16, textAlign: 'auto' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  desc: { fontSize: 13, marginTop: 2 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3, marginVertical: 6 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowRadius: 3, shadowOpacity: 0 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5 },
  stepBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  button: { borderRadius: 14, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
});
