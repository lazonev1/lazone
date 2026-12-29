import { View, StyleSheet, Image, Pressable, useColorScheme, TouchableOpacity, type ImageSourcePropType } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import VerifiedBadge from '@/components/verification/VerifiedBadge';
import { Colors } from '@/constants/Colors';
import { useBookmarks } from '@/hooks/useBookmarks';
import { useAuth } from '@/contexts/auth';
import { requireAuth } from '@/utils/auth';
import { useTranslation } from 'react-i18next';

type Props = {
  id: string; // Add provider ID to props
  name: string;
  description: string;
  rating: number;
  metadata?: string;
  avatar?: ImageSourcePropType;
  onPress?: () => void;
};

export default function ProviderListItem({ id, name, description, avatar, rating, metadata, onPress }: Props) {
  const { isBookmarked, isBookmarkPending, toggleBookmark, isLoading, hasLoadError, refreshBookmarkIds } = useBookmarks();
  const { user } = useAuth();
  const { t, i18n } = useTranslation(['provider', 'account']);
  const colorScheme = useColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const styles = createStyles(theme, colorScheme);
  const saved = isBookmarked(id);
  const pending = isLoading || isBookmarkPending(id);
  const hasRating = Number.isFinite(rating) && rating > 0 && rating <= 5;
  const formattedRating = hasRating
    ? new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating)
    : null;
  const ratingLabel = formattedRating
    ? t('card.rating', { rating: formattedRating })
    : t(rating === 0 ? 'card.noReviews' : 'card.ratingUnavailable');

  const handleBookmarkPress = () => {
    if (pending) return;
    if (!requireAuth(user?.uid, t('profile.signInToSave'))) return;
    if (hasLoadError) { void refreshBookmarkIds(); return; }
    toggleBookmark(id);
  };


  return (
    <View style={styles.card}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.profile, pressed && onPress && styles.pressed]}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={[name, description, metadata, ratingLabel].filter(Boolean).join('. ')}
      >
        <Image
          source={avatar ?? require('@/assets/images/avatar-placeholder.png')}
          style={styles.avatar}
          accessible={false}
        />
        <View style={styles.info}>
          <ThemedText type="defaultSemiBold" style={styles.name}>{name}</ThemedText>
          <ThemedText style={styles.description}>{description}</ThemedText>
          {metadata && <ThemedText style={styles.metadata}>{metadata}</ThemedText>}
          <View style={styles.ratingRow}>
            {hasRating && <Ionicons name="star" size={14} color="#FFD700" accessible={false} />}
            <ThemedText style={styles.rating}>{formattedRating ?? ratingLabel}</ThemedText>
          </View>
        </View>
      </Pressable>
      <VerifiedBadge providerId={id} compact style={styles.badge} />
      <TouchableOpacity
        onPress={handleBookmarkPress}
        style={styles.bookmarkButton}
        disabled={pending}
        accessibilityRole="button"
        accessibilityLabel={t(hasLoadError ? 'account:saved.retry' : saved ? 'account:saved.remove' : 'account:saved.save')}
        accessibilityState={{ selected: saved, busy: pending, disabled: pending }}
      >
        <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={24} color={saved ? (colorScheme === 'dark' ? '#9BCBFF' : '#0A58A5') : theme.text} style={pending ? { opacity: 0.5 } : undefined} accessible={false} />
      </TouchableOpacity>
    </View>
  );
}

const createStyles = (
  theme: typeof Colors.light,
  colorScheme: ReturnType<typeof useColorScheme>
) => StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: colorScheme === 'dark' ? '#333' : theme.background,
    borderRadius: 12,
    marginBottom: 12,
    alignItems: 'flex-start',
  },
  profile: {
    flexDirection: 'row', flex: 1, minWidth: 0, minHeight: 48,
    alignItems: 'center', padding: 12, borderRadius: 12,
  },
  pressed: { backgroundColor: colorScheme === 'dark' ? '#404950' : '#EDF3FA' },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginRight: 12,
  },
  info: {
    flex: 1,
  },
  name: {
    fontSize: 16,
    color: theme.text,
    flexShrink: 1,
    marginBottom: 4,
  },
  badge: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  bookmarkButton: {
    minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center',
    marginTop: 4, marginRight: 4,
  },
  description: {
    fontSize: 14,
    color: colorScheme === 'dark' ? '#C1C7CD' : '#52606D',
  },
  ratingRow: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  rating: {
    fontSize: 13,
    color: theme.text,
    fontWeight: '600',
  },
  metadata: { marginTop: 6, fontSize: 13, lineHeight: 19 },
});
