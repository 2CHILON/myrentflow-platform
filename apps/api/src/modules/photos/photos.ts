import { Types, type UpdateWriteOpResult } from 'mongoose';
import { z } from 'zod';
import { AppError } from '../../errors/app-error.js';
import { photoStore } from '../../lib/photo-store.js';

/** What the browser sends after its upload. */
export const keepPhotoSchema = z.object({
  uploadId: z.uuid(),
  caption: z.string().trim().max(200).optional(),
});
export type KeepPhotoInput = z.infer<typeof keepPhotoSchema>;

interface StoredPhoto {
  _id: Types.ObjectId;
  key: string;
  caption?: string | null;
  uploadedBy?: Types.ObjectId | string | null;
}

/**
 * Photos as the app gets them: a link instead of the place in the bucket, and
 * whether the person asking added it.
 */
export function photoViews(photos: StoredPhoto[], userId?: string) {
  return Promise.all(
    photos.map(async ({ _id, key, caption, uploadedBy }) => ({
      id: _id.toString(),
      url: await photoStore.link(key),
      caption: caption ?? null,
      yours: userId !== undefined && uploadedBy?.toString() === userId,
    })),
  );
}

export function refuseWhenFull(photos: unknown[], limit: number) {
  if (photos.length >= limit) throw AppError.conflict(`There is room for ${limit} photos at most`);
}

/**
 * Keeps an upload and adds it. `add` must only succeed while there is still
 * room, so two uploads at the same moment cannot go over the limit.
 */
export async function keepPhoto(
  { uploadId, caption }: KeepPhotoInput,
  owner: { organizationId: string; userId: string; limit: number },
  add: (photo: StoredPhoto & { uploadedBy: string }) => Promise<UpdateWriteOpResult>,
) {
  const key = await photoStore.keep(uploadId, owner.organizationId);
  const photo = { _id: new Types.ObjectId(), key, caption, uploadedBy: owner.userId };
  if ((await add(photo)).modifiedCount === 0) {
    await photoStore.remove(key);
    throw AppError.conflict(`There is room for ${owner.limit} photos at most`);
  }
  const [view] = await photoViews([photo], owner.userId);
  return view!;
}

/** Room for one more: the place of the last allowed photo is still empty. */
export const hasRoom = (limit: number) => ({ [`images.${limit - 1}`]: { $exists: false } });
