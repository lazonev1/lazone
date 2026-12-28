import { ScrollView, StyleSheet, Image, View, TouchableOpacity, Appearance, SafeAreaView, Pressable, ImageSourcePropType } from 'react-native';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useState, useEffect } from 'react';
import { ThemedText } from '@/components/ThemedText';
import VerifiedBadge from '@/components/verification/VerifiedBadge';
import { ThemedView } from '@/components/ThemedView';
import { Colors } from '@/constants/Colors';
import { Button } from '@lazone/ui';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import ReviewsComponent from '@/components/reviews/ReviewsComponent';
import type { ProviderViewModel } from '@/types/provider';
import { useProvider } from '@/hooks/useProvider';
import { useReviews } from '@/hooks/useReviews';
import { useAuth } from '@/contexts/auth';
import { useTranslation } from 'react-i18next';
import { useProviderSections } from '@/hooks/useProviderSections';
import { ProviderSectionTabs } from '@/components/provider/ProviderSectionTabs';

export default function ProviderPreviewScreen() {
  const { t } = useTranslation('provider');
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const { id } = useLocalSearchParams();
  const { user } = useAuth();

  const providerId = Array.isArray(id) ? id[0] : id;
  const resolvedProviderId = providerId ?? user?.uid;
  const { scrollRef, onTabsLayout, onSectionLayout, scrollToSection } = useProviderSections(resolvedProviderId);
  const { provider: savedProvider, isLoading, error } = useProvider(resolvedProviderId);
  const [provider, setProvider] = useState<ProviderViewModel | null>(null);
  const [portfolioExpanded, setPortfolioExpanded] = useState(false);
  const [servicesExpanded, setServicesExpanded] = useState(false);
  const reviews = useReviews(resolvedProviderId, user?.uid);

  useEffect(() => {
    setProvider(savedProvider);
  }, [savedProvider]);

  const navigation = useNavigation();
  useEffect(() => {
    if (provider) {
      navigation.setOptions({ title: provider.name });
    }
  }, [navigation, provider]);

  const styles = createStyles(theme, colorScheme);

  const updateProviderData = (field: 'cover' | 'avatar', value: ImageSourcePropType) => {
    setProvider(prev => prev ? { ...prev, [field]: value } : prev);
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.centeredState}>
        <ThemedText>{t('preview.loading')}</ThemedText>
      </SafeAreaView>
    );
  }

  if (!provider) {
    return (
      <SafeAreaView style={styles.centeredState}>
        <ThemedText type="subtitle">{t('preview.unavailableTitle')}</ThemedText>
        <ThemedText style={styles.stateMessage}>
          {error?.message ?? t('preview.unavailableMessage')}
        </ThemedText>
        <Button
          label={t('registration.editTitle')}
          onPress={() => router.push({
            pathname: '/provider/registration',
            params: { editMode: 'true', providerId: resolvedProviderId ?? '' },
          })}
          variant="primary"
          style={styles.quoteButton}
        />
      </SafeAreaView>
    );
  }

  const handleEditProfile = () => {
    router.push({
      pathname: '/provider/registration',
      params: {
        editMode: 'true',
        providerId: provider.id.toString(),
      }
    });
  };

  const pickCoverImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        alert(t('preview.permissionRequired'));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        updateProviderData('cover', { uri: result.assets[0].uri });
      }
    } catch (error) {
      console.error('Error picking image:', error);
      alert(t('preview.imagePickError'));
    }
  };

  const pickAvatarImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        alert(t('preview.permissionRequired'));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        updateProviderData('avatar', { uri: result.assets[0].uri });
      }
    } catch (error) {
      console.error('Error picking image:', error);
      alert(t('preview.imagePickError'));
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        ref={scrollRef}
        // The one native sticky bar is the fourth direct scroll child.
        stickyHeaderIndices={[3]}
      >
        <View style={styles.coverContainer}>
          <Image source={provider.cover} style={styles.cover} />
          
          <TouchableOpacity 
            style={styles.editCoverButton}
            onPress={pickCoverImage}
          >
            <Ionicons name="camera" size={24} color="white" />
          </TouchableOpacity>
        </View>

        <ThemedView style={styles.profileHeader}>
          <View style={styles.avatarContainer}>
            <Image source={provider.avatar} style={styles.avatarInline} />
            
            <TouchableOpacity 
              style={styles.editAvatarButton}
              onPress={pickAvatarImage}
            >
              <Ionicons name="camera" size={18} color="white" />
            </TouchableOpacity>
          </View>

          <View style={{ flex: 1 }}>
            <ThemedText type="defaultSemiBold" style={styles.name}>{provider.name}</ThemedText>
            <ThemedText>{provider.profession}</ThemedText>
            <VerifiedBadge providerId={String(provider.id)} />
            {reviews.stats.totalReviews > 0 && (
              <ThemedText style={styles.rating}>{t('profile.ratingSummary', {
                rating: reviews.stats.averageRating, count: reviews.stats.totalReviews,
              })}</ThemedText>
            )}
          </View>
        </ThemedView>

        <View style={styles.spacer} />

        <ProviderSectionTabs onSelect={scrollToSection} onLayout={onTabsLayout} />

        <View style={styles.section} onLayout={event => onSectionLayout('about', event)}>
          <ThemedText type="subtitle">{t('profile.about')}</ThemedText>
          <ThemedText>{provider.bio}</ThemedText>
        </View>

        <View style={styles.section} onLayout={event => onSectionLayout('portfolio', event)}>
          <ThemedText type="subtitle">{t('profile.portfolio')}</ThemedText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
            {(portfolioExpanded ? provider.portfolio : provider.portfolio.slice(0, 1)).map((item, i) => (
              <View key={i} style={styles.card}>
                <Image source={{ uri: item.image }} style={styles.image} />
                {item.caption && <ThemedText style={styles.caption}>{item.caption}</ThemedText>}
              </View>
            ))}
          </ScrollView>
          {provider.portfolio.length > 1 && (
            <Pressable onPress={() => setPortfolioExpanded(!portfolioExpanded)}>
              <ThemedText style={styles.toggle}>{portfolioExpanded ? t('profile.showLess') : t('profile.seeMore')}</ThemedText>
            </Pressable>
          )}
        </View>

        <View style={styles.section}>
          <ThemedText type="subtitle">{t('profile.serviceShowcase')}</ThemedText>
          {(servicesExpanded ? provider.services : provider.services.slice(0, 1)).map((service, i) => (
            <View key={i} style={styles.serviceCard}>
              <ThemedText type="defaultSemiBold">{service.name}</ThemedText>
              <ThemedText style={{ color: '#FF9900' }}>{service.price}</ThemedText>
              <ThemedText style={{ fontSize: 12 }}>{service.availability}</ThemedText>
            </View>
          ))}
          {provider.services.length > 1 && (
            <Pressable onPress={() => setServicesExpanded(!servicesExpanded)}>
              <ThemedText style={styles.toggle}>{servicesExpanded ? t('profile.showLess') : t('profile.seeMore')}</ThemedText>
            </Pressable>
          )}
        </View>

        <View style={styles.section} onLayout={event => onSectionLayout('reviews', event)}>
          <ThemedText type="subtitle">{t('preview.clientReviews')}</ThemedText>
          <ReviewsComponent
            key={JSON.stringify([resolvedProviderId, user?.uid])}
            reviews={reviews.reviews}
            stats={reviews.stats}
            isLoading={reviews.isLoading}
            hasLoadError={reviews.hasLoadError}
            onRetry={reviews.refreshReviews}
            showStats={false}
            showFilters={false}
            allowResponding={false}
            maxReviewsCollapsed={1}
          />
        </View>

        <View style={styles.section}>
          <ThemedText type="subtitle">{t('profile.pricingEstimate')}</ThemedText>
          <ThemedText>{provider.pricing}</ThemedText>
          <Button
            label={t('preview.editProfile')}
            onPress={handleEditProfile}
            variant="primary"
            style={styles.quoteButton}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(
  theme: typeof Colors.light,
  colorScheme: ReturnType<typeof Appearance.getColorScheme>
) {
  return StyleSheet.create({
    centeredState: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
      backgroundColor: theme.background,
    },
    stateMessage: {
      marginTop: 8,
      textAlign: 'center',
      color: theme.icon,
    },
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
    spacer: { height: 12 },
    coverContainer: {
      position: 'relative',
      height: 180,
    },
    editCoverButton: {
      position: 'absolute',
      right: 12,
      bottom: 12,
      backgroundColor: 'rgba(0,0,0,0.6)',
      borderRadius: 20,
      padding: 8,
      zIndex: 10,
    },
    avatarContainer: {
      position: 'relative',
      marginRight: 12,
    },
    editAvatarButton: {
      position: 'absolute',
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.6)',
      borderRadius: 15,
      padding: 6,
      zIndex: 10,
    },
    imagePickerOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.7)',
      zIndex: 5,
      justifyContent: 'center',
      alignItems: 'center',
    },
    avatarPickerOverlay: {
      position: 'absolute',
      top: -50,
      left: -50,
      width: 200,
      height: 200,
      backgroundColor: 'rgba(0,0,0,0.7)',
      zIndex: 5,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: 100,
    },
    imagePicker: {
      width: '80%',
      height: '80%',
    },
    avatarPicker: {
      width: 120,
      height: 120,
      borderRadius: 60,
    },
  });
}
