import { useTranslation } from 'react-i18next';

import { Card, LinkRow, Screen } from '../../components/ui';

export default function SettingsIndex() {
  const { t } = useTranslation();
  return (
    <Screen>
      <Card>
        <LinkRow href="/settings/alarm" icon="🔔" title={t('settings.alarm')} desc={t('settings.alarmDesc')} />
        <LinkRow href="/settings/detection" icon="🎯" title={t('settings.detection')} desc={t('settings.detectionDesc')} />
        <LinkRow href="/settings/schedule" icon="🗓️" title={t('settings.schedule')} desc={t('settings.scheduleDesc')} />
        <LinkRow href="/settings/general" icon="⚙️" title={t('settings.general')} desc={t('settings.generalDesc')} />
      </Card>
    </Screen>
  );
}
