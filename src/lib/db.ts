import * as SQLite from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';

import NoiseDetector, { NativeLogEvent } from '../../modules/noise-detector';
import { soundKeyFor, SoundKey } from './labels';
import { AlertRow, Session } from './stats';

export type Alert = AlertRow & {
  group: string;
  score: number;
  durationSec: number;
  level: number;
};

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('noise.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS alerts (
          id TEXT PRIMARY KEY NOT NULL,
          ts INTEGER NOT NULL,
          label TEXT NOT NULL,
          sound TEXT,
          grp TEXT,
          score REAL,
          duration REAL,
          level INTEGER,
          false_alarm INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS alerts_ts ON alerts (ts);
        CREATE TABLE IF NOT EXISTS sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          start INTEGER NOT NULL,
          end INTEGER
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

// --- change notifications so screens refresh ---
const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((l) => l());
}
export function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Parses the native JSON-lines log. Exported for tests. */
export function parseEvents(text: string): NativeLogEvent[] {
  const out: NativeLogEvent[] = [];
  for (const line of text.split('\n')) {
    const l = line.trim();
    if (!l) continue;
    try {
      out.push(JSON.parse(l));
    } catch {
      // ignore a partially written line
    }
  }
  return out;
}

/** Moves alerts recorded by native code (possibly while JS was asleep) into SQLite. */
export async function syncEvents(): Promise<void> {
  let text = '';
  try {
    text = NoiseDetector.drainEvents();
  } catch {
    return;
  }
  const events = parseEvents(text);
  if (events.length === 0) return;
  const db = await getDb();
  for (const e of events) {
    if (e.type === 'alarm') {
      await db.runAsync(
        'INSERT OR IGNORE INTO alerts (id, ts, label, sound, grp, score, duration, level) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        e.id, Math.round(e.ts), e.label, soundKeyFor(e.label), e.group, e.score, e.durationSec, e.level
      );
    } else if (e.type === 'false_alarm' && e.id) {
      await db.runAsync('UPDATE alerts SET false_alarm = 1 WHERE id = ?', e.id);
    }
  }
  notify();
}

type AlertDbRow = {
  id: string;
  ts: number;
  label: string;
  sound: string | null;
  grp: string | null;
  score: number | null;
  duration: number | null;
  level: number | null;
  false_alarm: number;
};

export async function getAlerts(sinceTs = 0): Promise<Alert[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<AlertDbRow>('SELECT * FROM alerts WHERE ts >= ? ORDER BY ts DESC', sinceTs);
  return rows.map((r) => ({
    id: r.id,
    ts: r.ts,
    label: r.label,
    sound: (r.sound as SoundKey | null) ?? soundKeyFor(r.label),
    group: r.grp ?? '',
    score: r.score ?? 0,
    durationSec: r.duration ?? 0,
    level: r.level ?? 1,
    falseAlarm: r.false_alarm === 1,
  }));
}

/** Marks an alert as a false alarm here and in native learning. */
export async function markFalseAlarm(alert: Alert): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE alerts SET false_alarm = 1 WHERE id = ?', alert.id);
  NoiseDetector.markFalseAlarm(alert.id, alert.label);
  // The native call logs a false_alarm event too; drain it so it isn't applied twice.
  NoiseDetector.drainEvents();
  notify();
}

export async function startSession(now = Date.now()): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE sessions SET end = ? WHERE end IS NULL', now);
  await db.runAsync('INSERT INTO sessions (start) VALUES (?)', now);
  notify();
}

export async function endSession(now = Date.now()): Promise<void> {
  const db = await getDb();
  const r = await db.runAsync('UPDATE sessions SET end = ? WHERE end IS NULL', now);
  if (r.changes > 0) notify();
}

export async function getSessions(sinceTs = 0): Promise<Session[]> {
  const db = await getDb();
  return db.getAllAsync<Session>('SELECT start, end FROM sessions WHERE end IS NULL OR end >= ? ORDER BY start', sinceTs);
}

/** Loads alerts and sessions and keeps them fresh. */
export function useHistory(sinceTs = 0) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    const [a, s] = await Promise.all([getAlerts(sinceTs), getSessions(sinceTs)]);
    setAlerts(a);
    setSessions(s);
    setLoaded(true);
  }, [sinceTs]);
  useEffect(() => {
    load();
    return subscribe(load);
  }, [load]);
  return { alerts, sessions, loaded, reload: load };
}
