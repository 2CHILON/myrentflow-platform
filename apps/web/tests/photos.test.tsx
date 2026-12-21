import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Photo } from '../src/api/types';
import type * as ShrinkPhoto from '../src/lib/shrink-photo';
import { open, requests, routes, tenant, user } from './pretend-api';

// The pretend browser cannot draw, so the smaller copy is pretended too.
vi.mock('../src/lib/shrink-photo', async (original) => ({
  ...(await original<typeof ShrinkPhoto>()),
  shrinkPhoto: (file: File) => Promise.resolve(new Blob([file.name], { type: 'image/jpeg' })),
}));

const photo = (id: string, yours = false): Photo => ({
  id,
  url: `https://photos.test/${id}.jpg`,
  caption: null,
  yours,
});
const repair = {
  id: 'r1',
  propertyId: 'h1',
  unitId: 'u101',
  title: 'Leaking tap',
  description: 'It drips all night',
  status: 'open',
  reportedBy: 'Carol Njeri',
  createdAt: '2027-01-03T10:00:00.000Z',
  resolution: null,
  closedAt: null,
  images: [photo('a', true), photo('b')],
  mayAddPhotos: true,
  comments: [],
};
const keys = () => requests.map(({ key }) => key);

beforeEach(() => {
  routes['GET /me'] = { user, memberships: [tenant] };
  routes['GET /repairs/r1'] = { repair };
  routes['POST /repairs/r1/photos/uploads'] = {
    uploadId: 'up1',
    url: 'https://photos.test/',
    fields: { key: 'incoming/up1', 'Content-Type': 'image/jpeg' },
  };
  routes['POST /'] = new Response(null, { status: 204 }); // the photo bucket
  routes['POST /repairs/r1/photos'] = { photo: photo('c', true) };
});

describe('photos of a repair', () => {
  it('are sent to the bucket, then kept', async () => {
    open('/repairs/r1');
    const input = await screen.findByLabelText('Add photos');
    await userEvent.upload(input, new File(['tap'], 'tap.png', { type: 'image/png' }));

    await waitFor(() => expect(keys()).toContain('POST /repairs/r1/photos'));
    expect(keys().filter((key) => key.startsWith('POST') && !key.includes('auth'))).toEqual([
      'POST /repairs/r1/photos/uploads',
      'POST /',
      'POST /repairs/r1/photos',
    ]);
    const form = requests.find(({ key }) => key === 'POST /')!.body as FormData;
    expect(form.get('key')).toBe('incoming/up1');
    expect([...form.keys()].at(-1)).toBe('file');
    expect(requests.at(-1)?.key).toBe('GET /repairs/r1'); // shows the new photo
  });

  it('can only be deleted by whoever added them', async () => {
    open('/repairs/r1');
    const photos = await screen.findByRole('heading', { name: 'Photos' });
    const card = within(photos.closest('section')!);
    expect(card.getAllByRole('img')).toHaveLength(2);
    expect(card.getAllByRole('button', { name: /Delete photo/ })).toHaveLength(1);
  });

  it('says so when the bucket refuses', async () => {
    routes['POST /'] = new Response(null, { status: 403 });
    open('/repairs/r1');
    await userEvent.upload(
      await screen.findByLabelText('Add photos'),
      new File(['tap'], 'tap.png', { type: 'image/png' }),
    );
    expect(await screen.findByText('The photo could not be sent.')).toBeTruthy();
    expect(keys()).not.toContain('POST /repairs/r1/photos');
  });

  it('cannot be added to a closed repair', async () => {
    routes['GET /repairs/r1'] = { repair: { ...repair, status: 'closed' } };
    open('/repairs/r1');
    await screen.findByRole('heading', { name: 'Photos' });
    expect(screen.queryByLabelText('Add photos')).toBeNull();
  });
});
