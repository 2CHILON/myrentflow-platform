import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Encrypts small secrets before they are stored (AES-256-GCM). The key lives in
 * the server's settings, never in the database, so a stolen database holds only
 * locked boxes. GCM also notices any change to the box and refuses to open it.
 *
 * `context` names what the secret belongs to. A box copied to another record
 * does not open there, because its context is different.
 */
const VERSION = 'v1'; // lets a later format or key live next to this one

export function seal(secret: string, key: Buffer, context: string): string {
  const iv = randomBytes(12); // a new one every time: GCM is unsafe if it repeats
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64url'));
  return [VERSION, ...parts].join('.');
}

export function open(box: string, key: Buffer, context: string): string {
  const [version, iv, tag, data] = box.split('.');
  if (version !== VERSION || !iv || !tag || !data) throw new Error('Unknown secret format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(context)).setAuthTag(Buffer.from(tag, 'base64url'));
  return decipher.update(data, 'base64url', 'utf8') + decipher.final('utf8');
}
