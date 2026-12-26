import { SafeAreaView, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/useColorScheme';
import { Stack } from 'expo-router';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/contexts/auth';
import { useReferrals } from '@/hooks/useReferrals';
import ReferralComponent from '@/components/account/ReferralComponent';
import { useTranslation } from 'react-i18next';

export default function ReferralScreen() {
  const { t } = useTranslation('account');
  const colorScheme = useColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;

  const { user } = useAuth();
  const userId = user?.uid;

  const {
    referrals,
    summary,
    isLoading,
    isRefreshing,
    statusFilter,
    setStatusFilter,
    refresh,
    referralCode,
  } = useReferrals(userId);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: t('menu.referFriend') }} />
      <ReferralComponent
        referrals={referrals}
        summary={summary}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onRefresh={refresh}
        referralCode={referralCode}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
