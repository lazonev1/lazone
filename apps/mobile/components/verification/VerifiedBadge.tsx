import { useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { BottomPopup } from '@/components/account/BottomPopup';
import { ThemedText } from '@/components/ThemedText';
import { getCategoryById } from '@/constants/categories';
import { useVerifiedProvider } from '@/hooks/useVerifiedProvider';
import { appDateLocale } from '@/utils/dateFormatting';

type Props = {
  providerId?: string;
  /** Only the icon, for a row or a header with little room. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

const CHECKS = ['identity', 'business', 'qualifications', 'call'] as const;

/**
 * "Verified by LaZone". Renders nothing for a provider without a badge.
 * Tapping it shows what was checked and when.
 */
export default function VerifiedBadge({ providerId, compact = false, style }: Props) {
  const { t, i18n } = useTranslation('provider');
  const badge = useVerifiedProvider(providerId);
  const [open, setOpen] = useState(false);
  if (!badge) return null;

  const categories = badge.categories.map((id) => getCategoryById(id)?.name ?? id).join(', ');
  const date = badge.verifiedAt.toLocaleDateString(appDateLocale(i18n.language), {
    day: 'numeric', month: 'long', year: 'numeric',
  });

  return (
    <>
      <Pressable
        style={[styles.badge, style]}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={t('badge.name')}
        accessibilityHint={t('badge.hint')}
        onPress={() => setOpen(true)}
      >
        <Ionicons name="shield-checkmark" size={compact ? 18 : 16} color={GREEN} />
        {!compact && <ThemedText style={styles.label} lightColor={GREEN} darkColor={GREEN}>{t('badge.name')}</ThemedText>}
      </Pressable>
      <BottomPopup visible={open} onClose={() => setOpen(false)} title={t('badge.name')}>
        <ThemedText style={styles.date}>{t('badge.approvedOn', { date })}</ThemedText>
        {CHECKS.filter((check) => badge.checks.includes(check)).map((check) => (
          <View key={check} style={styles.check}>
            <Ionicons name="checkmark-circle" size={20} color={GREEN} />
            <ThemedText style={styles.checkText}>{t(`badge.checks.${check}`, { categories })}</ThemedText>
          </View>
        ))}
        <ThemedText style={styles.note}>{t('badge.note')}</ThemedText>
      </BottomPopup>
    </>
  );
}

const GREEN = '#12A277';

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  date: { marginBottom: 12 },
  check: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  checkText: { flex: 1 },
  note: { marginTop: 8, fontSize: 14, lineHeight: 20, opacity: 0.7 },
});
