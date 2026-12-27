import { SoundKey } from './labels';

export type AlertRow = {
  id: string;
  ts: number;
  sound: SoundKey | null;
  label: string;
  falseAlarm: boolean;
};

export type Session = { start: number; end: number | null };

const DAY = 86_400_000;

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const real = (a: AlertRow[]) => a.filter((x) => !x.falseAlarm);

/** Alert counts for each of the last `days` days, oldest first. */
export function perDay(alerts: AlertRow[], days: number, now: number): { day: number; count: number }[] {
  const today = startOfDay(now);
  const out: { day: number; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    // Step by calendar day (robust to DST changes).
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    out.push({ day: d.getTime(), count: 0 });
  }
  const index = new Map(out.map((o, i) => [dayKey(o.day), i]));
  for (const a of real(alerts)) {
    const i = index.get(dayKey(a.ts));
    if (i !== undefined) out[i].count++;
  }
  return out;
}

/** Alert counts by hour of day (0–23). */
export function perHour(alerts: AlertRow[]): number[] {
  const out = new Array(24).fill(0);
  for (const a of real(alerts)) out[new Date(a.ts).getHours()]++;
  return out;
}

export function topSound(alerts: AlertRow[]): { sound: SoundKey; count: number } | null {
  const tally = new Map<SoundKey, number>();
  for (const a of real(alerts)) if (a.sound) tally.set(a.sound, (tally.get(a.sound) ?? 0) + 1);
  let best: { sound: SoundKey; count: number } | null = null;
  for (const [sound, count] of tally) if (!best || count > best.count) best = { sound, count };
  return best;
}

export function falseAlarmRate(alerts: AlertRow[]): number {
  if (alerts.length === 0) return 0;
  return alerts.filter((a) => a.falseAlarm).length / alerts.length;
}

/**
 * Longest stretch (ms) without an alert while listening today: each listening session
 * (clipped to today) is split by the alerts that happened inside it.
 */
export function longestQuietToday(alerts: AlertRow[], sessions: Session[], now: number): number {
  const dayStart = startOfDay(now);
  const times = real(alerts)
    .map((a) => a.ts)
    .filter((t) => t >= dayStart && t <= now)
    .sort((a, b) => a - b);
  let best = 0;
  for (const s of sessions) {
    const start = Math.max(s.start, dayStart);
    const end = Math.min(s.end ?? now, now);
    if (end <= start) continue;
    let prev = start;
    for (const t of times) {
      if (t < start || t > end) continue;
      best = Math.max(best, t - prev);
      prev = t;
    }
    best = Math.max(best, end - prev);
  }
  return best;
}

/**
 * Days in a row (ending today) on which the daily goal was met. Days without any
 * listening are skipped (weekends), and today counts only if it already has a session.
 */
export function goalStreak(alerts: AlertRow[], sessions: Session[], goal: number, now: number, maxDays = 120): number {
  const counts = new Map<string, number>();
  for (const a of real(alerts)) counts.set(dayKey(a.ts), (counts.get(dayKey(a.ts)) ?? 0) + 1);
  const listened = new Set<string>();
  for (const s of sessions) {
    // Mark every day the session touches.
    const end = s.end ?? now;
    for (let d = startOfDay(s.start); d <= end; d += DAY) listened.add(dayKey(d));
  }
  let streak = 0;
  const cursor = new Date(startOfDay(now));
  for (let i = 0; i < maxDays; i++) {
    const key = dayKey(cursor.getTime());
    if (listened.has(key)) {
      if ((counts.get(key) ?? 0) > goal) break;
      streak++;
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function toCsv(alerts: (AlertRow & { group?: string; score?: number; durationSec?: number; level?: number })[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['id', 'time', 'sound', 'native_label', 'group', 'confidence', 'duration_sec', 'level', 'false_alarm'];
  const rows = alerts.map((a) => [
    a.id,
    new Date(a.ts).toISOString(),
    a.sound ?? '',
    a.label,
    a.group ?? '',
    a.score != null ? a.score.toFixed(2) : '',
    a.durationSec != null ? a.durationSec.toFixed(1) : '',
    a.level ?? '',
    a.falseAlarm ? 'yes' : 'no',
  ]);
  return [header, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}
