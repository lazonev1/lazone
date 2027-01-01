import { View, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, TextInput, Alert, Image, Appearance } from 'react-native';
import { useMemo, useRef, useState } from 'react';
import { ThemedText } from '@/components/ThemedText';
import ProfilePicture from '@/components/ProfilePicture';
import ProfileName from '@/components/ProfileName';
import { ThemedView } from '@/components/ThemedView';
import { Button } from '@lazone/ui';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import { Review, ReviewStats } from '@/types/provider';
import { requireAuth } from '@/utils/auth';
import { useTranslation } from 'react-i18next';
import { REVIEW_SORT_ORDERS, sortReviews, type ReviewSortOrder } from '@/utils/reviewPresentation';

type ReviewsComponentProps = {
  reviews: Review[];
  stats: ReviewStats;
  isLoading?: boolean;
  hasLoadError?: boolean;
  onRetry?: () => void;
  allowResponding?: boolean; // Whether to allow responding to reviews
  showStats?: boolean; // Whether to show the stats summary
  showFilters?: boolean; // Whether to show filter options
  onRespondToReview?: (reviewId: string, responseText: string) => Promise<void>;
  onMarkHelpful?: (reviewId: string) => Promise<void>; // Mark review as helpful
  onDeleteReview?: (reviewId: string) => Promise<void>; // Delete review (for review authors)
  onUpdateReview?: (reviewId: string, data: { rating?: number; comment?: string }) => Promise<void>;
  expandedByDefault?: boolean; // Whether to show all reviews by default
  maxReviewsCollapsed?: number; // How many reviews to show when collapsed
  currentUserId?: string; // Current user ID to check if they voted and prevent self-voting
};

export default function ReviewsComponent({
  reviews,
  stats,
  isLoading = false,
  hasLoadError = false,
  onRetry,
  allowResponding = false,
  showStats = true,
  showFilters = true,
  onRespondToReview,
  onMarkHelpful,
  onDeleteReview,
  onUpdateReview,
  expandedByDefault = false,
  maxReviewsCollapsed = 2,
  currentUserId
}: ReviewsComponentProps) {
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const { t, i18n } = useTranslation(['provider', 'common']);
  const dateLocale = i18n.resolvedLanguage?.startsWith('fr') ? 'fr-FR' : 'en-US';

  const [sortOrder, setSortOrder] = useState<ReviewSortOrder>('recent');
  const [respondingTo, setRespondingTo] = useState<string | null>(null);
  const [responseText, setResponseText] = useState('');
  const [submittingResponseId, setSubmittingResponseId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(expandedByDefault);
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [editingRating, setEditingRating] = useState(0);
  const [editingComment, setEditingComment] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const editPending = useRef(false);
  const responsePending = useRef(false);
  const sortedReviews = useMemo(() => sortReviews(reviews, sortOrder), [reviews, sortOrder]);

  const handleSubmitResponse = async (reviewId: string) => {
    if (!onRespondToReview || !responseText.trim() || responsePending.current) return;
    responsePending.current = true;
    setSubmittingResponseId(reviewId);
    try {
      await onRespondToReview(reviewId, responseText.trim());
      setRespondingTo(null);
      setResponseText('');
    } catch {
      Alert.alert(t('common:alerts.error'), t('reviews.submitResponseFailed'));
    } finally {
      responsePending.current = false;
      setSubmittingResponseId(null);
    }
  };

  const startEditing = (review: Review) => {
    setEditingReviewId(review.id);
    setEditingRating(review.rating);
    setEditingComment(review.comment);
  };

  const saveEdit = async (reviewId: string) => {
    if (!onUpdateReview || editingRating < 1 || editingComment.length > 500 || editPending.current) return;
    editPending.current = true;
    setSavingEdit(true);
    try {
      await onUpdateReview(reviewId, { rating: editingRating, comment: editingComment.trim() });
      setEditingReviewId(null);
    } catch {
      Alert.alert(t('common:alerts.error'), t('reviews.updateFailed'));
    } finally {
      editPending.current = false;
      setSavingEdit(false);
    }
  };

  const renderStarRating = (rating: number, size = 16) => {
    return (
      <View style={styles.starsContainer}>
        {[1, 2, 3, 4, 5].map(star => (
          <Ionicons
            key={star}
            name={star <= rating ? "star" : "star-outline"}
            size={size}
            color="#FFD700"
            accessible={false}
          />
        ))}
      </View>
    );
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    if (!Number.isFinite(date.getTime())) return t('reviews.dateUnavailable');
    return date.toLocaleDateString(dateLocale, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  // Determine which reviews to display based on expanded state
  const displayedReviews = expanded ? sortedReviews : sortedReviews.slice(0, maxReviewsCollapsed);

  if (isLoading && !reviews.length) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={theme.tint} />
        <ThemedText style={styles.loadingText}>{t('reviews.loading')}</ThemedText>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {hasLoadError && (
        <View style={styles.loadingContainer}>
          <ThemedText accessibilityLiveRegion="polite">
            {t(reviews.length ? 'reviews.refreshFailed' : 'reviews.loadFailed')}
          </ThemedText>
          {onRetry && <Button label={t('reviews.retry')} onPress={onRetry} variant="secondary" size="small" />}
        </View>
      )}
      {/* Stats Summary Card */}
      {showStats && reviews.length > 0 && (
        <ThemedView style={styles.statsCard}>
          <View style={styles.ratingHeaderRow}>
            <View style={styles.averageRatingContainer}>
              <ThemedText style={styles.largeRatingText}>
                {stats.averageRating.toFixed(1)}
              </ThemedText>
              {renderStarRating(stats.averageRating, 24)}
              <ThemedText style={styles.totalReviewsText}>
                {t('reviews.count', { count: stats.totalReviews })}
              </ThemedText>
            </View>
            
            <View style={styles.ratingBreakdownContainer}>
              {[5, 4, 3, 2, 1].map(stars => (
                <View key={stars} style={styles.ratingBarRow}>
                  <ThemedText style={styles.ratingBarLabel}>{stars}</ThemedText>
                  <View style={styles.ratingBarBackground}>
                    <View 
                      style={[
                        styles.ratingBarFill, 
                        { 
                          width: `${(stats.ratingCounts[stars-1] / stats.totalReviews) * 100 || 0}%`,
                          backgroundColor: stars >= 4 ? '#4CAF50' : stars >= 3 ? '#FFC107' : '#F44336'
                        }
                      ]} 
                    />
                  </View>
                  <ThemedText style={styles.ratingCount}>
                    {stats.ratingCounts[stars-1]}
                  </ThemedText>
                </View>
              ))}
            </View>
          </View>
        </ThemedView>
      )}

      {/* Filter Tabs - Fix styling to make them more visible */}
      {showFilters && reviews.length > 1 && (
        <View style={styles.filterWrapper}>
          <ScrollView 
            horizontal 
            showsHorizontalScrollIndicator={false} 
            style={styles.filterContainer}
            contentContainerStyle={styles.filterContent}
          >
            {REVIEW_SORT_ORDERS.map(order => (
              <TouchableOpacity
                key={order}
                style={[
                  styles.filterTab,
                  sortOrder === order && styles.activeFilterTab
                ]}
                onPress={() => setSortOrder(order)}
                accessibilityRole="button"
                accessibilityState={{ selected: sortOrder === order }}
              >
                <ThemedText style={[
                  styles.filterTabText,
                  sortOrder === order && styles.activeFilterTabText
                ]}>
                  {t(`reviews.filters.${order}`)}
                </ThemedText>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Reviews List */}
      <View style={styles.reviewsContainer}>
        {reviews.length === 0 ? (!hasLoadError &&
          <View style={styles.emptyState}>
            <Ionicons name="star-outline" size={48} color={theme.icon} />
            <ThemedText style={styles.emptyStateTitle}>{t('reviews.emptyTitle')}</ThemedText>
            <ThemedText style={styles.emptyStateText}>
              {t('reviews.emptyMessage')}
            </ThemedText>
          </View>
        ) : (
          <>
            {displayedReviews.map(review => (
              <ThemedView key={review.id} style={styles.reviewCard}>
                <View style={styles.reviewHeader}>
                  <View style={styles.reviewerInfo}>
                    <ProfilePicture
                      userId={review.userId}
                      name={review.clientName}
                      uri={review.clientAvatar}
                      size={40}
                      style={styles.avatarContainer}
                    />
                    <View style={styles.reviewerDetails}>
                      <ProfileName style={styles.reviewerName} userId={review.userId} name={review.clientName} />
                      <ThemedText style={styles.reviewDate}>{formatDate(review.date)}</ThemedText>
                    </View>
                  </View>
                  <View style={styles.reviewRatingRow}>
                    <View accessible accessibilityLabel={Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5 ? t('reviews.starsLabel', { count: review.rating }) : t('reviews.ratingUnavailable')}>
                      {renderStarRating(review.rating)}
                    </View>
                    <View style={styles.reviewActions}>
                    {/* Delete button - only for review author */}
                    {currentUserId && currentUserId === review.userId && onDeleteReview && (
                      <TouchableOpacity
                        style={styles.deleteButton}
                        accessibilityRole="button"
                        accessibilityLabel={t('reviews.deleteTitle')}
                        disabled={savingEdit}
                        onPress={() => {
                          Alert.alert(
                            t('reviews.deleteTitle'),
                            t('reviews.deleteMessage'),
                            [
                              { text: t('common:actions.cancel'), style: 'cancel' },
                              {
                                text: t('reviews.delete'),
                                style: 'destructive',
                                onPress: () => onDeleteReview(review.id),
                              },
                            ]
                          );
                        }}
                      >
                        <Ionicons name="trash-outline" size={18} color="#F44336" />
                      </TouchableOpacity>
                    )}
                    {currentUserId && currentUserId === review.userId && onUpdateReview && (
                      <TouchableOpacity style={styles.deleteButton} onPress={() => startEditing(review)} accessibilityRole="button" accessibilityLabel={t('reviews.editReview')} disabled={savingEdit}>
                        <Ionicons name="create-outline" size={18} color={theme.tint} />
                      </TouchableOpacity>
                    )}
                    </View>
                  </View>
                </View>
                
                {review.serviceName && (
                  <ThemedText style={styles.serviceLabel}>{review.serviceName}</ThemedText>
                )}
                {editingReviewId === review.id ? (
                  <View style={styles.editContainer}>
                    <View style={styles.starsContainer}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <TouchableOpacity key={star} onPress={() => setEditingRating(star)} style={styles.starEditButton} accessibilityRole="radio" accessibilityLabel={t('reviews.starsLabel', { count: star })} accessibilityState={{ selected: editingRating === star }} disabled={savingEdit}>
                          <Ionicons name={star <= editingRating ? 'star' : 'star-outline'} size={22} color="#F4B400" />
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TextInput
                      style={[styles.responseInput, { color: theme.text, borderColor: theme.icon }]}
                      value={editingComment}
                      onChangeText={setEditingComment}
                      maxLength={500}
                      multiline
                      editable={!savingEdit}
                      accessibilityLabel={t('reviews.editReview')}
                    />
                    <View style={styles.responseActions}>
                      <Button label={t('common:actions.cancel')} onPress={() => setEditingReviewId(null)} variant="secondary" size="small" style={styles.responseButton} disabled={savingEdit} />
                      <Button label={savingEdit ? t('reviews.saving') : t('common:actions.save')} onPress={() => saveEdit(review.id)} variant="primary" size="small" style={styles.responseButton} disabled={savingEdit || editingRating === 0} />
                    </View>
                  </View>
                ) : <ThemedText style={styles.reviewComment}>{review.comment || t('reviews.noWrittenFeedback')}</ThemedText>}
                
                {/* Review Images */}
                {review.images && review.images.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.imagesContainer}
                  >
                    {review.images.map((imageUrl, index) => (
                      <Image
                        key={index}
                        source={{ uri: imageUrl }}
                        style={styles.reviewImage}
                        resizeMode="cover"
                      />
                    ))}
                  </ScrollView>
                )}

                {/* Provider Response */}
                {review.response && (
                  <View style={styles.responseContainer}>
                    <View style={styles.responseHeader}>
                      <Ionicons name="chatbox" size={16} color={theme.text} />
                      <ThemedText style={styles.responseTitle}>{t('reviews.providerResponse')}</ThemedText>
                    </View>
                    <ThemedText style={styles.responseText}>{review.response.text}</ThemedText>
                    <ThemedText style={styles.responseDate}>
                      {formatDate(review.response.date)}
                    </ThemedText>
                  </View>
                )}
                
                {/* Response Input */}
                {allowResponding && onRespondToReview && respondingTo === review.id ? (
                  <View style={styles.responseInputContainer}>
                    <TextInput
                      style={[styles.responseInput, { color: theme.text, borderColor: theme.icon }]}
                      placeholder={t('reviews.writeResponse')}
                      placeholderTextColor={theme.icon}
                      value={responseText}
                      onChangeText={setResponseText}
                      multiline
                      maxLength={500}
                      editable={!submittingResponseId}
                      accessibilityLabel={t('reviews.writeResponse')}
                    />
                    <View style={styles.responseActions}>
                      <Button
                        label={t('common:actions.cancel')}
                        onPress={() => {
                          setRespondingTo(null);
                          setResponseText('');
                        }}
                        variant="secondary"
                        size="small"
                        style={styles.responseButton}
                        disabled={submittingResponseId === review.id}
                      />
                      <Button
                        label={submittingResponseId === review.id ? t('reviews.submittingResponse') : t('reviews.submit')}
                        onPress={() => handleSubmitResponse(review.id)}
                        variant="primary"
                        size="small"
                        style={styles.responseButton}
                        disabled={submittingResponseId === review.id || !responseText.trim()}
                      />
                    </View>
                  </View>
                ) : null}

                {/* Action Row: Respond Button + Helpful Button */}
                <View style={styles.reviewActionsRow}>
                  {/* Respond Button */}
                  {allowResponding && onRespondToReview && !respondingTo && (
                    <TouchableOpacity
                      style={styles.respondButton}
                      accessibilityRole="button"
                      onPress={() => {
                        setResponseText(review.response?.text ?? '');
                        setRespondingTo(review.id);
                      }}
                    >
                      <Ionicons name="chatbox-outline" size={18} color={theme.tint} />
                      <ThemedText style={styles.respondButtonText}>{t(review.response ? 'reviews.editResponse' : 'reviews.respondToReview')}</ThemedText>
                    </TouchableOpacity>
                  )}

                  {/* Helpful Button */}
                  <TouchableOpacity
                    style={[
                      styles.helpfulButton,
                      (!onMarkHelpful || currentUserId === review.userId || currentUserId === review.providerId || review.isHelpfulPending)
                        && styles.helpfulButtonDisabled
                    ]}
                    onPress={() => {
                      // Do not allow authors or the reviewed provider to vote.
                      if (currentUserId === review.userId || currentUserId === review.providerId) return;
                      if (!requireAuth(currentUserId, t('reviews.signInToVote'))) return;
                      onMarkHelpful && onMarkHelpful(review.id);
                    }}
                    disabled={!onMarkHelpful || currentUserId === review.userId || currentUserId === review.providerId || review.isHelpfulPending}
                    accessibilityRole="button"
                    accessibilityLabel={t('reviews.helpfulAction')}
                    accessibilityHint={t('reviews.helpfulHint')}
                    accessibilityState={{
                      selected: Boolean(review.hasCurrentUserHelpfulVote),
                      disabled: !onMarkHelpful || currentUserId === review.userId || currentUserId === review.providerId,
                      busy: Boolean(review.isHelpfulPending),
                    }}
                  >
                    {review.isHelpfulPending ? (
                      <ActivityIndicator size="small" color={theme.tint} />
                    ) : (
                      <Ionicons
                        name={review.hasCurrentUserHelpfulVote ? "thumbs-up" : "thumbs-up-outline"}
                        size={18}
                        color={
                          (currentUserId === review.userId || currentUserId === review.providerId)
                            ? theme.icon
                            : (review.hasCurrentUserHelpfulVote ? '#0A58A5' : theme.icon)
                        }
                      />
                    )}
                    <ThemedText style={[
                      styles.helpfulLabel,
                      review.hasCurrentUserHelpfulVote && styles.helpfulLabelSelected,
                    ]}>
                      {t('reviews.helpful')}
                    </ThemedText>
                    {(review.isHelpful ?? 0) > 0 && (
                      <ThemedText style={styles.helpfulCount}>({review.isHelpful})</ThemedText>
                    )}
                  </TouchableOpacity>
                </View>
              </ThemedView>
            ))}

            {/* Show More/Less Button */}
            {reviews.length > maxReviewsCollapsed && (
              <TouchableOpacity
                style={styles.toggleButton}
                onPress={() => setExpanded(!expanded)}
              >
                <ThemedText style={styles.toggleButtonText}>
                  {expanded ? t('reviews.showLess') : t('reviews.showMore', { count: reviews.length - maxReviewsCollapsed })}
                </ThemedText>
                <Ionicons 
                  name={expanded ? "chevron-up" : "chevron-down"} 
                  size={16} 
                  color='#FF9900'
                />
              </TouchableOpacity>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    padding: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  statsCard: {
    margin: 16,
    padding: 20,
    borderRadius: 12,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  ratingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  averageRatingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 24,
    minWidth: 100,
  },
  largeRatingText: {
    fontSize: 48,
    fontWeight: 'bold',
    marginBottom: 4,
    lineHeight: 56,
  },
  totalReviewsText: {
    marginTop: 8,
    fontSize: 14,
    opacity: 0.7,
  },
  ratingBreakdownContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  ratingBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 5,
  },
  ratingBarLabel: {
    width: 25,
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  ratingBarBackground: {
    flex: 1,
    height: 10,
    backgroundColor: '#E0E0E0',
    borderRadius: 5,
    marginHorizontal: 8,
  },
  ratingBarFill: {
    height: '100%',
    borderRadius: 5,
  },
  ratingCount: {
    width: 30,
    fontSize: 14,
    textAlign: 'right',
    fontWeight: '500',
  },
  starsContainer: {
    flexDirection: 'row',
    marginVertical: 4,
  },
  editContainer: {
    marginTop: 8,
  },
  starEditButton: {
    padding: 3,
  },
  filterWrapper: {
    backgroundColor: 'transparent',
    marginBottom: 16,
    zIndex: 2,
    minHeight: 50,
  },
  filterContainer: {
    paddingHorizontal: 16,
  },
  filterContent: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  filterTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginRight: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    minWidth: 100,
    alignItems: 'center',
  },
  activeFilterTab: {
    backgroundColor: '#0A58A5',
    borderColor: '#0A58A5',
  },
  filterTabText: {
    fontSize: 14,
    fontWeight: '500',
  },
  activeFilterTabText: {
    color: 'white',
    fontWeight: '600',
  },
  reviewsContainer: {
    padding: 16,
    paddingTop: 0,
  },
  reviewCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  reviewHeader: {
    gap: 4,
    marginBottom: 12,
  },
  reviewerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reviewerDetails: {
    flex: 1,
    minWidth: 0,
  },
  reviewRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  reviewActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginLeft: 'auto',
  },
  deleteButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarContainer: {
    marginRight: 12,
    flexShrink: 0,
  },
  reviewerName: {
    fontWeight: '600',
    fontSize: 16,
  },
  reviewDate: {
    fontSize: 12,
    opacity: 0.7,
  },
  serviceLabel: {
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 8,
    color: '#0A58A5',
  },
  reviewComment: {
    fontSize: 15,
    lineHeight: 22,
  },
  responseContainer: {
    marginTop: 16,
    padding: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(10, 88, 165, 0.1)',
  },
  responseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  responseTitle: {
    fontWeight: '600',
    marginLeft: 6,
  },
  responseText: {
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  responseDate: {
    fontSize: 12,
    opacity: 0.7,
    marginTop: 8,
    textAlign: 'right',
  },
  respondButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  respondButtonText: {
    color: '#0A58A5',
    marginLeft: 8,
    fontSize: 14,
  },
  reviewActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(128, 128, 128, 0.2)',
    minHeight: 40,
  },
  helpfulButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(128, 128, 128, 0.1)',
    minHeight: 44,
  },
  helpfulButtonDisabled: {
    opacity: 0.5,
  },
  helpfulCount: {
    fontSize: 14,
    marginLeft: 6,
    opacity: 0.8,
    fontWeight: '500',
  },
  helpfulLabel: {
    fontSize: 14,
    marginLeft: 6,
  },
  helpfulLabelSelected: {
    color: '#0A58A5',
    fontWeight: '600',
  },
  responseInputContainer: {
    marginTop: 16,
  },
  responseInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  responseActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 8,
    gap: 8,
  },
  responseButton: {
    minWidth: 100,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
  },
  emptyStateTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 8,
  },
  emptyStateText: {
    textAlign: 'center',
    opacity: 0.7,
  },
  toggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  toggleButtonText: {
    marginTop: 10,
    color: '#FF9900'
  },
  imagesContainer: {
    marginTop: 12,
    marginBottom: 8,
  },
  reviewImage: {
    width: 100,
    height: 100,
    borderRadius: 8,
    marginRight: 8,
  },
});
