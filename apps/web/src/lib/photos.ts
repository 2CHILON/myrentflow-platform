import { api, ApiError } from '../api/client';
import type { Photo } from '../api/types';
import { shrinkPhoto } from './shrink-photo';

export { PHOTO_TYPES } from './shrink-photo';

interface UploadForm {
  uploadId: string;
  url: string;
  fields: Record<string, string>;
}

/**
 * Asks the API for permission, sends the photo straight to the photo bucket,
 * then asks the API to keep it. `place` is a property or repair, such as
 * `/repairs/123`.
 */
export async function uploadPhoto(place: string, file: File): Promise<Photo> {
  const photo = await shrinkPhoto(file);
  const form = await api<UploadForm>(`${place}/photos/uploads`, { method: 'POST' });

  const body = new FormData();
  for (const [name, value] of Object.entries(form.fields)) body.append(name, value);
  body.append('file', photo, 'photo.jpg'); // the bucket wants the file last
  const sent = await fetch(form.url, { method: 'POST', body }).catch(() => null);
  if (!sent?.ok) throw new ApiError(sent?.status ?? 0, 'UPLOAD', 'The photo could not be sent.');

  const kept = await api<{ photo: Photo }>(`${place}/photos`, {
    method: 'POST',
    body: { uploadId: form.uploadId },
  });
  return kept.photo;
}
