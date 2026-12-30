/**
 * Phone files: narrower copies of a photo, about 200 kB at most, that screens under 768 px
 * choose from (`media_phone_files`, 0036). Everything else loads the photo's usual files.
 *
 * Without them a phone downloaded an Admin upload whole (up to 2000 px, near 1 MB), and at a
 * pixel ratio of 3 a photo set's 1280 px file (about 400 kB).
 *
 * One rule, two encoders: the admin's browser on upload (`src/lib/media.ts`), and `sharp` in
 * `npm run images:phone-files` for the photos already there.
 */

/** Where phone files are offered. The preload in the page's head uses it too, so a photo is fetched once. */
export const PHONE_MEDIA = '(max-width: 767px)';
/** Its opposite, for the preload of the usual files. */
export const NOT_PHONE_MEDIA = '(min-width: 768px)';

/** The most a phone file should weigh. */
export const PHONE_BYTES = 200_000;
/** The most one may weigh to be stored: a photo so detailed that no quality fits is still far under this. */
export const MAX_PHONE_FILE_BYTES = 1024 * 1024;
export const MAX_PHONE_WIDTH = 1200;

const SMALLER = [480, 800] as const;
const WIDEST = [MAX_PHONE_WIDTH, 1080, 960] as const;
/** Best first. Below 50 the damage shows, so a narrower file is better. */
const QUALITIES = [80, 70, 60, 50] as const;
const LAST_RESORT = [40, 30] as const;

export interface PhoneFile<T> {
  width: number;
  file: T;
}

/**
 * A photo's phone files, widest first (so if storing stops halfway, no phone is left with only a
 * tiny one). The widest is as wide as fits the budget at a decent quality: 1200 px for most photos,
 * less for one full of leaves or bricks. Never wider than the photo.
 */
export async function makePhoneFiles<T>(
  sourceWidth: number,
  encode: (width: number, quality: number) => Promise<T>,
  sizeOf: (file: T) => number
): Promise<PhoneFile<T>[]> {
  const fit = async (width: number, qualities: readonly number[]): Promise<{ file: T; fits: boolean }> => {
    let file!: T;
    for (const quality of qualities) {
      file = await encode(width, quality);
      if (sizeOf(file) <= PHONE_BYTES) return { file, fits: true };
    }
    return { file, fits: false };
  };

  const files: PhoneFile<T>[] = [];
  const smaller = SMALLER.filter((width) => width < sourceWidth);
  const above = smaller.at(-1) ?? 0;
  for (const width of new Set(WIDEST.map((w) => Math.min(w, sourceWidth)))) {
    if (width <= above) continue;
    const { file, fits } = await fit(width, QUALITIES);
    if (!fits) continue;
    files.push({ width, file });
    break;
  }
  for (const width of [...smaller].reverse()) files.push({ width, file: (await fit(width, [...QUALITIES, ...LAST_RESORT])).file });
  // Narrower than 480 px and still too heavy: its own width, at whatever quality it takes.
  if (files.length === 0) files.push({ width: sourceWidth, file: (await fit(sourceWidth, [...QUALITIES, ...LAST_RESORT])).file });
  return files;
}

/** A photo's URL to the `srcset` of its phone files. */
export type PhoneSrcSets = Readonly<Record<string, string>>;

let known = new Map<string, string>();
/** Teaches this page the phone files from `GET /api/content`, as `registerPhotoSets` does the sets. */
export function registerPhoneFiles(srcSets: PhoneSrcSets = {}): void {
  known = new Map(Object.entries(srcSets));
}
export const phoneSrcSet = (src: string): string | undefined => known.get(src);
