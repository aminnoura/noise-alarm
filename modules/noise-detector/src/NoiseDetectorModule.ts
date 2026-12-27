import { NativeModule, requireNativeModule } from 'expo';

import { DetectorState, NoiseDetectorModuleEvents } from './NoiseDetector.types';

declare class NoiseDetectorModule extends NativeModule<NoiseDetectorModuleEvents> {
  /** Starts background listening. `configJson` is a serialized DetectorConfig. */
  start(configJson: string): Promise<boolean>;
  stop(): void;
  updateConfig(configJson: string): void;
  snooze(minutes: number): void;
  resume(): void;
  getState(): DetectorState;
  /** Plays the alarm once. Level 0 plays everything the config enables. */
  testAlarm(configJson: string, level: number): void;
  /** Returns pending events as JSON lines and clears the native log. */
  drainEvents(): string;
  markFalseAlarm(eventId: string, label: string): void;
  getLearning(): Record<string, number>;
  resetLearning(): void;
  getTodayCounts(): Record<string, number>;
  /** Records ambient sound and returns its median level in dBFS. */
  calibrate(seconds: number): Promise<number>;
  headphonesConnected(): boolean;
  /** Android: open the app after a reboot. No-op on iOS. */
  setBootOptions(openOnBoot: boolean, title: string, body: string): void;
  canDrawOverlays(): boolean;
  openOverlaySettings(): void;
}

export default requireNativeModule<NoiseDetectorModule>('NoiseDetector');
