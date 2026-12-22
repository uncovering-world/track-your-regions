/**
 * The files a traveller downloads their own data as (#591), under
 * `/api/users/me/export`: read through the client, whose token a plain link
 * would not carry, and saved by the page.
 */

import type { ExportFormat } from '@tyr/shared/accountExport';
import { getUsersMeExport, getUsersMeExportCsv } from './client.generated';

/** The file as it is saved: the JSON indented, since a person opens it too; the CSV byte for byte. */
export async function readMyExport(format: ExportFormat): Promise<Blob> {
  if (format === 'csv') return getUsersMeExportCsv();
  return new Blob([JSON.stringify(await getUsersMeExport(), null, 2)], { type: 'application/json' });
}
