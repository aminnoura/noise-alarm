export type SoundGroup = 'mouth' | 'hand';

export type SoundKey =
  | 'humming'
  | 'whistling'
  | 'beatboxing'
  | 'singing'
  | 'chewing'
  | 'tapping'
  | 'knocking'
  | 'drumming'
  | 'snapping'
  | 'clapping';

export type SoundDef = {
  key: SoundKey;
  group: SoundGroup;
  defaultOn: boolean;
  /** Apple SoundAnalysis (SNClassifierIdentifier.version1) identifiers. */
  ios: string[];
  /** YAMNet display names (Android, MediaPipe). */
  android: string[];
};

/** Each app-level sound maps to one or more native classifier labels. */
export const SOUNDS: SoundDef[] = [
  { key: 'humming', group: 'mouth', defaultOn: true, ios: ['humming'], android: ['Humming'] },
  { key: 'whistling', group: 'mouth', defaultOn: true, ios: ['whistling'], android: ['Whistling', 'Whistle'] },
  { key: 'beatboxing', group: 'mouth', defaultOn: true, ios: ['beatboxing'], android: ['Beatboxing'] },
  { key: 'singing', group: 'mouth', defaultOn: true, ios: ['singing', 'rapping', 'yodeling'], android: ['Singing', 'Rapping', 'Yodeling'] },
  { key: 'chewing', group: 'mouth', defaultOn: false, ios: ['chewing'], android: ['Chewing, mastication'] },
  { key: 'tapping', group: 'hand', defaultOn: true, ios: ['tap', 'thump_thud'], android: ['Tap', 'Thump, thud', 'Thunk'] },
  { key: 'knocking', group: 'hand', defaultOn: true, ios: ['knock', 'door'], android: ['Knock', 'Door'] },
  {
    key: 'drumming',
    group: 'hand',
    defaultOn: true,
    ios: ['drum', 'drum_kit', 'snare_drum', 'bass_drum', 'tabla', 'wood_block', 'percussion', 'drum_machine'],
    android: ['Drum', 'Drum kit', 'Drum roll', 'Snare drum', 'Bass drum', 'Tabla', 'Wood block', 'Percussion', 'Drum machine'],
  },
  { key: 'snapping', group: 'hand', defaultOn: false, ios: ['finger_snapping'], android: ['Finger snapping'] },
  { key: 'clapping', group: 'hand', defaultOn: false, ios: ['clapping'], android: ['Clapping'] },
];

export const SOUND_KEYS = SOUNDS.map((s) => s.key);

const nativeToKey = new Map<string, SoundKey>();
for (const s of SOUNDS) for (const n of [...s.ios, ...s.android]) nativeToKey.set(n, s.key);

/** Maps a native classifier label back to the app's sound key. */
export function soundKeyFor(nativeLabel: string): SoundKey | null {
  return nativeToKey.get(nativeLabel) ?? null;
}

export function soundDef(key: SoundKey): SoundDef {
  return SOUNDS.find((s) => s.key === key)!;
}
