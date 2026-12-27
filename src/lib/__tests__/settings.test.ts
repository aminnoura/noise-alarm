import { SOUNDS } from '../labels';
import { computeStopAt, DEFAULT_SETTINGS, mergeSettings, Settings, thresholdFor, toDetectorConfig } from '../settings';

const soundNames = Object.fromEntries(SOUNDS.map((s) => [s.key, `name-${s.key}`])) as Record<string, string>;
const ctx = (platform: 'ios' | 'android', now = new Date(2026, 11, 22, 10, 0)) => ({
  platform,
  strings: { alarmTitle: 'Shh' },
  soundNames: soundNames as never,
  defaultSpeechText: 'Default phrase',
  speechLang: 'en-US',
  now,
});

describe('thresholdFor', () => {
  it('maps higher sensitivity to a lower confidence threshold', () => {
    expect(thresholdFor(0)).toBe(0.4);
    expect(thresholdFor(1)).toBe(0.1);
    expect(thresholdFor(0.6)).toBeCloseTo(0.22, 2);
    expect(thresholdFor(2)).toBe(0.1);
  });
});

describe('toDetectorConfig', () => {
  it('only sends enabled sounds, with platform-specific labels', () => {
    const s: Settings = {
      ...DEFAULT_SETTINGS,
      enabledSounds: { ...DEFAULT_SETTINGS.enabledSounds, humming: true, drumming: false, tapping: false, knocking: false, whistling: false, beatboxing: false, singing: false },
    };
    const android = toDetectorConfig(s, ctx('android'));
    expect(android.labels.map((l) => l.name)).toEqual(['Humming']);
    const ios = toDetectorConfig(s, ctx('ios'));
    expect(ios.labels.map((l) => l.name)).toEqual(['humming']);
  });

  it('uses the per-group sensitivity for each label', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, sensitivity: { mouth: 1, hand: 0 } };
    const cfg = toDetectorConfig(s, ctx('android'));
    expect(cfg.labels.find((l) => l.name === 'Humming')?.threshold).toBe(0.1);
    expect(cfg.labels.find((l) => l.name === 'Knock')?.threshold).toBe(0.4);
  });

  it('maps every native label to a localized sound name', () => {
    const cfg = toDetectorConfig(DEFAULT_SETTINGS, ctx('android'));
    const names = cfg.strings.soundNames as Record<string, string>;
    expect(names['Wood block']).toBe('name-drumming');
    expect(names.Humming).toBe('name-humming');
    expect(cfg.strings.alarmTitle).toBe('Shh');
  });

  it('falls back to the default phrase and a bundled sound', () => {
    const cfg = toDetectorConfig({ ...DEFAULT_SETTINGS, speechText: '  ', sound: 'custom', customSoundUri: null }, ctx('ios'));
    expect(cfg.alarm.speechText).toBe('Default phrase');
    expect(cfg.alarm.sound).toBe('chime');
    const custom = toDetectorConfig({ ...DEFAULT_SETTINGS, sound: 'custom', customSoundUri: 'file:///x.m4a' }, ctx('ios'));
    expect(custom.alarm.sound).toBe('file:///x.m4a');
  });

  it('encodes "summary when schedule ends" as -1', () => {
    expect(toDetectorConfig({ ...DEFAULT_SETTINGS, summaryAtMinute: null }, ctx('ios')).summaryAtMinute).toBe(-1);
    expect(toDetectorConfig({ ...DEFAULT_SETTINGS, summaryAtMinute: 600 }, ctx('ios')).summaryAtMinute).toBe(600);
    expect(toDetectorConfig({ ...DEFAULT_SETTINGS, summaryEnabled: false, summaryAtMinute: 600 }, ctx('ios')).summaryAtMinute).toBe(-1);
  });
});

describe('computeStopAt', () => {
  const schedule = { enabled: true, days: [1, 2, 3, 4, 5], startMinute: 540, endMinute: 1020 };

  it('returns today\'s end time inside a scheduled day', () => {
    const now = new Date(2026, 11, 22, 10, 0); // Tuesday
    expect(computeStopAt(schedule, now)).toBe(new Date(2026, 11, 22, 17, 0).getTime());
  });

  it('returns 0 after the end, on unscheduled days, or when disabled', () => {
    expect(computeStopAt(schedule, new Date(2026, 11, 22, 18, 0))).toBe(0);
    expect(computeStopAt(schedule, new Date(2026, 11, 20, 10, 0))).toBe(0); // Sunday
    expect(computeStopAt({ ...schedule, enabled: false }, new Date(2026, 11, 22, 10, 0))).toBe(0);
  });
});

describe('mergeSettings', () => {
  it('fills in fields added after the settings were saved', () => {
    const merged = mergeSettings({ volume: 0.3, enabledSounds: { humming: false } as never });
    expect(merged.volume).toBe(0.3);
    expect(merged.enabledSounds.humming).toBe(false);
    expect(merged.enabledSounds.drumming).toBe(true);
    expect(merged.schedule.days).toEqual([1, 2, 3, 4, 5]);
  });
});
