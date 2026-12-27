export type LevelEvent = {
  /** Current loudness in dBFS (about -100 for silence, 0 for clipping). */
  db: number;
  /** Top classifier label of the last analyzed window, if any. */
  top: string | null;
  score: number;
};

export type AlarmEvent = {
  id: string;
  ts: number;
  label: string;
  group: 'mouth' | 'hand';
  score: number;
  durationSec: number;
  level: number;
};

export type DetectorState = {
  running: boolean;
  /** Epoch ms; 0 when not snoozed. */
  snoozedUntil: number;
  pausedReason: 'snoozed' | 'call' | 'mic' | 'media' | null;
  batterySaver: boolean;
  /** Set when listening stopped because of an error (e.g. the classifier failed to load). */
  error?: string | null;
};

/** Line in the native event log, drained by JS into SQLite. */
export type NativeLogEvent =
  | ({ type: 'alarm' } & AlarmEvent)
  | { type: 'false_alarm'; id: string; ts: number; label: string };

export type NoiseDetectorModuleEvents = {
  onLevel: (event: LevelEvent) => void;
  onAlarm: (event: AlarmEvent) => void;
  onState: (event: DetectorState) => void;
};
