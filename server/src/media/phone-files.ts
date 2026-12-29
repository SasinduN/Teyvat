/**
 * Phone files in the database and R2 (`media_phone_files`, 0036; the rule is
 * `shared/phone-photos.ts`): reading them for a page, storing one, and making the missing ones
 * (`npm run images:phone-files`). Nothing here replaces or deletes a photo.
 */
import type { PoolClient } from 'pg';

import { SNIFF_BYTES, sniffImage, type StoredImageType } from '../../../shared/image-sniff';
import { makePhoneFiles, type PhoneFile } from '../../../shared/phone-photos';
import { FULL_WIDTH, PRIMARY_WIDTH, usableVariants } from '../../../shared/photo-assets';
import { isUnderBase, newObjectKey, objectUrl, type MediaConfig } from './media';

type Queryable = Pick<PoolClient, 'query'>;

/** Each photo's phone `srcset`, by its URL. `url` narrows it to one photo. */
export async function loadPhoneSrcSets(db: Queryable, url?: string): Promise<Record<string, string>> {
  const { rows } = await db.query<{ url: string; srcset: string }>(
    `select m.url, string_agg(p.url || ' ' || p.width || 'w', ', ' order by p.width) as srcset
       from public.media_phone_files p join public.media m on m.id = p.media_id
      where $1::text is null or m.url = $1
      group by m.url`,
    [url ?? null]
  );
  return Object.fromEntries(rows.map((r) => [r.url, r.srcset]));
}

/** The R2 keys of these photos' phone files, for deleting them with the photo. */
export async function phoneFileKeys(db: Queryable, mediaKeys: string[]): Promise<string[]> {
  const { rows } = await db.query<{ key: string }>(
    `select p.key from public.media_phone_files p join public.media m on m.id = p.media_id where m.key = any($1::text[]) order by p.key`,
    [mediaKeys]
  );
  return rows.map((r) => r.key);
}

/** A phone file's type from its bytes: the two formats an encoder here makes. */
export function phoneFileType(bytes: Uint8Array): Extract<StoredImageType, 'image/webp' | 'image/jpeg'> | null {
  const sniffed = sniffImage(bytes.subarray(0, SNIFF_BYTES));
  return sniffed.kind === 'image' && (sniffed.type === 'image/webp' || sniffed.type === 'image/jpeg') ? sniffed.type : null;
}

/** Stores one. False if the photo already has that width (or is gone): the new object is taken back out. */
export async function storePhoneFile(db: Queryable, media: MediaConfig, mediaId: string, width: number, bytes: Uint8Array): Promise<boolean> {
  const type = phoneFileType(bytes);
  if (!type) throw new Error('A phone file must be WebP or JPEG.');
  const key = newObjectKey('phone', type);
  await media.store.put(key, bytes, type);
  let added = false;
  try {
    const { rowCount } = await db.query(
      `insert into public.media_phone_files (media_id, width, key, url, content_type, bytes)
       select id, $2, $3, $4, $5, $6 from public.media where id = $1
       on conflict (media_id, width) do nothing`,
      [mediaId, width, key, objectUrl(media, key), type, bytes.length]
    );
    added = rowCount === 1;
  } finally {
    if (!added) {
      await media.store.delete(key).catch((e: Error) => console.error(`[media] orphaned ${key}:`, e.message));
    }
  }
  return added;
}

export interface PhotoWithoutPhoneFiles {
  id: string;
  /** What the site calls the photo by. */
  url: string;
  /** The best file to make them from: a set's 1920 px one, unless it was upscaled. */
  source: string;
}

/** Every library photo with no phone files: uploads, and each photo set once. */
export async function photosWithoutPhoneFiles(db: Queryable): Promise<PhotoWithoutPhoneFiles[]> {
  const { rows } = await db.query<{ id: string; url: string; photo_key: string | null; full: string | null }>(
    `select m.id, m.url, m.photo_key,
            (select f.url from public.media f where f.photo_key = m.photo_key and f.width = $2) as full
       from public.media m
      where (m.photo_key is null or m.width = $1)
        and not exists (select 1 from public.media_phone_files p where p.media_id = m.id)
      order by m.created_at, m.id`,
    [PRIMARY_WIDTH, FULL_WIDTH]
  );
  return rows.map(({ id, url, photo_key, full }) => ({
    id,
    url,
    source: photo_key && full && usableVariants(photo_key, [{ width: FULL_WIDTH, url: full }]).length ? full : url
  }));
}

/** Decodes a photo and encodes it narrower. The script's is `sharp`, which the server doesn't ship. */
export type PhotoEncoder = (bytes: Uint8Array) => Promise<{ width: number; encode(width: number, quality: number): Promise<Uint8Array> }>;

export type PhoneFilesOutcome =
  | { url: string; status: 'made'; before: number; files: { width: number; bytes: number }[] }
  | { url: string; status: 'failed'; reason: string };

/**
 * Makes the phone files of every photo without them. Only adds. With `dryRun` it downloads and
 * encodes, to report real sizes, and stores nothing. One photo failing leaves the others done;
 * a second run does only what's missing.
 */
export async function addPhoneFiles(
  db: Queryable,
  media: MediaConfig | null,
  download: (url: string) => Promise<{ bytes: Uint8Array } | { reason: string }>,
  encoder: PhotoEncoder,
  options: { dryRun: boolean; log?: (line: string) => void }
): Promise<PhoneFilesOutcome[]> {
  if (!media && !options.dryRun) throw new Error('R2 is not configured.');
  const log = options.log ?? (() => undefined);
  const outcomes: PhoneFilesOutcome[] = [];
  const photos = await photosWithoutPhoneFiles(db);
  // The R2_* variables of another bucket (a developer's own, or the one before a move) would put
  // every phone file where the site doesn't look.
  const elsewhere = media ? photos.filter((photo) => !isUnderBase(media, photo.url)) : [];
  if (elsewhere.length > 0) {
    const problem = `${elsewhere.length} of ${photos.length} photo(s) are not in this bucket (${media!.publicBaseUrl}), e.g. ${elsewhere[0].url}. Use the same five R2_* variables as the site's.`;
    if (!options.dryRun) throw new Error(problem);
    log(`WARNING: ${problem} A real run will refuse.`);
  }
  for (const [i, photo] of photos.entries()) {
    log(`[${i + 1}/${photos.length}] ${photo.url}`);
    try {
      const downloaded = await download(photo.source);
      if ('reason' in downloaded) throw new Error(downloaded.reason);
      const source = await encoder(downloaded.bytes);
      const files: PhoneFile<Uint8Array>[] = await makePhoneFiles(source.width, source.encode, (f) => f.length);
      if (!options.dryRun) {
        for (const { width, file } of files) await storePhoneFile(db, media!, photo.id, width, file);
      }
      const made = files.map(({ width, file }) => ({ width, bytes: file.length }));
      outcomes.push({ url: photo.url, status: 'made', before: downloaded.bytes.length, files: made });
      log(`    ${made.map((f) => `${f.width} px ${Math.round(f.bytes / 1000)} kB`).join(', ')}  (from ${Math.round(downloaded.bytes.length / 1000)} kB)`);
    } catch (error) {
      const reason = (error as Error).message;
      outcomes.push({ url: photo.url, status: 'failed', reason });
      log(`    failed: ${reason}`);
    }
  }
  return outcomes;
}
