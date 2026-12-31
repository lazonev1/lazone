import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** Longest side, in pixels, for each use. Keeps lists light on mobile data. */
export const PHOTO_SIZE = { avatar: 512, cover: 1600, portfolio: 1280 } as const;

export type PhotoKind = keyof typeof PHOTO_SIZE;

const ASPECT: Partial<Record<PhotoKind, [number, number]>> = { avatar: [1, 1], cover: [16, 9] };

/** Shrinks a photo and converts it to JPEG, whatever format the phone uses. */
export async function preparePhoto(
  asset: { uri: string; width: number; height: number },
  kind: PhotoKind,
): Promise<string> {
  const limit = PHOTO_SIZE[kind];
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > limit) {
    context.resize(asset.width >= asset.height ? { width: limit } : { height: limit });
  }
  const image = await context.renderAsync();
  return (await image.saveAsync({ compress: 0.75, format: SaveFormat.JPEG })).uri;
}

/**
 * Lets the person choose a photo, ready to upload. Null when they cancel. The
 * system picker needs no gallery permission: the app only gets that one photo.
 */
export async function pickPhoto(kind: PhotoKind): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: ASPECT[kind],
    quality: 1,
  });
  const asset = result.canceled ? undefined : result.assets?.[0];
  return asset ? preparePhoto(asset, kind) : null;
}
