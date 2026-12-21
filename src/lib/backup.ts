// Backup files: a .zip with campaign.json and the original map images, byte-for-byte.
// Older backups were a plain .json file; those still import.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';

/** An image as it travels in a backup. */
export interface BackupImage {
  id: string;
  name: string;
  type: string;
  width: number;
  height: number;
  bytes: Uint8Array;
}

type ImageMeta = Omit<BackupImage, 'bytes'> & { file: string };

function fileName(img: BackupImage): string {
  const ext = /\.[\w]+$/.exec(img.name)?.[0] ?? '';
  return `images/${img.id}${ext.toLowerCase()}`;
}

/** Zips the campaign data (any JSON object) and its images. Images are stored, not recompressed. */
export function packBackup(data: object, images: BackupImage[]): Uint8Array {
  const files: Zippable = {};
  const meta: ImageMeta[] = [];
  for (const img of images) {
    const file = fileName(img);
    const { bytes, ...rest } = img;
    meta.push({ ...rest, file });
    files[file] = [bytes, { level: 0 }];
  }
  files['campaign.json'] = strToU8(JSON.stringify({ ...data, images: meta }, null, 2));
  return zipSync(files);
}

/** Reads a backup: a .zip from this version, or a plain .json file from older versions. */
export function unpackBackup(bytes: Uint8Array): { data: unknown; images: BackupImage[] } {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
  if (!isZip) return { data: JSON.parse(strFromU8(bytes)), images: [] };
  const files = unzipSync(bytes);
  const json = files['campaign.json'];
  if (!json) throw new Error('This zip has no campaign.json, so it is not a Campaign Tracker backup.');
  const data = JSON.parse(strFromU8(json)) as { images?: ImageMeta[] };
  const images = (data.images ?? []).map(({ file, ...rest }) => {
    const b = files[file];
    if (!b) throw new Error(`The backup is missing the image ${file}.`);
    return { ...rest, bytes: b };
  });
  return { data, images };
}
