import { PHOTO_MAX_BYTES, PHOTO_MAX_SIDE } from '@myrentflow/shared';

/** What the photo picker offers. Every photo is sent as a JPEG. */
export const PHOTO_TYPES = 'image/jpeg,image/png,image/webp';

/**
 * Draws the photo again, at most PHOTO_MAX_SIDE pixels wide or high. A drawn
 * copy keeps only the picture: hidden data such as the GPS location where it was
 * taken is left behind. Photos from phones are often 4 MB; this makes 200–400 KB.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${file.name} is not a photo we can read. Use JPEG, PNG or WebP.`);
  }
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();

  for (const quality of [0.82, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, 'image/jpeg', quality),
    );
    if (blob && blob.size <= PHOTO_MAX_BYTES) return blob;
  }
  throw new Error(`${file.name} is too large, even after making it smaller.`);
}
