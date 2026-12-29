import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Button } from '@lazone/ui';
import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { useThemeColor } from '@/hooks/useThemeColor';
import { openVerificationPage, verificationPageUrl } from '@/services/verification/webPage';

const CHECKS = ['identity', 'business', 'qualifications', 'call'] as const;

// Explains the paid verification service before opening the web page. Also the
// target of lazone://verification, the return URL of the in-app browser session.
export default function VerificationScreen() {
  const { t } = useTranslation(['provider', 'common']);
  const navigation = useNavigation();
  const color = useThemeColor({}, 'verified');
  const [opening, setOpening] = useState(false);
  const available = verificationPageUrl() !== null;

  useEffect(() => {
    navigation.setOptions({ title: t('verification.title') });
  }, [navigation, t]);

  const open = async () => {
    setOpening(true);
    try {
      await openVerificationPage();
    } finally {
      setOpening(false);
    }
  };

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ThemedText type="subtitle">{t('verification.heading')}</ThemedText>
        <ThemedText style={styles.paragraph}>{t('verification.intro')}</ThemedText>
        {CHECKS.map(check => (
          <View key={check} style={styles.check}>
            <Ionicons name="checkmark-circle-outline" size={22} color={color} />
            <ThemedText style={styles.checkText}>{t(`verification.checks.${check}`)}</ThemedText>
          </View>
        ))}
        <ThemedText style={styles.paragraph}>{t('verification.review')}</ThemedText>
        <ThemedText style={styles.paragraph}>{t('verification.paid')}</ThemedText>
        {available ? (
          <Button label={t('verification.continue')} onPress={() => void open()} loading={opening} disabled={opening} />
        ) : (
          <ThemedText accessibilityRole="alert">{t('verification.unavailable')}</ThemedText>
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 20, gap: 12 },
  paragraph: { lineHeight: 22 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  checkText: { flex: 1, lineHeight: 22 },
});
