import { useEffect, useRef, useCallback } from 'react';
import { AccessibilityInfo, Animated, Pressable, ScrollView, StyleSheet, View, useAnimatedValue, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

export type ToastType = 'success' | 'error' | 'info';

type ToastProps = {
  visible: boolean;
  message: string;
  type?: ToastType;
  duration?: number; // Success/info auto-dismiss only; errors require explicit dismissal.
  onDismiss: () => void;
};

const ICON_MAP: Record<ToastType, { name: keyof typeof Ionicons.glyphMap; color: string }> = {
  success: { name: 'checkmark-circle', color: '#216E39' },
  error: { name: 'alert-circle', color: '#A12622' },
  info: { name: 'information-circle', color: '#0A58A5' },
};

const BG_MAP: Record<ToastType, string> = {
  success: '#EAF5ED',
  error: '#FDEDEC',
  info: '#EAF2FB',
};

export default function Toast({
  visible,
  message,
  type = 'success',
  duration = 5000,
  onDismiss,
}: ToastProps) {
  const translateY = useAnimatedValue(100);
  const opacity = useAnimatedValue(0);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { t } = useTranslation('common');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequence = useRef(0);
  const dismissing = useRef(false);

  const hide = useCallback(() => {
    if (dismissing.current) return;
    dismissing.current = true;
    const current = sequence.current;
    if (timerRef.current) clearTimeout(timerRef.current);
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: 100,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished && current === sequence.current) onDismiss();
    });
  }, [translateY, opacity, onDismiss]);

  useEffect(() => {
    sequence.current += 1;
    dismissing.current = false;
    if (visible) {
      // Slide up + fade in
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          damping: 15,
          stiffness: 150,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();

      AccessibilityInfo.announceForAccessibility(message);
      // Errors must remain available, including long recovery instructions.
      if (type !== 'error') {
        const current = sequence.current;
        const delay = Math.max(5000, Number.isFinite(duration) ? duration : 5000, message.length * 80);
        timerRef.current = setTimeout(() => {
          // Clearing a timer cannot remove a callback already queued to run.
          if (current === sequence.current) hide();
        }, delay);
      }
    }

    return () => {
      sequence.current += 1;
      if (timerRef.current) clearTimeout(timerRef.current);
      translateY.stopAnimation();
      opacity.stopAnimation();
    };
  }, [visible, message, type, duration, hide, translateY, opacity]);

  if (!visible) return null;

  const icon = ICON_MAP[type];

  return (
    <Animated.View
      style={[
        styles.container,
        {
          bottom: insets.bottom + 16,
          transform: [{ translateY }],
          opacity,
          backgroundColor: BG_MAP[type],
          borderLeftColor: icon.color,
        },
      ]}
    >
      <View style={styles.content}>
        <Ionicons name={icon.name} size={20} color={icon.color} accessible={false} />
        <ScrollView style={{ flex: 1, maxHeight: height * 0.35 }}>
          <ThemedText style={styles.message} lightColor="#17212B" darkColor="#17212B">
            {message}
          </ThemedText>
        </ScrollView>
        <Pressable onPress={hide} accessibilityRole="button" accessibilityLabel={t('toast.dismiss')} style={styles.dismiss}>
          <Ionicons name="close" size={22} color="#17212B" accessible={false} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderRadius: 12,
    borderLeftWidth: 4,
    paddingVertical: 14,
    paddingHorizontal: 16,
    // Shadow
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 9999,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dismiss: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  message: {
    marginLeft: 12,
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
  },
});

