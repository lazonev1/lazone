import { doc, getDoc, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { COLLECTIONS, db } from '../config/firebase';
import type { Portfolio, PortfolioImage } from '../models/Portfolio';
import { deletePublicPhoto, uploadPublicPhoto } from './storageService';

/** Same limits as firestore.rules. */
export const PORTFOLIO_LIMITS = { photos: 6, captionLength: 200 } as const;

/**
 * Changes a person's photo everywhere it is kept: the account, the public
 * profile and, for providers, the provider page. One photo, one commit.
 */
export async function saveProfilePhoto(userId: string, localUri: string): Promise<string> {
  const avatar = await uploadPublicPhoto(localUri, 'users', userId, 'avatar');
  let previous: string | undefined;
  try {
    previous = await runTransaction(db, async (transaction) => {
      const userRef = doc(db, COLLECTIONS.USERS, userId);
      const publicProfileRef = doc(db, COLLECTIONS.PUBLIC_PROFILES, userId);
      const providerRef = doc(db, COLLECTIONS.PROVIDERS, userId);
      const user = await transaction.get(userRef);
      const publicProfile = await transaction.get(publicProfileRef);
      const provider = await transaction.get(providerRef);
      if (!user.exists()) throw new Error('User profile not found');

      const updatedAt = serverTimestamp();
      transaction.update(userRef, { avatar, updatedAt });
      transaction.set(publicProfileRef, {
        firstName: publicProfile.data()?.firstName ?? user.data().firstName ?? '',
        lastName: publicProfile.data()?.lastName ?? user.data().lastName ?? '',
        avatar,
        updatedAt,
      });
      if (provider.exists()) transaction.update(providerRef, { avatar, updatedAt });
      return user.data().avatar as string | undefined;
    });
  } catch (error) {
    await deletePublicPhoto(avatar, userId);
    throw error;
  }
  await deletePublicPhoto(previous, userId);
  return avatar;
}

/** Changes the cover photo of the provider page. */
export async function saveCoverPhoto(userId: string, localUri: string): Promise<string> {
  const coverImage = await uploadPublicPhoto(localUri, 'providers', userId, 'cover');
  let previous: string | undefined;
  try {
    previous = await runTransaction(db, async (transaction) => {
      const providerRef = doc(db, COLLECTIONS.PROVIDERS, userId);
      const provider = await transaction.get(providerRef);
      if (!provider.exists()) throw new Error('Provider profile not found');
      transaction.update(providerRef, { coverImage, updatedAt: serverTimestamp() });
      return provider.data().coverImage as string | undefined;
    });
  } catch (error) {
    await deletePublicPhoto(coverImage, userId);
    throw error;
  }
  await deletePublicPhoto(previous, userId);
  return coverImage;
}

export async function getPortfolioImages(userId: string): Promise<PortfolioImage[]> {
  const snapshot = await getDoc(doc(db, COLLECTIONS.PORTFOLIOS, userId));
  return snapshot.exists() ? (snapshot.data() as Portfolio).portfolioImages ?? [] : [];
}

const isUploaded = (image: string) => image.startsWith('https://');

export interface PortfolioSaveResult {
  /** The same photos in the same order; uploaded ones now carry their URL. */
  photos: { id: string; image: string; caption?: string }[];
  /** Photos that could not be sent. Pass `photos` back in to retry only these. */
  failed: number;
}

/**
 * Saves the provider's portfolio. New photos are sent one at a time, and what
 * was sent is saved even when another photo fails, so a retry never starts over.
 */
export async function savePortfolio(
  userId: string,
  photos: PortfolioSaveResult['photos'],
  onProgress?: (current: number, total: number) => void,
): Promise<PortfolioSaveResult> {
  const kept = photos.slice(0, PORTFOLIO_LIMITS.photos);
  const total = kept.filter((photo) => !isUploaded(photo.image)).length;
  const result: PortfolioSaveResult['photos'] = [];
  let current = 0;
  let failed = 0;
  // Read first: removed photos are deleted only once the new record is saved.
  const before = await getPortfolioImages(userId);

  for (const photo of kept) {
    if (isUploaded(photo.image)) {
      result.push(photo);
      continue;
    }
    onProgress?.(++current, total);
    try {
      result.push({ ...photo, image: await uploadPublicPhoto(photo.image, 'providers', userId, 'portfolio') });
    } catch (error) {
      console.warn('[ProfilePhotoService] Portfolio photo not sent:', (error as { code?: string }).code ?? 'unknown');
      failed += 1;
      result.push(photo);
    }
  }

  const saved = result.filter((photo) => isUploaded(photo.image));
  try {
    await setDoc(doc(db, COLLECTIONS.PORTFOLIOS, userId), {
      userId,
      portfolioImages: saved.map(({ id, image, caption }) => ({
        id,
        image,
        caption: (caption ?? '').trim().slice(0, PORTFOLIO_LIMITS.captionLength),
      })),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    // Nothing points at the files just sent. The caller still has the originals.
    const originals = new Set(kept.map((photo) => photo.image));
    await Promise.all(saved
      .filter((photo) => !originals.has(photo.image))
      .map((photo) => deletePublicPhoto(photo.image, userId)));
    throw error;
  }

  const inUse = new Set(saved.map((photo) => photo.image));
  await Promise.all(before
    .filter((photo) => !inUse.has(photo.image))
    .map((photo) => deletePublicPhoto(photo.image, userId)));
  return { photos: result, failed };
}
