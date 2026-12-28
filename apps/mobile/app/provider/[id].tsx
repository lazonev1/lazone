import { ScrollView, StyleSheet, Image, View, TouchableOpacity, Appearance, SafeAreaView, Pressable, ActivityIndicator } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useState, useEffect } from 'react';
import { ThemedText } from '@/components/ThemedText';
import VerifiedBadge from '@/components/verification/VerifiedBadge';
import { ThemedView } from '@/components/ThemedView';
import { Colors } from '@/constants/Colors';
import { useProvider } from '@/hooks/useProvider';
import { Button } from '@lazone/ui';
import { Ionicons } from '@expo/vector-icons';
import { useBookmarks } from '@/hooks/useBookmarks';
import ReviewsComponent from '@/components/reviews/ReviewsComponent';
import { useReviews } from '@/hooks/useReviews';
import { useAuth } from '@/contexts/auth';
import { requireAuth } from '@/utils/auth';
import Toast from '@/components/ui/Toast';
import { useToast } from '@/hooks/useToast';
import * as messageRepository from '@/repositories/messageRepository';
import { useTranslation } from 'react-i18next';
import { useProviderSections } from '@/hooks/useProviderSections';
import { ProviderSectionTabs } from '@/components/provider/ProviderSectionTabs';

export default function ProviderProfileScreen() {
  const { t } = useTranslation('provider');
  const { t: accountText } = useTranslation('account');
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const { id } = useLocalSearchParams();
  const providerId = Array.isArray(id) ? id[0] ?? '' : id ?? '';

  // Fetch real provider data from Firebase
  const { provider, isLoading: providerLoading, error: providerError } = useProvider(providerId);
  const { scrollRef, onTabsLayout, onSectionLayout, scrollToSection } = useProviderSections(providerId);


  const [portfolioExpanded, setPortfolioExpanded] = useState(false);
  const [servicesExpanded, setServicesExpanded] = useState(false);
  const [testimonialsExpanded] = useState(false);
  const [isMessaging, setIsMessaging] = useState(false);

  const navigation = useNavigation();
  useEffect(() => {
    if (provider?.name) {
      navigation.setOptions({ title: provider.name });
    }
  }, [provider?.name, navigation]);

  const styles = createStyles(theme, colorScheme);

  const { isBookmarked, isBookmarkPending, toggleBookmark, isLoading, hasLoadError, refreshBookmarkIds } = useBookmarks();
  const { toast, showToast, hideToast } = useToast();

  // Get current user for review submission
  const { user } = useAuth();
  const currentUserId = user?.uid;

  const handleBookmarkPress = async () => {
    if (!requireAuth(currentUserId, t('profile.signInToSave'))) return;
    if (hasLoadError) { await refreshBookmarkIds(); return; }
    toggleBookmark(providerId);
  };


  // Use enhanced reviews hook with user context
  const {
    reviews: reviewItems,
    stats: reviewStats,
    isLoading: reviewsLoading,
    hasLoadError: reviewsLoadError,
    refreshReviews,
    respondToReview,
    updateReview,
    deleteReview,
    markHelpful,
  } = useReviews(providerId, currentUserId);

  // Handler for provider responding to reviews
  const handleRespondToReview = async (reviewId: string, responseText: string) => {
    await respondToReview(reviewId, responseText);
    showToast(t('reviews.toasts.responseSubmitted'), 'success');
  };

  // Loading state
  if (providerLoading) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={theme.tint} />
        <ThemedText style={styles.loadingText}>{t('profile.loading')}</ThemedText>
      </SafeAreaView>
    );
  }

  // Error state
  if (providerError || !provider) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <Ionicons name="alert-circle-outline" size={64} color={theme.icon} />
        <ThemedText style={styles.errorText}>
          {providerError ? t('profile.loadFailed') : t('profile.notFound')}
        </ThemedText>
        <Button
          label={t('profile.goBack')}
          onPress={() => router.back()}
          variant="primary"
          size="small"
          style={{ marginTop: 16 }}
        />
      </SafeAreaView>
    );
  }

  const hasBookableServices = provider.services.length > 0;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        ref={scrollRef}
        // The one native sticky bar is the fifth direct scroll child.
        stickyHeaderIndices={[4]}
      >
        <Image
          source={typeof provider.cover === 'string' ? { uri: provider.cover } : provider.cover}
          style={styles.cover}
        />

        <ThemedView style={styles.profileHeader}>
          <Image
            source={typeof provider.avatar === 'string' ? { uri: provider.avatar } : provider.avatar}
            style={styles.avatarInline}
          />
          <View style={{ flex: 1 }}>
            <View style={styles.nameRow}>
              <ThemedText type="defaultSemiBold" style={styles.name}>{provider.name}</ThemedText>
              <TouchableOpacity 
                onPress={handleBookmarkPress}
                style={styles.bookmarkButton}
                disabled={isLoading || isBookmarkPending(providerId)}
                accessibilityRole="button"
                accessibilityLabel={accountText(hasLoadError ? 'saved.retry' : isBookmarked(providerId) ? 'saved.remove' : 'saved.save')}
                accessibilityState={{ selected: isBookmarked(providerId), busy: isLoading || isBookmarkPending(providerId) }}
              >
                <Ionicons 
                  name={isBookmarked(providerId) ? "bookmark" : "bookmark-outline"} 
                  size={24} 
                  color={isBookmarked(providerId) ? "#0A58A5" : theme.text} 
                  style={isLoading ? { opacity: 0.5 } : {}}
                />
              </TouchableOpacity>
            </View>
            <ThemedText>{provider.profession}</ThemedText>
            <VerifiedBadge providerId={providerId} />
            {reviewStats.totalReviews > 0 && (
              <ThemedText style={styles.rating}>{t('profile.ratingSummary', {
                rating: reviewStats.averageRating, count: reviewStats.totalReviews,
              })}</ThemedText>
            )}
          </View>
        </ThemedView>

        <View style={styles.actionsRow}>
          <Button
            label={isMessaging ? t('profile.opening') : t('profile.message')}
            disabled={isMessaging}
            onPress={async () => {
              if (!requireAuth(currentUserId, t('profile.signInToMessage'))) return;

              setIsMessaging(true);
              try {
                // Create the conversation before navigating. The messages screen
                // subscribes to a nested collection, which Firestore correctly
                // rejects when the parent conversation does not exist.
                const conversationId = await messageRepository.findOrCreateConversation(
                  currentUserId!,
                  String(provider.id),
                );
                router.push({
                  pathname: '/messages/[id]',
                  params: {
                    id: conversationId,
                    name: provider.name,
                    avatar: typeof provider.avatar === 'string' ? provider.avatar : '',
                  },
                });
              } catch (error) {
                console.error('[ProviderProfile] Unable to open conversation:', error);
                showToast(t('profile.conversationFailed'), 'error');
              } finally {
                setIsMessaging(false);
              }
            }}
            variant="primary"
            size="small"
            style={styles.actionButton}
          />
        </View>

        <View style={styles.spacer} />

        <ProviderSectionTabs onSelect={scrollToSection} onLayout={onTabsLayout} />

        <View style={styles.section} onLayout={event => onSectionLayout('about', event)}>
          <ThemedText type="subtitle">{t('profile.about')}</ThemedText>
          <ThemedText>{provider.bio}</ThemedText>
        </View>

        <View style={styles.section} onLayout={event => onSectionLayout('portfolio', event)}>
          <ThemedText type="subtitle">{t('profile.portfolio')}</ThemedText>
          {provider.portfolio && provider.portfolio.length > 0 ? (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                {(portfolioExpanded ? provider.portfolio : provider.portfolio.slice(0, 1)).map((item, i) => (
                  <View key={item.id || i} style={styles.card}>
                    <Image
                      source={{ uri: item.image }}
                      style={styles.image}
                    />
                    {item.caption && <ThemedText style={styles.caption}>{item.caption}</ThemedText>}
                  </View>
                ))}
              </ScrollView>
              {provider.portfolio.length > 1 && (
                <Pressable onPress={() => setPortfolioExpanded(!portfolioExpanded)}>
                  <ThemedText style={styles.toggle}>{portfolioExpanded ? t('profile.showLess') : t('profile.seeMore')}</ThemedText>
                </Pressable>
              )}
            </>
          ) : (
            <ThemedText style={{ marginTop: 10, opacity: 0.7 }}>{t('profile.noPortfolio')}</ThemedText>
          )}
        </View>

        <View style={styles.section}>
          <ThemedText type="subtitle">{t('profile.serviceShowcase')}</ThemedText>
          {provider.services && provider.services.length > 0 ? (
            <>
              {(servicesExpanded ? provider.services : provider.services.slice(0, 1)).map((service, i) => (
                <View key={service.id || i} style={styles.serviceCard}>
                  <ThemedText type="defaultSemiBold">{service.name}</ThemedText>
                  <ThemedText style={{ color: '#FF9900' }}>{service.price} CFA</ThemedText>
                  <ThemedText style={{ fontSize: 12 }}>{service.availability}</ThemedText>
                </View>
              ))}
              {provider.services.length > 1 && (
                <Pressable onPress={() => setServicesExpanded(!servicesExpanded)}>
                  <ThemedText style={styles.toggle}>{servicesExpanded ? t('profile.showLess') : t('profile.seeMore')}</ThemedText>
                </Pressable>
              )}
            </>
          ) : (
            <ThemedText style={{ marginTop: 10, opacity: 0.7 }}>{t('profile.noServices')}</ThemedText>
          )}
        </View>

        <View style={styles.section} onLayout={event => onSectionLayout('reviews', event)}>
          <View style={styles.sectionHeader}>
            <ThemedText type="subtitle">{t('profile.reviews')}</ThemedText>
            <View style={styles.reviewActions}>
              <TouchableOpacity
                onPress={() => router.push({ pathname: '/provider/reviews', params: { id: providerId } })}
                style={styles.viewAllButton}
              >
                <ThemedText style={styles.viewAllText}>{t('profile.viewAll')}</ThemedText>
                <Ionicons name="chevron-forward" size={16} color="#0A58A5" />
              </TouchableOpacity>
            </View>
          </View>
          <ReviewsComponent
            key={JSON.stringify([providerId, currentUserId])}
            reviews={reviewItems}
            stats={reviewStats}
            isLoading={reviewsLoading}
            hasLoadError={reviewsLoadError}
            onRetry={refreshReviews}
            showStats={false}
            showFilters={false}
            allowResponding={currentUserId === providerId}
            expandedByDefault={testimonialsExpanded}
            maxReviewsCollapsed={1}
            currentUserId={currentUserId}
            onRespondToReview={handleRespondToReview}
            onUpdateReview={async (reviewId, data) => {
              await updateReview(reviewId, data);
              showToast(t('reviews.toasts.reviewUpdated'), 'success');
            }}
            onMarkHelpful={async (reviewId) => {
              if (!requireAuth(currentUserId, t('reviews.signInToVote'))) return;
              try {
                await markHelpful(reviewId);
              } catch {
                showToast(t('reviews.toasts.voteFailed'), 'error');
              }
            }}
            onDeleteReview={async (reviewId) => {
              try {
                await deleteReview(reviewId);
                showToast(t('reviews.toasts.reviewDeleted'), 'success');
              } catch {
                showToast(t('reviews.toasts.reviewDeleteFailed'), 'error');
              }
            }}
          />
        </View>

        <View style={styles.section}>
          <ThemedText type="subtitle">{t('profile.pricingEstimate')}</ThemedText>
          <ThemedText>{provider.pricing}</ThemedText>
          <Button
            label={hasBookableServices ? t('profile.bookNow') : t('profile.bookingUnavailable')}
            disabled={!hasBookableServices}
            onPress={() => {
              if (!hasBookableServices) return;
              router.push(`/booking/new?providerId=${provider.id}`);
            }}
            variant="primary"
            style={styles.quoteButton}
          />
          {!hasBookableServices && (
            <ThemedText style={styles.bookingUnavailableText}>
              {t('profile.bookingUnavailableNotice')}
            </ThemedText>
          )}
        </View>
      </ScrollView>

      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onDismiss={hideToast}
      />
    </SafeAreaView>
  );
}

function createStyles(theme: any, colorScheme: any) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.background },
    content: { padding: 16 },
    cover: { width: '100%', height: 180 },
    profileHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 20,
      marginTop: -40,
    },
    avatarInline: {
      width: 64,
      height: 64,
      borderRadius: 32,
      marginRight: 12,
    },
    name: { fontSize: 18, color: theme.text },
    rating: { marginTop: 4, color: theme.icon },
    actionsRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
      paddingHorizontal: 20,
      marginVertical: 16,
    },
    actionButton: {
      flex: 1,
      marginHorizontal: 8,
    },
    buttonText: { color: '#fff', fontWeight: 'bold', textAlign: 'center' },
    section: { padding: 20 },
    card: { marginRight: 12 },
    image: { width: 140, height: 100, borderRadius: 12 },
    caption: { marginTop: 6, fontSize: 12, color: theme.text },
    toggle: { marginTop: 10, color: '#FF9900' },
    serviceCard: {
      backgroundColor: colorScheme === 'dark' ? '#1e1e1e' : '#f4f4f4',
      padding: 16,
      borderRadius: 12,
      marginBottom: 12,
    },
    testimonial: {
      marginTop: 10,
      padding: 12,
      borderRadius: 10,
      backgroundColor: colorScheme === 'dark' ? '#2b2b2b' : '#eaeaea',
    },
    quoteButton: {
      marginTop: 16,
    },
    bookingUnavailableText: {
      marginTop: 10,
      color: theme.icon,
      fontSize: 13,
      lineHeight: 18,
    },
    spacer: { height: 12 },
    nameRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      width: '100%',
    },
    bookmarkButton: {
      padding: 8,
    },
    sectionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    viewAllButton: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    viewAllText: {
      color: '#0A58A5',
      fontSize: 14,
      marginRight: 4,
    },
    reviewActions: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 20,
    },
    loadingText: {
      marginTop: 12,
      fontSize: 16,
      opacity: 0.7,
    },
    errorText: {
      marginTop: 16,
      fontSize: 16,
      opacity: 0.7,
      textAlign: 'center',
    },
  });
}
