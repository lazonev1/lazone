import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, findNodeHandle, KeyboardAvoidingView, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, useColorScheme, useWindowDimensions, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Colors } from '@/constants/Colors';

type Props = {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
};

export function BottomPopup({ visible, onClose, title, children }: Props) {
  const scheme = useColorScheme();
  const theme = scheme === 'dark' ? Colors.dark : Colors.light;
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation('common');
  const heading = useRef<Text>(null);
  // Prefer no motion until the system preference has been resolved.
  const [reduceMotion, setReduceMotion] = useState(true);
  const [headerHeight, setHeaderHeight] = useState(64);
  const [contentHeight, setContentHeight] = useState(height);

  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      changed = true;
      if (active) setReduceMotion(enabled);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (active && !changed) setReduceMotion(enabled);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);

  const focusHeading = () => {
    const node = findNodeHandle(heading.current);
    if (node != null) AccessibilityInfo.setAccessibilityFocus(node);
  };

  return (
    <Modal transparent visible={visible} animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose} onShow={focusHeading}>
      <KeyboardAvoidingView style={[styles.container, { paddingTop: insets.top + 16 }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.overlay} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <View
          style={[styles.popup, {
            maxHeight: Math.max(1, height - insets.top - 16),
            height: Math.min(Math.max(1, height - insets.top - 16), contentHeight + headerHeight + Math.max(insets.bottom, 16)),
            paddingBottom: Math.max(insets.bottom, 16),
            backgroundColor: scheme === 'dark' ? '#1c1c1e' : theme.background,
          }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.header} onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>
            <Text ref={heading} accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('sheet.close')} onPress={onClose} style={styles.close}>
              <Ionicons name="close" size={24} color={theme.text} accessible={false} />
            </Pressable>
          </View>
          <ScrollView style={styles.body} onContentSizeChange={(_width, contentSize) => setContentHeight(contentSize)} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'flex-end' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  popup: {
    flexShrink: 1, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20,
    shadowColor: '#000', shadowOffset: { width: 0, height: -3 }, shadowOpacity: 0.1, shadowRadius: 5, elevation: 10,
  },
  header: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, flexShrink: 0 },
  title: { fontSize: 18, fontWeight: '600', flex: 1, marginRight: 8 },
  close: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  content: { paddingBottom: 20 },
});
