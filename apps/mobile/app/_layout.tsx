import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments, usePathname, useGlobalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';
import '@/localization';
import { useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from '@/contexts/auth';
import { BookmarkProvider } from '@/contexts/bookmarks';
import { useColorScheme } from '@/hooks/useColorScheme';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ActivityIndicator, DeviceEventEmitter, StyleSheet, View } from 'react-native';
import {
  registerForegroundMessageHandler,
  registerNotificationOpenHandlers,
  SHOW_NOTIFICATION_BANNER
} from '@/services/notifications/messageHandlers';
import NotificationBanner from '@/components/ui/NotificationBanner';
import { useTranslation } from 'react-i18next';
import { authReturnDestination, parseAuthReturn } from '@/utils/authReturn';


function RootLayoutNav() {
  const { isAuthenticated, loading, profileMissing, profileLoading, profileError, user, userProfile } = useAuth();
  const { t } = useTranslation('auth');
  const segments = useSegments();
  const router = useRouter();
  const pathname = usePathname();
  const { returnTo, returnId, providerId } = useGlobalSearchParams();

  const currentPathRef = useRef<string | null>(null);
  useEffect(() => {
    currentPathRef.current = pathname;
  }, [pathname]);

  const [bannerConfig, setBannerConfig] = useState<{
    visible: boolean;
    title: string;
    message: string;
    conversationId?: string;
    bookingId?: string;
    avatar?: string;
  }>({
    visible: false,
    title: '',
    message: '',
  });

  useEffect(() => {
    const bannerListener = DeviceEventEmitter.addListener(SHOW_NOTIFICATION_BANNER, (data) => {
      setBannerConfig({
        visible: true,
        title: data.title,
        message: data.message,
        conversationId: data.conversationId,
        bookingId: data.bookingId,
        avatar: data.avatar,
      });
    });

    return () => {
      bannerListener.remove();
    };
  }, []);

  useEffect(() => {
    if (loading) {
      return;
    }

    const inAuthGroup = segments[0] === '(auth)';
    if (inAuthGroup && isAuthenticated && (profileLoading || (!userProfile && !profileMissing && !profileError))) return;
    const intent = inAuthGroup ? parseAuthReturn(returnTo, returnId) : undefined;
    const onCompleteProfile = inAuthGroup && (segments as string[])[1] === 'complete-profile';
    // Route areas that require authentication. Bookings span two prefixes: the
    // tab is /booked, its detail and creation stack is /booking/* — same feature,
    // so both are listed.
    const protectedRoutes = ['booked', 'booking', 'messages', 'account', 'verification'];
    // These tab screens render an in-place <LoginPrompt /> for guests instead of
    // their content, so they stay reachable without a session. The stacks nested
    // under them (/messages/[id], /account/info, /booking/new, ...) do not.
    const guestTabRoutes = ['/account', '/booked', '/messages'];
    const inProtectedRoute =
      !guestTabRoutes.includes(pathname) &&
      protectedRoutes.some(
        (route) => pathname === `/${route}` || pathname.startsWith(`/${route}/`)
      );

    // A signed-in account without a profile (new phone number, interrupted
    // signup) must finish creating it before using the app.
    if (isAuthenticated && profileMissing) {
      if (!onCompleteProfile) router.replace({ pathname: '/(auth)/complete-profile', params: intent ?? {} });
    }
    // If authenticated and in auth group, redirect to home
    else if (isAuthenticated && inAuthGroup) {
      router.replace(profileError ? '/(tabs)/account' : authReturnDestination(intent, user?.uid));
    }
    // If not authenticated and trying to access protected route, redirect to login
    else if (!isAuthenticated && (inProtectedRoute || onCompleteProfile)) {
      router.replace({ pathname: '/(auth)/login', params: pathname === '/booking/new' ? parseAuthReturn('booking', providerId) ?? {} : {} });
    }
    // Otherwise, allow browsing (home, explore, provider details) without auth
  }, [isAuthenticated, profileMissing, profileLoading, profileError, userProfile, segments, loading, pathname, router, returnTo, returnId, providerId, user?.uid]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const unsubscribeForeground = registerForegroundMessageHandler(() => currentPathRef.current);
    const unsubscribeOpen = registerNotificationOpenHandlers(router);

    return () => {
      unsubscribeForeground();
      unsubscribeOpen();
    };
  }, [isAuthenticated, router]);

  if (loading) {
    return (
      <View style={styles.sessionLoading} accessibilityLabel={t('session.loading')}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <>
      <Stack>
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/complete-profile" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: ''}} />
        <Stack.Screen name="+not-found" />
      </Stack>
      
      <NotificationBanner
        visible={bannerConfig.visible}
        title={bannerConfig.title}
        message={bannerConfig.message}
        avatar={bannerConfig.avatar}
        onPress={() => {
          setBannerConfig((prev) => ({ ...prev, visible: false }));
          if (bannerConfig.bookingId) {
            router.push({ pathname: '/booking/[id]', params: { id: bannerConfig.bookingId } });
          } else if (bannerConfig.conversationId) {
            router.push({
              pathname: '/messages/[id]',
              params: {
                id: bannerConfig.conversationId,
                name: bannerConfig.title,
                avatar: bannerConfig.avatar || '',
              },
            });
          }
        }}
        onDismiss={() => {
          setBannerConfig(prev => ({ ...prev, visible: false }));
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  sessionLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [loaded] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  if (!loaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <BookmarkProvider>
          <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            <RootLayoutNav />
            <StatusBar style="auto" />
          </ThemeProvider>
        </BookmarkProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
