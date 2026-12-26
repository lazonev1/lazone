import React from 'react';
import { FlatList, View, StyleSheet, ActivityIndicator, Appearance, ListRenderItem } from 'react-native';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/ThemedText';
import ProviderListItem from '@/components/provider/ProviderListItem';
import { ProviderViewModel } from '@/types/provider';
import { Colors } from '@/constants/Colors';
import { useTranslation } from 'react-i18next';
import { getStartingPrice } from '@/utils/providerSearch';
import { Button } from '@lazone/ui';

interface ProviderListProps {
  providers: ProviderViewModel[];
  isLoading: boolean;
  error: Error | null;
  onRetry?: () => void;
  onEndReached?: () => void;
  hasMore?: boolean;
  ListHeaderComponent?: React.ComponentType<any> | React.ReactElement | null;
  emptyMessage?: string;
  contentContainerStyle?: object;
  showSearchMetadata?: boolean;
}

/**
 * Reusable ProviderList component
 * Used by Home screen, Category screen, and Search Results
 * Implements infinite scroll with proper loading/empty/error states
 */
export function ProviderList({
  providers,
  isLoading,
  error,
  onRetry,
  onEndReached,
  hasMore = false,
  ListHeaderComponent,
  emptyMessage,
  contentContainerStyle,
  showSearchMetadata = false,
}: ProviderListProps) {
  const router = useRouter();
  const { t, i18n } = useTranslation(['explore', 'common']);
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;

  const renderProviderItem: ListRenderItem<ProviderViewModel> = ({ item }) => (
    <View style={styles.providerItemContainer}>
      <ProviderListItem
        id={String(item.id)}
        name={item.name}
        description={item.bio}
        avatar={typeof item.avatar === 'string' ? { uri: item.avatar } : item.avatar}
        rating={item.rating}
        metadata={showSearchMetadata ? [
          getStartingPrice(item) === undefined ? t('search.priceUnavailable')
            : t('search.fromPrice', { price: getStartingPrice(item)!.toLocaleString(i18n.language) }),
          item.locationDetails?.city,
          item.distance === undefined ? t('search.distanceUnknown')
            : t('search.approxDistance', { km: item.distance.toLocaleString(i18n.language, { maximumFractionDigits: 1 }) }),
          item.remoteService ? t('search.remoteAvailable') : undefined,
        ].filter(Boolean).join(' · ') : undefined}
        onPress={() => router.push(`/provider/${item.id}`)}
      />
    </View>
  );

  const renderLoadError = (hasCachedResults: boolean) => (
    <View style={styles.centerContainer}>
      <ThemedText accessibilityRole="alert" style={styles.errorText}>{t('list.loadFailed')}</ThemedText>
      <ThemedText style={styles.errorSubtext}>{t(hasCachedResults ? 'list.stale' : 'list.tryAgain')}</ThemedText>
      {onRetry && <Button label={t('common:actions.retry')} onPress={onRetry} variant="secondary" style={{ marginTop: 12 }} />}
    </View>
  );

  const ListFooterComponent = () => {
    if (error) return null;
    if (!hasMore || providers.length === 0) return null;

    return (
      <View style={styles.footerLoader}>
        <ActivityIndicator size="small" color={theme.tint} />
      </View>
    );
  };

  const ListEmptyComponent = () => {
    if (isLoading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={theme.tint} />
          <ThemedText style={styles.loadingText}>{t('list.loading')}</ThemedText>
        </View>
      );
    }

    if (error) {
      // Search owns its error/retry banner in its header.
      return onRetry ? renderLoadError(false) : null;
    }

    return (
      <View style={styles.centerContainer}>
        <ThemedText style={styles.emptyText}>{emptyMessage ?? t('list.empty')}</ThemedText>
      </View>
    );
  };

  const Header = ListHeaderComponent;
  const header = error && onRetry && providers.length > 0
    ? <>{React.isValidElement(Header) ? Header : typeof Header === 'function' ? <Header /> : null}{renderLoadError(true)}</>
    : ListHeaderComponent;

  return (
    <FlatList
      data={providers}
      renderItem={renderProviderItem}
      keyExtractor={(item) => String(item.id)}
      ListHeaderComponent={header}
      ListFooterComponent={ListFooterComponent}
      ListEmptyComponent={ListEmptyComponent}
      onRefresh={onRetry}
      refreshing={Boolean(onRetry && isLoading && providers.length > 0)}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      contentContainerStyle={[styles.listContent, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      removeClippedSubviews={true}
      maxToRenderPerBatch={10}
      updateCellsBatchingPeriod={50}
      initialNumToRender={10}
      windowSize={5}
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    flexGrow: 1,
  },
  providerItemContainer: {
    paddingHorizontal: 16,
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    opacity: 0.7,
  },
  errorText: {
    fontSize: 16,
    color: '#ff4444',
    marginBottom: 4,
  },
  errorSubtext: {
    fontSize: 14,
    opacity: 0.7,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 16,
    opacity: 0.7,
  },
  footerLoader: {
    paddingVertical: 20,
    alignItems: 'center',
  },
});

export default ProviderList;

