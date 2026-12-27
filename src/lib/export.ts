import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { getAlerts } from './db';
import { toCsv } from './stats';

/** Writes the full alert history to a CSV file and opens the share sheet. */
export async function exportCsv(): Promise<void> {
  const alerts = await getAlerts(0);
  const file = new File(Paths.cache, `noise-alarm-history-${new Date().toISOString().slice(0, 10)}.csv`);
  if (file.exists) file.delete();
  file.create();
  file.write(toCsv([...alerts].reverse()));
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Noise Alarm' });
  }
}
