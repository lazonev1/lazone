import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { pickPhoto, type PhotoKind } from '@/utils/photos';

/** Picks a photo, saves it, and offers to retry the same photo when it fails. */
export function usePhotoUpload(kind: PhotoKind, save: (localUri: string) => Promise<unknown>) {
  const { t } = useTranslation('common');
  const [uploading, setUploading] = useState(false);
  const busyRef = useRef(false);
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  const upload = useCallback(async (localUri: string) => {
    busyRef.current = true;
    setUploading(true);
    try {
      await save(localUri);
    } catch (error) {
      const code = (error as { code?: string }).code;
      console.warn('[usePhotoUpload] Photo not saved:', code ?? 'unknown');
      if (activeRef.current) {
        const tooLarge = code === 'photo/too-large';
        Alert.alert(t('media.uploadFailedTitle'), t(tooLarge ? 'media.tooLarge' : 'media.uploadFailed'), [
          { text: t('actions.cancel'), style: 'cancel' },
          ...(tooLarge ? [] : [{ text: t('actions.retry'), onPress: () => { void upload(localUri); } }]),
        ]);
      }
    } finally {
      busyRef.current = false;
      if (activeRef.current) setUploading(false);
    }
  }, [save, t]);

  const choosePhoto = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    let localUri: string | null = null;
    try {
      localUri = await pickPhoto(kind);
    } catch (error) {
      console.warn('[usePhotoUpload] Unable to open the photo:', error);
      Alert.alert(t('media.uploadFailedTitle'), t('media.pickFailed'));
    } finally {
      busyRef.current = false;
    }
    if (localUri && activeRef.current) await upload(localUri);
  }, [kind, t, upload]);

  return { uploading, choosePhoto };
}
