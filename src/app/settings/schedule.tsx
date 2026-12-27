import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Card, Chip, Divider, H, Screen, Segmented, Stepper, T, ToggleRow } from '../../components/ui';
import { useSettings } from '../../lib/store';

function formatMinute(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export default function ScheduleSettings() {
  const { t } = useTranslation();
  const { settings: s, update } = useSettings();
  const weekdays = t('schedule.weekdays', { returnObjects: true }) as string[];
  const sched = s.schedule;
  const setSched = (patch: Partial<typeof sched>) => update((p) => ({ schedule: { ...p.schedule, ...patch } }));

  return (
    <Screen>
      <Card>
        <ToggleRow title={t('schedule.enabled')} desc={t('schedule.enabledDesc')} value={sched.enabled} onChange={(v) => setSched({ enabled: v })} />
        {sched.enabled && (
          <>
            <Divider />
            <H>{t('schedule.days')}</H>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {weekdays.map((name, day) => (
                <Chip
                  key={day}
                  label={name}
                  active={sched.days.includes(day)}
                  onPress={() =>
                    setSched({ days: sched.days.includes(day) ? sched.days.filter((d) => d !== day) : [...sched.days, day].sort() })
                  }
                />
              ))}
            </View>
            <Divider />
            <Stepper
              label={t('schedule.start')}
              value={sched.startMinute}
              min={0}
              max={Math.max(0, sched.endMinute - 15)}
              step={15}
              onChange={(v) => setSched({ startMinute: v })}
              format={formatMinute}
            />
            <Stepper
              label={t('schedule.end')}
              value={sched.endMinute}
              min={sched.startMinute + 15}
              max={24 * 60 - 15}
              step={15}
              onChange={(v) => setSched({ endMinute: v })}
              format={formatMinute}
            />
            <T muted style={{ fontSize: 13, marginTop: 8 }}>ℹ️ {t('schedule.note')}</T>
          </>
        )}
      </Card>

      <Card>
        <ToggleRow title={t('schedule.summary')} desc={t('schedule.summaryDesc')} value={s.summaryEnabled} onChange={(v) => update({ summaryEnabled: v })} />
        {s.summaryEnabled && (
          <>
            <H style={{ marginTop: 8 }}>{t('schedule.summaryAt')}</H>
            <Segmented<'end' | 'time'>
              value={s.summaryAtMinute == null ? 'end' : 'time'}
              onChange={(v) => update({ summaryAtMinute: v === 'end' ? null : 17 * 60 + 30 })}
              options={[
                { value: 'end', label: t('schedule.summaryAtEnd') },
                { value: 'time', label: t('schedule.summaryAtTime') },
              ]}
            />
            {s.summaryAtMinute != null && (
              <Stepper
                label={t('schedule.summaryAt')}
                value={s.summaryAtMinute}
                min={0}
                max={24 * 60 - 15}
                step={15}
                onChange={(v) => update({ summaryAtMinute: v })}
                format={formatMinute}
              />
            )}
          </>
        )}
      </Card>
    </Screen>
  );
}
