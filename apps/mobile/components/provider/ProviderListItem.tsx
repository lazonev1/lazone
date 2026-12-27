import { View, StyleSheet, Image, Pressable, Appearance, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import VerifiedBadge from '@/components/verification/VerifiedBadge';
import { Colors } from '@/constants/Colors';
import { useBookmarks } from '@/hooks/useBookmarks';
import { useAuth } from '@/contexts/auth';
import { requireAuth } from '@/utils/auth';
import i18n from '@/localization';

type Props = {
  id: string; // Add provider ID to props
  name: string;
  description: string;
  rating: number;
  metadata?: string;
  avatar?: any;
  onPress?: () => void;
};

export default function ProviderListItem({ id, name, description, avatar, rating, metadata, onPress }: Props) {
  const { isBookmarked, isBookmarkPending, toggleBookmark, isLoading, hasLoadError, refreshBookmarkIds } = useBookmarks();
  const { user } = useAuth();
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const styles = createStyles(theme, colorScheme);

  const handleBookmarkPress = () => {
    if (!requireAuth(user?.uid, i18n.t('provider:profile.signInToSave'))) return;
    if (hasLoadError) { void refreshBookmarkIds(); return; }
    toggleBookmark(id);
  };


  return (
    <Pressable onPress={onPress} style={styles.card}>
      <Image
        source={avatar ?? require('@/assets/images/avatar-placeholder.png')}
        style={styles.avatar}
      />

      <View style={styles.info}>
        <View style={styles.header}>
          <View style={styles.nameRow}>
            <ThemedText type="defaultSemiBold" style={styles.name}>{name}</ThemedText>
            <VerifiedBadge providerId={id} compact />
          </View>
          <TouchableOpacity 
            onPress={(e) =>{
              e.stopPropagation(); // Prevent triggering onPress of Pressable
              handleBookmarkPress();
            }}
            style={styles.bookmarkButton}
            disabled={isLoading || isBookmarkPending(id)}
            accessibilityRole="button"
            accessibilityLabel={i18n.t(hasLoadError ? 'account:saved.retry' : isBookmarked(id) ? 'account:saved.remove' : 'account:saved.save')}
            accessibilityState={{ selected: isBookmarked(id), busy: isLoading || isBookmarkPending(id) }}
          >
            <Ionicons 
              name={isBookmarked(id) ? "bookmark" : "bookmark-outline"} 
              size={24} 
              color={isBookmarked(id) ? "#0A58A5" : theme.text}
              style={isLoading ? { opacity: 0.5 } : {}}
            />
          </TouchableOpacity>
        </View>
        <ThemedText style={styles.description}>{description}</ThemedText>
        {metadata && <ThemedText style={styles.metadata}>{metadata}</ThemedText>}
        <ThemedText style={styles.rating}>{rating.toFixed(1)} ★</ThemedText>
      </View>
    </Pressable>
  );
}

const createStyles = (
  theme: typeof Colors.light,
  colorScheme: ReturnType<typeof Appearance.getColorScheme>
) => StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: colorScheme === 'dark' ? '#333' : theme.background,
    padding: 12,
    borderRadius: 12,
    marginBottom: 12,
    alignItems: 'center',
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    marginRight: 12,
  },
  info: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  nameRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: {
    flexShrink: 1,
    fontSize: 16,
    color: theme.text,
  },
  bookmarkButton: {
    padding: 8,
    marginTop: -8, // Adjust vertical alignment
    marginRight: -8, // Extend touch target without affecting layout
  },
  description: {
    fontSize: 14,
    color: theme.icon,
  },
  rating: {
    marginTop: 6,
    fontSize: 13,
    color: '#FFD700',
  },
  metadata: { marginTop: 6, fontSize: 13, lineHeight: 19 },
});
