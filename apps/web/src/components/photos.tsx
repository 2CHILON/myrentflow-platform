import { Camera, X } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../api/client';
import type { Photo } from '../api/types';
import { PHOTO_TYPES, uploadPhoto } from '../lib/photos';
import { Alert } from './feedback';

interface Props {
  photos: Photo[];
  /** The property or repair, such as `/repairs/123`. Leave out to only show the photos. */
  place?: string;
  limit?: number;
  mayDelete?: (photo: Photo) => boolean;
  /** After a photo was added or deleted. */
  onChange?: () => unknown;
}

/** Photos as small squares. A tap opens the photo itself. */
export function Photos({ photos, place, limit = 0, mayDelete = () => false, onChange }: Props) {
  const inputId = useId();
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const room = limit - photos.length;

  async function add(files: File[]) {
    setProblem(null);
    const chosen = files.slice(0, room);
    try {
      for (const [index, file] of chosen.entries()) {
        setProgress(`Sending photo ${index + 1} of ${chosen.length}…`);
        await uploadPhoto(place!, file);
      }
      if (files.length > room) setProblem(`Only ${limit} photos fit, so not all were added.`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The photo could not be sent.');
    } finally {
      setProgress(null);
      await onChange?.();
    }
  }

  async function remove(photo: Photo) {
    if (!window.confirm('Delete this photo?')) return;
    setProblem(null);
    try {
      await api(`${place!}/photos/${photo.id}`, { method: 'DELETE' });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The photo could not be deleted.');
    }
    await onChange?.();
  }

  return (
    <div className="space-y-3">
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative">
              <a href={photo.url ?? undefined} target="_blank" rel="noreferrer">
                <img
                  src={photo.url ?? undefined}
                  alt={photo.caption ?? `Photo ${index + 1}`}
                  loading="lazy"
                  className="aspect-square w-full rounded-lg bg-page object-cover"
                />
              </a>
              {place && mayDelete(photo) && (
                <button
                  type="button"
                  onClick={() => void remove(photo)}
                  aria-label={`Delete photo ${index + 1}`}
                  className="absolute top-1 right-1 rounded-full bg-ink/70 p-1.5 text-white"
                >
                  <X aria-hidden className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {progress && <p role="status">{progress}</p>}
      {problem && <Alert tone="bad">{problem}</Alert>}
      {place && room > 0 && !progress && (
        <label
          htmlFor={inputId}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-4 font-medium hover:bg-brand-soft"
        >
          <Camera aria-hidden className="size-5" />
          Add photos
          <input
            id={inputId}
            type="file"
            accept={PHOTO_TYPES}
            multiple
            className="sr-only"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = ''; // the same photo can be chosen again
              if (files.length > 0) void add(files);
            }}
          />
        </label>
      )}
      {place && room <= 0 && (
        <p className="text-sm text-muted">There is room for {limit} photos.</p>
      )}
    </div>
  );
}
