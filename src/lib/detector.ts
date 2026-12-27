import { AudioModule } from 'expo-audio';
import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import NoiseDetector, { AlarmEvent, DetectorState, LevelEvent } from '../../modules/noise-detector';
import { endSession, startSession, syncEvents } from './db';
import i18n, { nativeSoundNames, nativeStrings, speechLang } from './i18n';
import { Settings, toDetectorConfig } from './settings';

export function buildConfigJson(settings: Settings, now = new Date()): string {
  return JSON.stringify(
    toDetectorConfig(settings, {
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      strings: nativeStrings(),
      soundNames: nativeSoundNames(),
      defaultSpeechText: i18n.t('alarm.speechDefault'),
      speechLang: speechLang(),
      now,
    })
  );
}

export async function ensureMicPermission(): Promise<boolean> {
  const status = await AudioModule.requestRecordingPermissionsAsync();
  return status.granted;
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const next = await Notifications.requestPermissionsAsync();
  return next.granted;
}

export class MicPermissionError extends Error {}

export async function startListening(settings: Settings): Promise<void> {
  if (!(await ensureMicPermission())) throw new MicPermissionError(i18n.t('errors.micDenied'));
  await ensureNotificationPermission().catch(() => false);
  await NoiseDetector.start(buildConfigJson(settings));
  await startSession();
}

export async function stopListening(): Promise<void> {
  NoiseDetector.stop();
  await endSession();
  await syncEvents();
}

/** Sends updated settings to the running detector. */
export function pushConfig(settings: Settings) {
  try {
    if (NoiseDetector.getState().running) NoiseDetector.updateConfig(buildConfigJson(settings));
  } catch {
    // native module not ready
  }
}

export function testAlarm(settings: Settings, level = 0) {
  NoiseDetector.testAlarm(buildConfigJson(settings), level);
}

const initialState: DetectorState = { running: false, snoozedUntil: 0, pausedReason: null, batterySaver: false };

/** Live detector state, level meter and last alarm (while the app is open). */
export function useDetector() {
  const [state, setState] = useState<DetectorState>(() => {
    try {
      return NoiseDetector.getState();
    } catch {
      return initialState;
    }
  });
  const [level, setLevel] = useState<LevelEvent>({ db: -100, top: null, score: 0 });
  const [lastAlarm, setLastAlarm] = useState<AlarmEvent | null>(null);

  useEffect(() => {
    const subs = [
      NoiseDetector.addListener('onState', (s) => {
        setState(s);
        if (!s.running) endSession().catch(() => {});
      }),
      NoiseDetector.addListener('onLevel', setLevel),
      NoiseDetector.addListener('onAlarm', (a) => {
        setLastAlarm(a);
        syncEvents().catch(() => {});
      }),
    ];
    setState(NoiseDetector.getState());
    return () => subs.forEach((s) => s.remove());
  }, []);

  return { state, level, lastAlarm };
}

/**
 * Measures the room for `seconds` and returns the ambient level and a loudness gate
 * 10 dB above it. Listening pauses during the measurement and resumes afterwards.
 */
export async function runCalibration(settings: Settings, seconds = 10): Promise<{ ambient: number; gate: number }> {
  if (!(await ensureMicPermission())) throw new MicPermissionError(i18n.t('errors.micDenied'));
  const wasRunning = NoiseDetector.getState().running;
  if (wasRunning) NoiseDetector.stop();
  let gate = settings.gateDb;
  try {
    const ambient = Math.round(await NoiseDetector.calibrate(seconds));
    gate = Math.min(-20, Math.max(-70, ambient + 10));
    return { ambient, gate };
  } finally {
    if (wasRunning) await NoiseDetector.start(buildConfigJson({ ...settings, gateDb: gate }));
  }
}
