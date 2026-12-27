import { AlertRow, falseAlarmRate, goalStreak, longestQuietToday, perDay, perHour, toCsv, topSound } from '../stats';

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const alert = (ts: number, sound: AlertRow['sound'] = 'humming', falseAlarm = false): AlertRow => ({
  id: String(ts),
  ts,
  sound,
  label: 'Humming',
  falseAlarm,
});

describe('aggregates', () => {
  const alerts = [alert(at(22, 10)), alert(at(22, 10, 30), 'drumming'), alert(at(21, 15)), alert(at(22, 11), 'humming', true)];

  it('counts alerts per day, ignoring false alarms', () => {
    const days = perDay(alerts, 3, at(22, 12));
    expect(days.map((d) => d.count)).toEqual([0, 1, 2]);
  });

  it('counts alerts per hour', () => {
    const hours = perHour(alerts);
    expect(hours[10]).toBe(2);
    expect(hours[15]).toBe(1);
    expect(hours[11]).toBe(0);
  });

  it('finds the most common habit and the false alarm rate', () => {
    expect(topSound(alerts)).toEqual({ sound: 'humming', count: 2 });
    expect(falseAlarmRate(alerts)).toBe(0.25);
    expect(topSound([])).toBeNull();
  });
});

describe('longestQuietToday', () => {
  it('splits listening sessions by alerts', () => {
    const sessions = [{ start: at(22, 9), end: at(22, 12) }];
    const alerts = [alert(at(22, 9, 30)), alert(at(22, 11))];
    // gaps: 30m, 90m, 60m
    expect(longestQuietToday(alerts, sessions, at(22, 13))).toBe(90 * 60_000);
  });

  it('counts an open session up to now', () => {
    expect(longestQuietToday([], [{ start: at(22, 9), end: null }], at(22, 9, 45))).toBe(45 * 60_000);
  });
});

describe('goalStreak', () => {
  it('counts listening days at or under the goal and skips days without listening', () => {
    const sessions = [
      { start: at(19, 9), end: at(19, 17) }, // Fri: 3 alerts (over goal 2)
      { start: at(21, 9), end: at(21, 17) }, // Mon: 1 alert
      { start: at(22, 9), end: null }, // Tue: 2 alerts
    ];
    const alerts = [alert(at(19, 10)), alert(at(19, 11)), alert(at(19, 12)), alert(at(21, 10)), alert(at(22, 10)), alert(at(22, 11))];
    expect(goalStreak(alerts, sessions, 2, at(22, 12))).toBe(2);
    expect(goalStreak(alerts, sessions, 3, at(22, 12))).toBe(3);
  });
});

describe('toCsv', () => {
  it('escapes values and writes a header', () => {
    const csv = toCsv([{ ...alert(at(22, 10)), label: 'Chewing, mastication', group: 'mouth', score: 0.5, durationSec: 3, level: 1 }]);
    const [header, row] = csv.trim().split('\n');
    expect(header).toBe('id,time,sound,native_label,group,confidence,duration_sec,level,false_alarm');
    expect(row).toContain('"Chewing, mastication"');
    expect(row).toContain(',0.50,3.0,1,no');
  });
});
