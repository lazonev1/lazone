import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/contexts/auth';
import { ThemedText } from '@/components/ThemedText';
import { useThemeColor } from '@/hooks/useThemeColor';

/** One account-level exit action, also available when the profile cannot load. */
export default function LogoutButton() {
  const { logout } = useAuth();
  const router = useRouter();
  const { t } = useTranslation(['account', 'common']);
  const color = useThemeColor({}, 'text');
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const requestLogout = () => {
    if (locked.current) return;
    locked.current = true;
    let confirmed = false;
    Alert.alert(t('info.logoutTitle'), t('info.logoutMessage'), [
      { text: t('common:actions.cancel'), style: 'cancel', onPress: () => { locked.current = false; } },
      {
        text: t('info.logout'),
        style: 'destructive',
        onPress: async () => {
          if (confirmed) return;
          confirmed = true;
          setPending(true);
          try {
            await logout();
            router.replace('/(tabs)');
          } catch {
            if (mounted.current) Alert.alert(t('info.logoutFailedTitle'), t('info.logoutFailedMessage'));
          } finally {
            locked.current = false;
            if (mounted.current) setPending(false);
          }
        },
      },
    ], { cancelable: true, onDismiss: () => { if (!confirmed) locked.current = false; } });
  };

  return (
    <View style={styles.section}>
      <Pressable
        onPress={requestLogout}
        disabled={pending}
        accessibilityRole="button"
        accessibilityLabel={t('info.logout')}
        accessibilityState={{ disabled: pending, busy: pending }}
        testID="account-logout"
        style={({ pressed }) => [styles.button, (pressed || pending) && styles.inactive]}
      >
        {pending
          ? <ActivityIndicator color={color} accessible={false} />
          : <Ionicons name="log-out-outline" size={22} color={color} accessible={false} />}
        <ThemedText style={styles.label}>{t(pending ? 'info.signingOut' : 'info.logout')}</ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 8, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#8A9299' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 48, padding: 16, borderRadius: 8 },
  label: { flexShrink: 1, textAlign: 'center' },
  inactive: { opacity: 0.6 },
});
