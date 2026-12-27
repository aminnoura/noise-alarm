import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import NoiseDetector from '../../modules/noise-detector';
import { syncEvents } from './db';
import i18n from './i18n';

export const ALARM_CATEGORY = 'noise-alarm';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** iOS alarm notification buttons. Android buttons are built natively. */
export async function registerCategories() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Reminders',
      importance: Notifications.AndroidImportance.HIGH,
    });
    return;
  }
  await Notifications.setNotificationCategoryAsync(ALARM_CATEGORY, [
    { identifier: 'ok', buttonTitle: i18n.t('native.ok'), options: { opensAppToForeground: false } },
    { identifier: 'snooze', buttonTitle: i18n.t('native.snooze'), options: { opensAppToForeground: false } },
    { identifier: 'false', buttonTitle: i18n.t('native.falseAlarm'), options: { opensAppToForeground: false } },
  ]);
}

function handleResponse(response: Notifications.NotificationResponse) {
  const req = response.notification.request;
  const data = req.content.data as { url?: string } | undefined;
  if (data?.url) {
    router.push(data.url as never);
    return;
  }
  // iOS alarm notifications are posted natively with id "noise-alarm|<eventId>|<label>".
  if (req.identifier.startsWith(`${ALARM_CATEGORY}|`)) {
    const [, eventId, label] = req.identifier.split('|');
    if (response.actionIdentifier === 'snooze') NoiseDetector.snooze(15);
    if (response.actionIdentifier === 'false') {
      NoiseDetector.markFalseAlarm(eventId, label);
      syncEvents().catch(() => {});
    }
  }
}

export function listenForResponses(): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener(handleResponse);
  const last = Notifications.getLastNotificationResponse();
  if (last) handleResponse(last);
  return () => sub.remove();
}
