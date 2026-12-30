/**
 * Makes phone files (`shared/phone-photos.ts`) for the library photos that have none: photos
 * uploaded before they existed, the photo sets, and imported ones. Only adds files and rows;
 * never replaces or deletes a photo. See `server/src/media/phone-files.ts`.
 *
 *   npm run images:phone-files -- --dry-run    # downloads and encodes, prints the sizes, stores nothing
 *   npm run images:phone-files
 *   npm run images:phone-files -- --prod       # production (PROD_DATABASE_URL), after confirming
 *
 * Needs the five R2_* variables, the same values as the Railway service (not for --dry-run).
 * Prints the target first. Re-runnable: a photo that has them is skipped.
 */
import '../shared/load-env';

import { parseArgs } from 'node:util';

import { Client } from 'pg';
import sharp from 'sharp';

import { scriptDatabaseUrl } from '../shared/database-target';
import { connectionTargetFor, privateHostHint } from '../shared/pg-connection';
import { createDownloader } from '../server/src/media/import';
import { mediaFromEnv } from '../server/src/media/media';
import { addPhoneFiles, type PhotoEncoder } from '../server/src/media/phone-files';

/** Upright (EXIF), at most the photo's own width. */
const encoder: PhotoEncoder = async (bytes) => {
  const upright = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
  return {
    width: upright.info.width,
    encode: (width, quality) => sharp(upright.data).resize({ width, withoutEnlargement: true }).webp({ quality, effort: 5 }).toBuffer()
  };
};

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false }, prod: { type: 'boolean', default: false } },
    strict: true
  });
  const dryRun = values['dry-run'];

  const url = await scriptDatabaseUrl({ prod: values.prod, script: 'images:phone-files' });
  const media = mediaFromEnv();
  if (!media && !dryRun) throw new Error('R2 is not configured: set all five R2_* variables, as on the Railway service.');

  const target = connectionTargetFor(url);
  const client = new Client({ connectionString: target.connectionString, ssl: target.ssl, application_name: 'site-phone-files' });
  await client.connect();
  try {
    const { rows } = await client.query<{ db: string }>('select current_database() as db');
    console.log(`database: ${rows[0].db} on ${new URL(target.connectionString).hostname}`);
    console.log(`R2: ${media ? media.publicBaseUrl : '(not configured)'}\n`);

    const downloader = createDownloader({ minIntervalMs: 250, log: (line) => console.log(line) });
    const outcomes = await addPhoneFiles(client, media, (u) => downloader.get(u), encoder, { dryRun, log: (line) => console.log(line) });
    const failed = outcomes.filter((o) => o.status === 'failed');
    console.log(`\n${dryRun ? 'Would make' : 'Made'} phone files for ${outcomes.length - failed.length} photo(s); ${failed.length} failed.`);
    for (const f of failed) console.log(`  ${f.url}\n    ${f.reason}`);
    if (dryRun) console.log('Nothing was stored (--dry-run).');
    if (failed.length > 0) process.exitCode = 2;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(`\nimages:phone-files failed: ${error instanceof Error ? error.message : error}`);
  const hint = privateHostHint(error);
  if (hint) console.error(hint);
  process.exit(1);
});
