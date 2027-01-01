import {
  View,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Appearance,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ThemedText } from '@/components/ThemedText';
import ProfileName from '@/components/ProfileName';
import { ThemedView } from '@/components/ThemedView';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/contexts/auth';
import { useProviderBookings } from '@/hooks/useBookings';
import { Ionicons } from '@expo/vector-icons';
import { Button } from '@lazone/ui';
import Toast from '@/components/ui/Toast';
import { useToast } from '@/hooks/useToast';
import { getStatusBackgroundColor, getStatusColor, getStatusLabel } from '@/components/booking/BookingStatus';
import { useTranslation } from 'react-i18next';
import i18n from '@/localization';
import GetVerifiedCard from '@/components/verification/GetVerifiedCard';
import { SegmentedToggle } from '@/components/ui/SegmentedToggle';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function dateLocale() {
  return i18n.language === 'fr' ? 'fr-FR' : 'en-US';
}

function formatDate(isoString: string) {
  const date = new Date(isoString);
  return date.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
}

function formatTime(isoString: string) {
  const date = new Date(isoString);
  return date.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit', hour12: i18n.language !== 'fr' }).toLowerCase();
}

function timeAgo(isoString: string) {
  const now = new Date();
  const diff = now.getTime() - new Date(isoString).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) return i18n.t('provider:business.justNow');
  if (hours < 24) return i18n.t('provider:business.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  return i18n.t('provider:business.daysAgo', { count: days });
}

function formatPrice(amount: number): string {
  if (!Number.isSafeInteger(amount) || amount < 0) return i18n.t('provider:business.valueUnavailable');
  return amount.toLocaleString(dateLocale()) + ' CFA';
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function BusinessScreen() {
  const router = useRouter();
  const { t } = useTranslation(['provider', 'common', 'booking']);
  const { user, userProfile } = useAuth();
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const styles = createStyles(theme, colorScheme);
  const { toast, showToast, hideToast } = useToast();

  const isProvider = userProfile?.role === 'provider' || userProfile?.role === 'both';

  // Provider's booking data — providerId === user._id
  const {
    allBookings,
    incomingRequests,
    upcomingBookings,
    completedBookings,
    acceptBooking,
    declineBooking,
    isLoading,
    isRefreshing,
    error,
    refreshBookings,
  } = useProviderBookings(isProvider ? user?.uid : undefined);

  // Track which booking is currently being acted on (for button loading states)
  const [actionInFlight, setActionInFlight] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'completed' | 'cancelled'>('completed');
  const cancelledBookings = allBookings.filter(booking => booking.status === 'cancelled');
  const historyBookings = historyFilter === 'completed' ? completedBookings : cancelledBookings;

  // ── Computed metrics ──
  // Booking prices are not payment records. Never present this sum as paid income.
  // Legacy records are not necessarily covered by today's write validation.
  // Do not silently drop a bad price and present a partial sum as the total.
  const completedBookingValue = completedBookings.every(b => Number.isSafeInteger(b.price) && b.price >= 0)
    ? completedBookings.reduce((sum, b) => sum + b.price, 0)
    : Number.NaN;

  // ── Handlers ──
  const handleAccept = async (bookingId: string) => {
    setActionInFlight(bookingId);
    try {
      await acceptBooking(bookingId);
      showToast(t('booking:details.toasts.accepted'), 'success');
    } catch {
      showToast(t('booking:details.toasts.acceptFailed'), 'error');
    } finally {
      setActionInFlight(null);
    }
  };

  const handleDecline = (bookingId: string, clientName: string) => {
    Alert.alert(
      t('business.declineTitle'),
      t('business.declineMessage', { name: clientName }),
      [
        { text: t('common:actions.cancel'), style: 'cancel' },
        {
          text: t('business.decline'),
          style: 'destructive',
          onPress: async () => {
            setActionInFlight(bookingId);
            try {
              await declineBooking(bookingId);
              showToast(t('booking:details.toasts.declined'), 'success');
            } catch {
              showToast(t('booking:details.toasts.declineFailed'), 'error');
            } finally {
              setActionInFlight(null);
            }
          },
        },
      ]
    );
  };

  // Non-provider users see a prompt to register
  if (!isProvider) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.activationContainer}>
          <Ionicons name="briefcase-outline" size={64} color={theme.icon} style={{ marginBottom: 16 }} />
          <ThemedText type="subtitle" style={styles.activationTitle}>
            {t('business.startTitle')}
          </ThemedText>
          <ThemedText style={styles.activationSubtitle}>
            {t('business.startSubtitle')}
          </ThemedText>
          <Button
            label={t('registration.title')}
            onPress={() => router.push('/provider/registration')}
            style={styles.activationButton}
          />
        </View>
      </SafeAreaView>
    );
  }

  if ((isLoading || error) && allBookings.length === 0) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.activationContainer}>
          {isLoading ? <ActivityIndicator size="large" color={theme.tint} /> : <>
            <ThemedText accessibilityRole="alert" style={styles.activationSubtitle}>{t('booking:errors.liveSync')}</ThemedText>
            <Button label={t('common:actions.retry')} onPress={() => void refreshBookings()} />
          </>}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        style={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={refreshBookings} />
        }
      >
        {/* ── Header ────────────────────────────────────── */}
        <View style={styles.titleRow}>
          <ThemedText type="title" style={styles.title}>{t('business.title')}</ThemedText>
          <TouchableOpacity onPress={() => router.push({
            pathname: '/provider/registration',
            params: { editMode: 'true', providerId: user?.uid ?? '' },
          })}>
            <Ionicons name="settings-outline" size={24} color={theme.text} />
          </TouchableOpacity>
        </View>

        {error && (
          <View style={styles.syncBanner} accessibilityRole="alert">
            <ThemedText style={styles.syncText}>{t('booking:errors.liveSync')}</ThemedText>
            <TouchableOpacity onPress={() => void refreshBookings()} accessibilityRole="button">
              <ThemedText style={styles.retryText}>{t('common:actions.retry')}</ThemedText>
            </TouchableOpacity>
          </View>
        )}

        <GetVerifiedCard />

        {/* ── Performance Metrics ────────────────────────── */}
        <View style={styles.metricsGrid}>
          <MetricCard
            icon="document-text-outline"
            label={t('business.metrics.completedValue')}
            value={formatPrice(completedBookingValue)}
            theme={theme}
            colorScheme={colorScheme}
          />
          <MetricCard
            icon="checkmark-done-outline"
            label={t('business.metrics.completed')}
            value={String(completedBookings.length)}
            theme={theme}
            colorScheme={colorScheme}
          />
        </View>

        {/* ── Incoming Requests ──────────────────────────── */}
        <SectionHeader
          title={t('business.incomingRequests')}
          count={incomingRequests.length}
          theme={theme}
        />
        {isLoading ? <ActivityIndicator color={theme.tint} /> : incomingRequests.length === 0 && error ? null : incomingRequests.length === 0 ? (
          <ThemedView style={styles.emptyCard}>
            <ThemedText style={styles.emptyText}>{t('business.noPendingRequests')}</ThemedText>
          </ThemedView>
        ) : (
          incomingRequests.map((req) => (
            <TouchableOpacity
              key={req.id}
              activeOpacity={0.7}
              onPress={() => router.push(`/booking/${req.id}?role=provider`)}
            >
            <ThemedView
              style={styles.requestCard}
              lightColor={theme.background}
              darkColor="#1c1c1e"
            >
              <View style={styles.requestHeader}>
                <View style={styles.requestClient}>
                  <View style={styles.avatarPlaceholder}>
                    <Ionicons name="person" size={18} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <ProfileName type="defaultSemiBold" userId={req.requesterId} name={req.requesterName} />
                    <ThemedText style={styles.requestService}>{req.serviceName}</ThemedText>
                  </View>
                  <ThemedText style={styles.timeAgo}>{timeAgo(req.createdAt)}</ThemedText>
                </View>
              </View>
              {req.notes ? (
                <ThemedText style={styles.requestMessage} numberOfLines={2}>
                  {'"'}{req.notes}{'"'}
                </ThemedText>
              ) : null}
              <View style={styles.requestMeta}>
                <View style={styles.requestDateRow}>
                  <Ionicons name="calendar-outline" size={14} color={theme.icon} />
                  <ThemedText style={styles.requestDateText}>
                    {t('booking:card.dateAtTime', { date: formatDate(req.bookingDate), time: formatTime(req.bookingDate) })}
                  </ThemedText>
                </View>
                <ThemedText style={styles.requestPrice}>{formatPrice(req.price)}</ThemedText>
              </View>
              <View style={styles.requestActions}>
                <TouchableOpacity
                  style={styles.declineButton}
                  onPress={() => handleDecline(req.id, req.requesterName)}
                  disabled={actionInFlight === req.id || Boolean(error)}
                >
                  {actionInFlight === req.id ? (
                    <ActivityIndicator size="small" color={theme.text} />
                  ) : (
                    <ThemedText style={styles.declineText}>{t('business.decline')}</ThemedText>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.acceptButton}
                  onPress={() => handleAccept(req.id)}
                  disabled={actionInFlight === req.id || Boolean(error)}
                >
                  {actionInFlight === req.id ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <ThemedText style={styles.acceptText}>{t('business.accept')}</ThemedText>
                  )}
                </TouchableOpacity>
              </View>
            </ThemedView>
            </TouchableOpacity>
          ))
        )}

        {/* ── Upcoming Bookings ──────────────────────────── */}
        <SectionHeader
          title={t('business.upcomingBookings')}
          count={upcomingBookings.length}
          theme={theme}
        />
        {upcomingBookings.length === 0 ? (
          <ThemedView style={styles.emptyCard}>
            <ThemedText style={styles.emptyText}>{t('business.noUpcoming')}</ThemedText>
          </ThemedView>
        ) : (
          upcomingBookings.map((booking) => (
            <TouchableOpacity
              key={booking.id}
              activeOpacity={0.7}
              onPress={() => router.push(`/booking/${booking.id}?role=provider`)}
            >
            <ThemedView
              style={styles.bookingCard}
              lightColor={theme.background}
              darkColor="#1c1c1e"
            >
              <View style={styles.bookingRow}>
                <View style={{ flex: 1 }}>
                  <ProfileName type="defaultSemiBold" userId={booking.requesterId} name={booking.requesterName} />
                  <ThemedText style={styles.bookingService}>{booking.serviceName}</ThemedText>
                  <View style={styles.bookingDateRow}>
                    <Ionicons name="calendar-outline" size={14} color={theme.icon} />
                    <ThemedText style={styles.bookingDateText}>
                      {t('booking:card.dateAtTime', { date: formatDate(booking.bookingDate), time: formatTime(booking.bookingDate) })}
                    </ThemedText>
                  </View>
                </View>
                <View style={styles.bookingRight}>
                  <ThemedText type="defaultSemiBold" style={styles.bookingPrice}>
                    {formatPrice(booking.price)}
                  </ThemedText>
                  <View style={[styles.confirmedBadge, { backgroundColor: getStatusBackgroundColor(booking.status) }]}>
                    <ThemedText style={[styles.confirmedText, { color: getStatusColor(booking.status) }]}>
                      {getStatusLabel(booking.status)}
                    </ThemedText>
                  </View>
              </View>
            </View>
          </ThemedView>
          </TouchableOpacity>
          ))
        )}

        {/* Completion is a work status, not confirmation of payment. */}
        <SectionHeader title={t('business.history.title')} theme={theme} />
        <SegmentedToggle
          options={[
            { value: 'completed', label: t('business.history.completed', { count: completedBookings.length }) },
            { value: 'cancelled', label: t('business.history.cancelled', { count: cancelledBookings.length }) },
          ]}
          value={historyFilter}
          onChange={value => setHistoryFilter(value === 'cancelled' ? 'cancelled' : 'completed')}
        />
        {historyBookings.length === 0 && error ? null : historyBookings.length === 0 ? (
          <ThemedView style={styles.emptyCard}>
            <ThemedText style={styles.emptyText}>{t(historyFilter === 'completed' ? 'business.noCompleted' : 'business.history.noCancelled')}</ThemedText>
          </ThemedView>
        ) : (
          <ThemedView
            style={styles.earningsCard}
            lightColor={theme.background}
            darkColor="#1c1c1e"
          >
            {historyBookings.map((booking, index) => (
              <TouchableOpacity
                key={booking.id}
                activeOpacity={0.7}
                accessibilityRole="button"
                onPress={() => router.push(`/booking/${booking.id}?role=provider`)}
              >
                <View style={styles.earningRow}>
                  <View style={{ flex: 1 }}>
                    <ThemedText type="defaultSemiBold">{booking.serviceName}</ThemedText>
                    <ProfileName style={styles.earningClient} userId={booking.requesterId} name={booking.requesterName} />
                  </View>
                  <View style={styles.earningRight}>
                    {historyFilter === 'completed' ? (
                      <ThemedText type="defaultSemiBold" style={styles.earningAmount}>{formatPrice(booking.price)}</ThemedText>
                    ) : (
                      <ThemedText type="defaultSemiBold" style={{ color: getStatusColor(booking.status) }}>{getStatusLabel(booking.status)}</ThemedText>
                    )}
                    <ThemedText style={styles.earningDate}>{formatDate(booking.bookingDate)}</ThemedText>
                  </View>
                </View>
                {index < historyBookings.length - 1 && <View style={styles.divider} />}
              </TouchableOpacity>
            ))}
          </ThemedView>
        )}

        {/* ── Quick Actions ──────────────────────────────── */}
        <SectionHeader title={t('business.manage')} theme={theme} />
        <View style={styles.quickActionsGrid}>
          <QuickActionCard
            icon="images-outline"
            label={t('business.quickActions.portfolio')}
            onPress={() => router.push({
              pathname: '/provider/registration',
              params: { editMode: 'true', providerId: user?.uid ?? '', section: 'portfolio' },
            })}
            theme={theme}
            colorScheme={colorScheme}
          />
          <QuickActionCard
            icon="pricetags-outline"
            label={t('business.quickActions.servicesPricing')}
            onPress={() => router.push({
              pathname: '/provider/registration',
              params: { editMode: 'true', providerId: user?.uid ?? '', section: 'services' },
            })}
            theme={theme}
            colorScheme={colorScheme}
          />
          <QuickActionCard
            icon="star-outline"
            label={t('business.quickActions.reviews')}
            onPress={() => {
              if (user?.uid) router.push({ pathname: '/provider/reviews', params: { id: user.uid } });
            }}
            theme={theme}
            colorScheme={colorScheme}
          />
          <QuickActionCard
            icon="person-outline"
            label={t('business.quickActions.publicProfile')}
            onPress={() => router.push({
              pathname: '/provider/preview',
              params: { id: user?.uid ?? '' },
            })}
            theme={theme}
            colorScheme={colorScheme}
          />
        </View>

        {/* Bottom spacing for tab bar */}
        <View style={{ height: 32 }} />
      </ScrollView>

      {/* ── Toast notifications ──────────────────────── */}
      <Toast
        visible={toast.visible}
        message={toast.message}
        type={toast.type}
        onDismiss={hideToast}
      />
    </SafeAreaView>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function MetricCard({
  icon,
  label,
  value,
  theme,
  colorScheme,
}: {
  icon: string;
  label: string;
  value: string;
  theme: any;
  colorScheme: string | null | undefined;
}) {
  return (
    <View
      style={[
        metricStyles.card,
        { backgroundColor: colorScheme === 'dark' ? '#1c1c1e' : theme.background },
      ]}
    >
      <Ionicons name={icon as any} size={22} color="#0A58A5" style={metricStyles.icon} />
      <ThemedText type="defaultSemiBold" style={metricStyles.value}>
        {value}
      </ThemedText>
      <ThemedText style={metricStyles.label}>{label}</ThemedText>
    </View>
  );
}

const metricStyles = StyleSheet.create({
  card: {
    width: '48%',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  icon: { marginBottom: 8 },
  value: { fontSize: 18, marginBottom: 2 },
  label: { fontSize: 13, opacity: 0.6 },
});

function SectionHeader({
  title,
  count,
  theme,
}: {
  title: string;
  count?: number;
  theme: any;
}) {
  return (
    <View style={sectionHeaderStyles.row}>
      <ThemedText type="subtitle" style={sectionHeaderStyles.title}>
        {title}
      </ThemedText>
      {count !== undefined && (
        <View style={sectionHeaderStyles.badge}>
          <ThemedText style={sectionHeaderStyles.badgeText}>{count}</ThemedText>
        </View>
      )}
    </View>
  );
}

const sectionHeaderStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 12,
  },
  title: { flex: 1 },
  badge: {
    backgroundColor: '#0A58A5',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 2,
    minWidth: 26,
    alignItems: 'center',
  },
  badgeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
});

function QuickActionCard({
  icon,
  label,
  onPress,
  theme,
  colorScheme,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  theme: any;
  colorScheme: string | null | undefined;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        quickActionStyles.card,
        { backgroundColor: colorScheme === 'dark' ? '#1c1c1e' : theme.background },
      ]}
    >
      <Ionicons name={icon as any} size={26} color="#0A58A5" style={quickActionStyles.icon} />
      <ThemedText style={quickActionStyles.label}>{label}</ThemedText>
    </TouchableOpacity>
  );
}

const quickActionStyles = StyleSheet.create({
  card: {
    width: '48%',
    borderRadius: 12,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 90,
  },
  icon: { marginBottom: 8 },
  label: { fontSize: 14, textAlign: 'center' },
});

// ─── Styles ──────────────────────────────────────────────────────────────────

function createStyles(theme: any, colorScheme: ReturnType<typeof Appearance.getColorScheme>) {
  const cardBorder = colorScheme === 'dark' ? '#333' : '#e0e0e0';

  return StyleSheet.create({
    container: {
      flex: 1,
    },
    scrollContent: {
      padding: 16,
    },
    titleRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 12,
      marginBottom: 4,
    },
    title: {
      fontSize: 28,
    },
    syncBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      padding: 12,
      marginTop: 12,
      borderRadius: 10,
      backgroundColor: '#FDECEA',
    },
    syncText: { flex: 1, color: '#9C2F22' },
    retryText: { color: '#0A58A5', fontWeight: '700' },

    // ── Activation (non-provider) ──
    activationContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 32,
    },
    activationTitle: {
      textAlign: 'center',
      marginBottom: 12,
    },
    activationSubtitle: {
      textAlign: 'center',
      opacity: 0.6,
      marginBottom: 24,
      lineHeight: 22,
    },
    activationButton: {
      paddingHorizontal: 32,
    },

    // ── Metric grid ──
    metricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      marginTop: 16,
    },

    // ── Request cards ──
    requestCard: {
      borderRadius: 12,
      padding: 16,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: cardBorder,
    },
    requestHeader: {
      marginBottom: 8,
    },
    requestClient: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    avatarPlaceholder: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: '#0A58A5',
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 10,
    },
    requestService: {
      fontSize: 13,
      opacity: 0.6,
    },
    timeAgo: {
      fontSize: 12,
      opacity: 0.5,
    },
    requestMessage: {
      fontSize: 14,
      fontStyle: 'italic',
      opacity: 0.7,
      marginBottom: 10,
    },
    requestMeta: {
      marginBottom: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    requestDateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    requestDateText: {
      fontSize: 13,
      opacity: 0.6,
    },
    requestPrice: {
      fontSize: 14,
      fontWeight: '600',
      color: '#0A58A5',
    },
    requestActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    declineButton: {
      borderWidth: 1,
      borderColor: cardBorder,
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 20,
    },
    declineText: {
      fontSize: 14,
      fontWeight: '500',
    },
    acceptButton: {
      backgroundColor: '#0A58A5',
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 20,
    },
    acceptText: {
      color: '#fff',
      fontSize: 14,
      fontWeight: '600',
    },

    // ── Booking cards ──
    bookingCard: {
      borderRadius: 12,
      padding: 16,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: cardBorder,
    },
    bookingRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    bookingService: {
      fontSize: 13,
      opacity: 0.6,
      marginTop: 2,
    },
    bookingDateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 6,
    },
    bookingDateText: {
      fontSize: 13,
      opacity: 0.6,
    },
    bookingRight: {
      alignItems: 'flex-end',
    },
    bookingPrice: {
      fontSize: 14,
      color: '#0A58A5',
    },
    confirmedBadge: {
      backgroundColor: '#e6f4ea',
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
      marginTop: 6,
    },
    confirmedText: {
      color: '#1a7f37',
      fontSize: 12,
      fontWeight: '600',
    },

    // ── Earnings ──
    earningsCard: {
      borderRadius: 12,
      padding: 16,
      borderWidth: 1,
      borderColor: cardBorder,
    },
    earningRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 10,
    },
    earningClient: {
      fontSize: 13,
      opacity: 0.5,
      marginTop: 2,
    },
    earningRight: {
      alignItems: 'flex-end',
    },
    earningAmount: {
      fontSize: 14,
      color: '#1a7f37',
    },
    earningDate: {
      fontSize: 12,
      opacity: 0.5,
      marginTop: 2,
    },
    divider: {
      height: 0.5,
      backgroundColor: colorScheme === 'dark' ? '#444' : '#E0E0E0',
    },

    // ── Quick actions ──
    quickActionsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
    },

    // ── Empty state ──
    emptyCard: {
      borderRadius: 12,
      padding: 24,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: cardBorder,
    },
    emptyText: {
      opacity: 0.5,
    },
  });
}
