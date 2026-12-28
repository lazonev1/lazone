import { useState } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { BottomPopup } from '@/components/account/BottomPopup';
import { ThemedText } from '@/components/ThemedText';
import { useThemeColor } from '@/hooks/useThemeColor';
import { useVerifiedProvider } from '@/hooks/useVerifiedProvider';
import { appDateLocale } from '@/utils/dateFormatting';

type Props = {
  providerId?: string;
  /** Only the icon, for a row or a header with little room. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * "Verified by LaZone". Renders nothing for someone without a badge. Tapping
 * it says since when. Beside a name, use ProfileName.
 */
export default function VerifiedBadge({ providerId, compact = false, style }: Props) {
  const { t, i18n } = useTranslation('provider');
  const badge = useVerifiedProvider(providerId);
  const color = useThemeColor({}, 'verified');
  const [open, setOpen] = useState(false);
  if (!badge) return null;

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
        <Ionicons name="shield-checkmark" size={compact ? 18 : 16} color={color} />
        {!compact && <ThemedText style={[styles.label, { color }]}>{t('badge.name')}</ThemedText>}
      </Pressable>
      <BottomPopup visible={open} onClose={() => setOpen(false)} title={t('badge.verifiedOn', { date })}>{null}</BottomPopup>
    </>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
