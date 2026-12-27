import { SOUNDS, SoundGroup, SoundKey } from './labels';

export type AlarmMode = 'sound' | 'vibration' | 'both';
export type VibrationPattern = 'short' | 'long' | 'heartbeat' | 'sos';
export type BundledSound = 'chime' | 'bell' | 'beep' | 'ping' | 'gong';
export const BUNDLED_SOUNDS: BundledSound[] = ['chime', 'bell', 'beep', 'ping', 'gong'];
export type Language = 'system' | 'en' | 'fa';

export type Schedule = {
  enabled: boolean;
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  startMinute: number;
  endMinute: number;
};

export type Settings = {
  onboarded: boolean;
  language: Language;
  enabledSounds: Record<SoundKey, boolean>;
  /** 0 (least sensitive) … 1 (most sensitive), per group. */
  sensitivity: Record<SoundGroup, number>;
  /** Loudness gate in dBFS; set by calibration. */
  gateDb: number;
  sustainSec: number;
  cooldownSec: number;

  alarmMode: AlarmMode;
  sound: BundledSound | 'custom';
  customSoundUri: string | null;
  volume: number;
  vibration: VibrationPattern;
  useAlarmStream: boolean;
  discreet: boolean;
  escalation: boolean;
  escalationDelaySec: number;
  speech: boolean;
  /** Empty means "use the default localized phrase". */
  speechText: string;

  batterySaver: boolean;
  batteryThreshold: number;
  autoPause: boolean;
  schedule: Schedule;
  summaryEnabled: boolean;
  /** Minute of day for the daily summary, or null to send it only when the schedule ends. */
  summaryAtMinute: number | null;
  dailyGoal: number;
  openOnBoot: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  language: 'system',
  enabledSounds: Object.fromEntries(SOUNDS.map((s) => [s.key, s.defaultOn])) as Record<SoundKey, boolean>,
  sensitivity: { mouth: 0.6, hand: 0.6 },
  gateDb: -50,
  sustainSec: 3,
  cooldownSec: 30,

  alarmMode: 'both',
  sound: 'chime',
  customSoundUri: null,
  volume: 0.8,
  vibration: 'heartbeat',
  useAlarmStream: false,
  discreet: false,
  escalation: true,
  escalationDelaySec: 10,
  speech: false,
  speechText: '',

  batterySaver: true,
  batteryThreshold: 0.2,
  autoPause: true,
  schedule: { enabled: false, days: [1, 2, 3, 4, 5], startMinute: 9 * 60, endMinute: 17 * 60 },
  summaryEnabled: true,
  summaryAtMinute: null,
  dailyGoal: 5,
  openOnBoot: true,
};

/** Merges stored settings over defaults so new fields get default values after updates. */
export function mergeSettings(stored: Partial<Settings> | null | undefined): Settings {
  if (!stored) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    enabledSounds: { ...DEFAULT_SETTINGS.enabledSounds, ...(stored.enabledSounds ?? {}) },
    sensitivity: { ...DEFAULT_SETTINGS.sensitivity, ...(stored.sensitivity ?? {}) },
    schedule: { ...DEFAULT_SETTINGS.schedule, ...(stored.schedule ?? {}) },
  };
}

/**
 * Sensitivity 0..1 → threshold for a group's summed classifier score
 * (higher sensitivity = lower threshold). Tuned on phone recordings, where
 * desk tapping scores ~0.3–0.6 and beatboxing ~0.15–0.35.
 */
export function thresholdFor(sensitivity: number): number {
  const s = Math.min(1, Math.max(0, sensitivity));
  return Math.round((0.4 - s * 0.3) * 100) / 100;
}

/**
 * When listening should stop automatically: today's schedule end if we're inside
 * today's scheduled window, otherwise 0 (no automatic stop).
 */
export function computeStopAt(schedule: Schedule, now: Date): number {
  if (!schedule.enabled || !schedule.days.includes(now.getDay())) return 0;
  const minute = now.getHours() * 60 + now.getMinutes();
  if (minute >= schedule.endMinute) return 0;
  const end = new Date(now);
  end.setHours(Math.floor(schedule.endMinute / 60), schedule.endMinute % 60, 0, 0);
  return end.getTime();
}

export type DetectorConfig = {
  labels: { name: string; group: SoundGroup; threshold: number }[];
  gateDb: number;
  sustainSec: number;
  cooldownSec: number;
  alarm: {
    mode: AlarmMode;
    sound: string;
    volume: number;
    vibration: VibrationPattern;
    useAlarmStream: boolean;
    discreet: boolean;
    escalation: boolean;
    escalationDelaySec: number;
    speech: boolean;
    speechText: string;
    speechLang: string;
  };
  batterySaver: boolean;
  batteryThreshold: number;
  autoPause: boolean;
  stopAtMs: number;
  summaryEnabled: boolean;
  summaryAtMinute: number;
  strings: Record<string, string | Record<string, string>>;
};

export type ConfigContext = {
  platform: 'ios' | 'android';
  /** Localized notification/speech strings for the native side. */
  strings: Record<string, string>;
  /** Localized lower-case sound names, keyed by app sound key. */
  soundNames: Record<SoundKey, string>;
  defaultSpeechText: string;
  speechLang: string;
  now: Date;
};

/** Builds the JSON config the native detector understands. Pure, so it is unit-tested. */
export function toDetectorConfig(s: Settings, ctx: ConfigContext): DetectorConfig {
  const labels: DetectorConfig['labels'] = [];
  const nativeSoundNames: Record<string, string> = {};
  for (const def of SOUNDS) {
    const native = ctx.platform === 'ios' ? def.ios : def.android;
    for (const n of native) nativeSoundNames[n] = ctx.soundNames[def.key];
    if (!s.enabledSounds[def.key]) continue;
    const threshold = thresholdFor(s.sensitivity[def.group]);
    for (const n of native) labels.push({ name: n, group: def.group, threshold });
  }
  const sound = s.sound === 'custom' && s.customSoundUri ? s.customSoundUri : s.sound === 'custom' ? 'chime' : s.sound;
  return {
    labels,
    gateDb: s.gateDb,
    sustainSec: s.sustainSec,
    cooldownSec: s.cooldownSec,
    alarm: {
      mode: s.alarmMode,
      sound,
      volume: s.volume,
      vibration: s.vibration,
      useAlarmStream: s.useAlarmStream,
      discreet: s.discreet,
      escalation: s.escalation,
      escalationDelaySec: s.escalationDelaySec,
      speech: s.speech,
      speechText: s.speechText.trim() || ctx.defaultSpeechText,
      speechLang: ctx.speechLang,
    },
    batterySaver: s.batterySaver,
    batteryThreshold: s.batteryThreshold,
    autoPause: s.autoPause,
    stopAtMs: computeStopAt(s.schedule, ctx.now),
    summaryEnabled: s.summaryEnabled,
    summaryAtMinute: s.summaryEnabled && s.summaryAtMinute != null ? s.summaryAtMinute : -1,
    strings: { ...ctx.strings, soundNames: nativeSoundNames },
  };
}
