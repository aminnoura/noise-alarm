import { RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, TextInput, View } from 'react-native';

import NoiseDetector from '../../../modules/noise-detector';
import { Button, Card, Chip, Divider, H, Screen, Segmented, SliderRow, Stepper, T, ToggleRow } from '../../components/ui';
import { buildConfigJson, ensureMicPermission, testAlarm } from '../../lib/detector';
import { AlarmMode, BUNDLED_SOUNDS, VibrationPattern } from '../../lib/settings';
import { useSettings } from '../../lib/store';
import { useTheme } from '../../lib/theme';

const VIBRATIONS: VibrationPattern[] = ['short', 'long', 'heartbeat', 'sos'];

export default function AlarmSettings() {
  const { t } = useTranslation();
  const c = useTheme();
  const { settings: s, update } = useSettings();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder);
  const resumeAfter = useRef(false);

  const preview = (sound: string, customUri?: string | null) => {
    testAlarm({ ...s, alarmMode: 'sound', escalation: false, speech: false, discreet: false, sound: sound as never, customSoundUri: customUri ?? s.customSoundUri });
  };

  const toggleRecording = async () => {
    try {
      if (rec.isRecording) {
        await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        const uri = recorder.uri;
        if (uri) {
          const src = new File(uri);
          const dest = new File(Paths.document, `custom-alarm-${Date.now()}.m4a`);
          src.copy(dest);
          if (s.customSoundUri) {
            try {
              const old = new File(s.customSoundUri);
              if (old.exists) old.delete();
            } catch {}
          }
          update({ sound: 'custom', customSoundUri: dest.uri });
          preview('custom', dest.uri);
        }
        if (resumeAfter.current) {
          resumeAfter.current = false;
          await NoiseDetector.start(buildConfigJson(s));
        }
        return;
      }
      if (!(await ensureMicPermission())) return;
      // Free the microphone while recording.
      if (NoiseDetector.getState().running) {
        resumeAfter.current = true;
        NoiseDetector.stop();
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      Alert.alert(t('alarm.record'), String(e));
    }
  };

  return (
    <Screen>
      <Card>
        <H>{t('alarm.mode')}</H>
        <Segmented<AlarmMode>
          value={s.alarmMode}
          onChange={(v) => update({ alarmMode: v })}
          options={[
            { value: 'sound', label: t('alarm.modeSound') },
            { value: 'vibration', label: t('alarm.modeVibration') },
            { value: 'both', label: t('alarm.modeBoth') },
          ]}
        />
      </Card>

      {s.alarmMode !== 'vibration' && (
        <Card>
          <H>{t('alarm.sound')}</H>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {BUNDLED_SOUNDS.map((name) => (
              <Chip
                key={name}
                label={t(`alarm.soundNames.${name}`)}
                active={s.sound === name}
                onPress={() => {
                  update({ sound: name });
                  preview(name);
                }}
              />
            ))}
            {s.customSoundUri ? (
              <Chip
                label={`🎤 ${t('alarm.soundNames.custom')}`}
                active={s.sound === 'custom'}
                onPress={() => {
                  update({ sound: 'custom' });
                  preview('custom');
                }}
              />
            ) : null}
          </View>
          <Divider />
          <Button
            title={rec.isRecording ? `⏺ ${t('alarm.recording')} ${Math.round(rec.durationMillis / 1000)}s` : `🎤 ${t('alarm.record')}`}
            variant={rec.isRecording ? 'danger' : 'soft'}
            onPress={toggleRecording}
          />
          <T muted style={{ fontSize: 13, marginTop: 6 }}>{t('alarm.recordHint')}</T>
          <Divider />
          <SliderRow label={t('alarm.volume')} value={s.volume} onChange={(v) => update({ volume: v })} display={`${Math.round(s.volume * 100)}%`} />
          {Platform.OS === 'android' && (
            <ToggleRow title={t('alarm.alarmStream')} desc={t('alarm.alarmStreamDesc')} value={s.useAlarmStream} onChange={(v) => update({ useAlarmStream: v })} />
          )}
        </Card>
      )}

      {s.alarmMode !== 'sound' && (
        <Card>
          <H>{t('alarm.vibration')}</H>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {VIBRATIONS.map((v) => (
              <Chip
                key={v}
                label={t(`alarm.vib.${v}`)}
                active={s.vibration === v}
                onPress={() => {
                  update({ vibration: v });
                  testAlarm({ ...s, alarmMode: 'vibration', vibration: v, escalation: false, speech: false }, 0);
                }}
              />
            ))}
          </View>
        </Card>
      )}

      <Card>
        <ToggleRow title={t('alarm.escalation')} desc={t('alarm.escalationDesc')} value={s.escalation} onChange={(v) => update({ escalation: v })} />
        {s.escalation && (
          <Stepper
            label={t('alarm.escalationDelay')}
            value={s.escalationDelaySec}
            min={5}
            max={60}
            step={5}
            onChange={(v) => update({ escalationDelaySec: v })}
            format={(v) => t('common.seconds', { n: v })}
          />
        )}
        <Divider />
        <ToggleRow title={t('alarm.speech')} desc={t('alarm.speechDesc')} value={s.speech} onChange={(v) => update({ speech: v })} />
        {s.speech && (
          <TextInput
            defaultValue={s.speechText}
            placeholder={t('alarm.speechDefault')}
            placeholderTextColor={c.muted}
            onEndEditing={(e) => update({ speechText: e.nativeEvent.text })}
            style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 12, color: c.text, marginTop: 6, textAlign: 'auto' }}
          />
        )}
        <Divider />
        <ToggleRow title={t('alarm.discreet')} desc={t('alarm.discreetDesc')} value={s.discreet} onChange={(v) => update({ discreet: v })} />
      </Card>

      <Card style={{ gap: 10 }}>
        <Button title={`▶ ${t('alarm.test')}`} onPress={() => testAlarm(s, 0)} />
        {s.escalation && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[1, 2, 3].map((l) => (
              <Button key={l} title={t('alarm.testLevel', { n: l })} variant="soft" onPress={() => testAlarm(s, l)} style={{ flex: 1, paddingHorizontal: 6 }} />
            ))}
          </View>
        )}
      </Card>
    </Screen>
  );
}
