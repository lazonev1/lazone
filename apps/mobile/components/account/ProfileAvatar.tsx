import { ActivityIndicator, Pressable, StyleSheet, View, useColorScheme } from 'react-native';
import { useTranslation } from 'react-i18next';
import ProfilePicture from '@/components/ProfilePicture';
import { ThemedText } from '@/components/ThemedText';
import { useAuth } from '@/contexts/auth';
import { usePhotoUpload } from '@/hooks/usePhotoUpload';

/** The signed-in person's photo, with the button that changes it. */
export default function ProfileAvatar() {
  const { t } = useTranslation(['account', 'common']);
  const { user, userProfile, updateProfilePhoto } = useAuth();
  const { uploading, choosePhoto } = usePhotoUpload('avatar', updateProfilePhoto);
  const dark = useColorScheme() === 'dark';

  return (
    <View style={styles.wrapper}>
      <View>
        <ProfilePicture
          userId={user?.uid}
          name={`${userProfile?.firstName ?? ''} ${userProfile?.lastName ?? ''}`}
          uri={userProfile?.avatar}
          size={96}
        />
        {uploading && (
          <View style={styles.progress}>
            <ActivityIndicator color="#FFFFFF" />
          </View>
        )}
      </View>
      <Pressable
        onPress={choosePhoto}
        disabled={uploading}
        style={styles.button}
        accessibilityRole="button"
        accessibilityState={{ busy: uploading, disabled: uploading }}
      >
        <ThemedText style={[styles.changeText, { color: dark ? '#9BCBFF' : '#0A58A5' }]}>
          {t(uploading ? 'common:media.uploading' : 'account:info.changePhoto')}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', marginBottom: 16 },
  progress: {
    ...StyleSheet.absoluteFill,
    borderRadius: 48,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center' },
  changeText: { fontWeight: '600' },
});
