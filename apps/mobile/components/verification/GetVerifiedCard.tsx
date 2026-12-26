import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ThemedText } from '@/components/ThemedText';
import { verificationPageUrl } from '@/services/verification/webPage';

// Entry point to provider verification. Renders nothing until the web page's
// address is configured (EXPO_PUBLIC_VERIFICATION_URL).
export default function GetVerifiedCard() {
  const { t } = useTranslation('provider');
  const router = useRouter();
  if (!verificationPageUrl()) return null;

  return (
    <TouchableOpacity
      style={styles.card}
      accessibilityRole="button"
      accessibilityHint={t('verification.entryHint')}
      onPress={() => router.push('/verification')}
    >
      <Ionicons name="shield-checkmark-outline" size={28} color="#0A7C5A" />
      <View style={styles.text}>
        <ThemedText type="defaultSemiBold">{t('verification.entryTitle')}</ThemedText>
        <ThemedText style={styles.subtitle}>{t('verification.entrySubtitle')}</ThemedText>
      </View>
      <Ionicons name="chevron-forward" size={20} color="#5B636B" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    marginBottom: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D5D9DD',
    minHeight: 64,
  },
  text: { flex: 1 },
  subtitle: { fontSize: 14, color: '#5B636B' },
});
