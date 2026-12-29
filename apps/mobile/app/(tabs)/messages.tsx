import { SafeAreaView, StyleSheet, View, ActivityIndicator, TouchableOpacity, Appearance } from 'react-native';
import { ScrollView } from "react-native-gesture-handler";
import { ConversationItem } from "@/components/messages/ConversationItem";
import { useRouter, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { useConversationsList } from '@/hooks/useMessages';
import { useAuth } from '@/contexts/auth';
import { formatMessageTime } from '@/backend/main/src/utils/utils';
import { ThemedText } from '@/components/ThemedText';
import { ThemedView } from '@/components/ThemedView';
import { Colors } from '@/constants/Colors';
import { LoginPrompt } from "@/components/auth/LoginPrompt";
import SearchBar from '@/components/ui/SearchBar';
import { useTranslation } from 'react-i18next';
import { Button } from '@lazone/ui';

export default function Messages() {
  const navigation = useNavigation();
  const router = useRouter();
  const { t } = useTranslation('messages');
  const [searchQuery, setSearchQuery] = useState('');
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;

  const { user } = useAuth();
  const userId = user?.uid ?? '';
  const { conversations, loading, error, retry } = useConversationsList(userId);

  useEffect(() => {
    navigation.setOptions({
      headerShown: false
    });
  }, [navigation]);

  if (!user) { return <LoginPrompt title={t('list.loginTitle')} message={t('list.loginMessage')} />; }

  // Filter conversations based on search query
  const filteredConversations = conversations.filter(conversation => {
    const searchLower = searchQuery.toLowerCase();
    return (
      conversation.otherUser.name.toLowerCase().includes(searchLower) ||
      (conversation.lastMessage?.text?.toLowerCase().includes(searchLower) ?? false)
    );
  });

  return (
    <SafeAreaView style={[styles.safeArea]}>
      <View style={styles.container}>
        {/* Title Section */}
        <View style={styles.titleContainer}>
          <ThemedText style={styles.subtitle}>{t('title')}</ThemedText>
        </View>

        {/* Search Section */}
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('list.searchPlaceholder')}/>

        {/* Conversation List */}
        <ScrollView style={styles.scrollView}>
          {error && conversations.length > 0 && (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <ThemedText style={styles.errorText}>{t('list.loadError')}</ThemedText>
              <TouchableOpacity onPress={retry} accessibilityRole="button">
                <ThemedText style={styles.retryText}>{t('list.retry')}</ThemedText>
              </TouchableOpacity>
            </View>
          )}
          {loading && conversations.length === 0 ? (
            <View style={styles.emptyState}>
              <ActivityIndicator size="large" color={theme.tint} />
            </View>
          ) : error && conversations.length === 0 ? (
            <ThemedView style={styles.emptyState} accessibilityRole="alert">
              <ThemedText style={styles.emptyText}>{t('list.loadError')}</ThemedText>
              <TouchableOpacity style={styles.retryButton} onPress={retry} accessibilityRole="button">
                <ThemedText style={styles.retryButtonText}>{t('list.retry')}</ThemedText>
              </TouchableOpacity>
            </ThemedView>
          ) : filteredConversations.length === 0 ? (
            <ThemedView style={styles.emptyState}>
              <ThemedText style={styles.emptyText}>
                {searchQuery
                  ? t('list.noResults', { query: searchQuery })
                  : t('list.empty')}
              </ThemedText>
              {!searchQuery && !error && (
                <Button label={t('list.browseProviders')} onPress={() => router.push('/(tabs)')} variant="primary" style={{ marginTop: 16 }} />
              )}
            </ThemedView>
          ) : (
            filteredConversations.map((conversation) => {
              const formattedTime = conversation.lastMessage?.createdAt
                ? formatMessageTime(conversation.lastMessage.createdAt)
                : '';

              return (
                <ConversationItem
                  key={conversation._id}
                  senderId={conversation.otherUser.userId}
                  sender={conversation.otherUser.name}
                  text={conversation.lastMessage?.text ?? ''}
                  time={formattedTime}
                  unreadCount={conversation.unreadCount}
                  avatar={conversation.otherUser.avatar ? { uri: conversation.otherUser.avatar } : undefined}
                  isFromOther={!(conversation.lastMessage?.isFromMe ?? false)}
                  isTyping={conversation.isTyping}
                  onPress={() => router.push({
                    pathname: '/messages/[id]',
                    params: { id: conversation._id }
                  })}
                />
              );
            })
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    width: '100%',
  },
  titleContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  subtitle: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  scrollView: {
    flex: 1,
    width: '100%',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 16,
    opacity: 0.6,
  },
  errorBanner: {
    marginHorizontal: 20,
    marginBottom: 8,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#FDECEA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  errorText: {
    flex: 1,
    color: '#922B21',
  },
  retryText: {
    color: '#0A58A5',
    fontWeight: '700',
  },
  retryButton: {
    marginTop: 16,
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: '#0A58A5',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  infoButton: {
    padding: 8
  },
  options: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    width: '100%',
    paddingHorizontal: 20
  }
});
