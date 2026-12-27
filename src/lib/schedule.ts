import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import i18n from './i18n';
import { Schedule } from './settings';

/** (Re)schedules the weekly "time to start listening" reminders. */
export async function syncScheduleReminders(schedule: Schedule): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (!schedule.enabled) return;
  const hour = Math.floor(schedule.startMinute / 60);
  const minute = schedule.startMinute % 60;
  for (const day of schedule.days) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: i18n.t('schedule.reminderTitle'),
        body: i18n.t('schedule.reminderBody'),
        data: { url: '/autostart?listen=1' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: day + 1, // expo: 1 = Sunday
        hour,
        minute,
        ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
      },
    });
  }
}
