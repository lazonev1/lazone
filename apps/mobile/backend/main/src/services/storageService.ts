import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../config/firebase';

/** Same limit as storage.rules. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export type PhotoErrorCode = 'photo/unreadable' | 'photo/too-large';

export class PhotoError extends Error {
  constructor(public code: PhotoErrorCode) {
    super(code);
    this.name = 'PhotoError';
  }
}

/** Public folders in storage.rules. Private documents never go here. */
type PublicFolder = 'users' | 'providers';

/**
 * Uploads a local JPEG to the person's own public folder and returns its URL.
 * Every upload gets a new name, so a cached old photo is never shown for it.
 */
export async function uploadPublicPhoto(
  localUri: string,
  folder: PublicFolder,
  userId: string,
  kind: 'avatar' | 'cover' | 'portfolio',
): Promise<string> {
  let blob: Blob;
  try {
    blob = await (await fetch(localUri)).blob();
  } catch {
    throw new PhotoError('photo/unreadable');
  }
  if (blob.size === 0) throw new PhotoError('photo/unreadable');
  if (blob.size > MAX_PHOTO_BYTES) throw new PhotoError('photo/too-large');

  const name = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}.jpg`;
  const photo = ref(storage, `${folder}/${userId}/${name}`);
  await uploadBytes(photo, blob, { contentType: 'image/jpeg' });
  return getDownloadURL(photo);
}

/**
 * Removes a photo that is no longer used. Best effort: a leftover file must not
 * turn a saved change into an error. Only touches the person's own folders.
 */
export async function deletePublicPhoto(url: string | null | undefined, userId: string): Promise<void> {
  if (!url) return;
  try {
    const photo = ref(storage, url);
    if (!['users', 'providers'].some((folder) => photo.fullPath.startsWith(`${folder}/${userId}/`))) return;
    await deleteObject(photo);
  } catch (error) {
    console.warn('[StorageService] Unable to remove an old photo:', (error as { code?: string }).code ?? 'unknown');
  }
}
