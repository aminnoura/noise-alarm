<p align="center"><img src="assets/logo-rounded.png" width="120" alt="Noise Alarm logo"></p>

# Noise Alarm

A React Native (Expo) app that listens in the background and nudges you when *you* get noisy at work, such as humming, beatboxing, whistling or drumming on the desk (ضرب گرفتن روی میز). Depending on your settings, the nudge is a sound, a vibration, a spoken reminder, or a mix of these.

Sound is classified **on the device** and is never recorded, saved or uploaded.

## Screenshots

<table align="center">
  <tr>
    <td align="center"><img src="docs/screenshots/home.png" width="200" alt="Home screen while listening, with sound level, meeting mode and daily goal"><br>Home</td>
    <td align="center"><img src="docs/screenshots/stats.png" width="200" alt="Stats screen with alerts per day and per hour"><br>Stats</td>
    <td align="center"><img src="docs/screenshots/history.png" width="200" alt="History screen with sound filters and Not me buttons"><br>History</td>
    <td align="center"><img src="docs/screenshots/detection.png" width="200" alt="Detection settings with a toggle for each sound and sensitivity sliders"><br>Detection</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/alarm.png" width="200" alt="Alarm settings with sound, vibration and escalation options"><br>Alarm</td>
    <td align="center"><img src="docs/screenshots/onboarding.png" width="200" alt="Welcome screen explaining that sound stays on the phone"><br>Onboarding</td>
    <td align="center"><img src="docs/screenshots/home-dark.png" width="200" alt="Home screen in dark mode"><br>Dark mode</td>
    <td align="center"><img src="docs/screenshots/home-fa.png" width="200" alt="Home screen in Persian with right-to-left layout"><br>Persian (RTL)</td>
  </tr>
</table>

Taken on the iOS simulator with sample data.

## How it works

```
JS (UI, settings) ──start(config)/stop/updateConfig──▶ native NoiseDetector module
                   ◀──events: level, alarm, state ───
Native: mic → loudness gate (dBFS) → sound classifier → sustain/cooldown → alarm
```

The detection loop runs in native code, so it keeps working while JS is suspended:

| | Android | iOS |
|---|---|---|
| Background | Foreground service (`microphone` type) + persistent notification | `UIBackgroundModes: audio` |
| Audio | `AudioRecord`, 16 kHz mono | `AVAudioEngine` input tap |
| Classifier | YAMNet via MediaPipe Tasks Audio (`yamnet.tflite`, bundled) | Apple `SoundAnalysis`, built-in classifier |

An alarm fires when an enabled sound reaches its confidence threshold in about 60% of the analysis windows over the last N seconds (the default N is 3). One knock never fires it. Quiet audio is never sent to the classifier, which saves battery.

The native module is in [`modules/noise-detector`](modules/noise-detector). The app is in [`src/app`](src/app) (expo-router) and [`src/lib`](src/lib).

## Features

**Detection**
- Per-sound toggles in two groups: mouth sounds (humming, whistling, beatboxing, singing, chewing) and hand & desk sounds (tapping, knocking, drumming, finger snapping, clapping)
- A sensitivity setting for each group, plus how long the noise must last and the quiet time after an alarm
- Ambient calibration, which sets the loudness gate 10 dB above the room's normal level
- Adaptive sensitivity: each "False alarm" tap raises that sound's threshold by 0.05

**Alarm**
- Sound, vibration, or both
- Escalation: a gentle buzz first, then a stronger vibration with sound, then a spoken reminder
- Text-to-speech reminder with your own phrase, in English or Persian
- Five bundled sounds, or record your own; volume control; on Android, an option to ring even on silent
- Vibration patterns: short, long, heartbeat, SOS
- Discreet headphone mode: sound plays only in headphones, and only vibration is used otherwise
- Notification actions: OK, Snooze 15 min, False alarm

**Control**
- Meeting / snooze mode (15–120 min) with a countdown
- Smart auto-pause during calls, when another app takes the mic, or while media plays through the speaker
- Battery saver: analyzes less often when the battery is low
- Work-hours schedule: a reminder at the start and an automatic stop at the end
- Opens again after a phone restart (Android only, see below)

**Insights**
- History with filters, and a "Not me" button to mark false alarms
- Stats: alerts per day and per hour, most common habit, false-alarm rate
- A daily goal with a progress ring, a streak, and the longest quiet stretch today
- A daily summary notification
- CSV export

**App**
- Onboarding (permissions and calibration)
- English and Persian (right-to-left), with dark mode

## Run it

Requires Node 22+, Android Studio and/or Xcode. Expo Go won't work, because the app contains custom native code.

```bash
npm install
npx expo run:android --device     # or: npx expo run:ios --device
```

Standalone Android APK, no dev server needed:

```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Checks:

```bash
npm run typecheck
npm test
```

## Platform limits

- **Starting after a reboot (Android).** Android 14+ does not let an app start the microphone from the background. After a restart the app therefore reopens itself and resumes listening. This needs the **Display over other apps** permission (Settings → General). Without it, you get a "Tap to resume" notification instead. Some OEMs (Xiaomi, Oppo, Vivo, Samsung) also need the app allowed under *Autostart* or *Unrestricted battery*.
- **iOS** does not allow apps to launch themselves after a restart. While listening, iOS shows the orange mic dot. Listening stops if iOS terminates the app.
- **Scheduled start.** For the same OS reasons, the schedule sends a reminder at the start time instead of turning the mic on by itself.
- The app can't tell *whose* humming it hears. If a colleague hums nearby, you get the alert too.

## Credits

- YAMNet model: [MediaPipe audio classifier](https://ai.google.dev/edge/mediapipe/solutions/audio/audio_classifier), Apache 2.0.

## License

[MIT](LICENSE). Bundled third-party work is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
