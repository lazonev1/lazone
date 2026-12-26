import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, findNodeHandle, Keyboard, KeyboardAvoidingView, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, useWindowDimensions, View,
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
  footer?: React.ReactNode;
  dismissible?: boolean;
};

export function BottomPopup({ visible, onClose, title, children, footer, dismissible = true }: Props) {
  const scheme = useColorScheme();
  const theme = scheme === 'dark' ? Colors.dark : Colors.light;
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation('common');
  const heading = useRef<Text>(null);
  const body = useRef<ScrollView>(null);
  const focusFrame = useRef<number | null>(null);
  const scrollOffset = useRef(0);
  const focusMeasurement = useRef(0);
  // Prefer no motion until the system preference has been resolved.
  const [reduceMotion, setReduceMotion] = useState(true);
  const [headerHeight, setHeaderHeight] = useState(64);
  const [contentHeight, setContentHeight] = useState(height);
  const [footerHeight, setFooterHeight] = useState(0);
  const hasFooter = Boolean(footer);
  const close = () => { if (dismissible) onClose(); };

  const revealFocusedInput = useCallback(() => {
    if (!visible || !Keyboard.isVisible()) return;
    const measurement = ++focusMeasurement.current;
    if (focusFrame.current != null) cancelAnimationFrame(focusFrame.current);
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = null;
      const input = TextInput.State.currentlyFocusedInput();
      const scroller = body.current;
      if (!input || !scroller) return;
      // Measure the actual body, not the whole screen: the fixed header/footer
      // and keyboard can each reduce the area available to the focused field.
      scroller.getNativeScrollRef()?.measureInWindow((_x: number, top: number, _width: number, viewportHeight: number) => {
        if (viewportHeight <= 0 || measurement !== focusMeasurement.current) return;
        input.measureInWindow((_inputX, inputTop, _inputWidth, inputHeight) => {
          if (measurement !== focusMeasurement.current || TextInput.State.currentlyFocusedInput() !== input) return;
          const bottom = top + viewportHeight - 16;
          const delta = inputTop + inputHeight > bottom
            ? inputTop + inputHeight - bottom
            : inputTop < top + 16 ? inputTop - top - 16 : 0;
          if (delta !== 0) scroller.scrollTo({ y: Math.max(0, scrollOffset.current + delta), animated: !reduceMotion });
        });
      });
    });
  }, [visible, reduceMotion]);

  const cancelPendingFocus = useCallback(() => {
    focusMeasurement.current++;
    if (focusFrame.current != null) cancelAnimationFrame(focusFrame.current);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const subscription = Keyboard.addListener('keyboardDidShow', revealFocusedInput);
    return () => {
      subscription.remove();
      cancelPendingFocus();
    };
  }, [visible, revealFocusedInput, cancelPendingFocus]);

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
    <Modal transparent visible={visible} animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close} onShow={focusHeading}>
      <KeyboardAvoidingView style={[styles.container, { paddingTop: insets.top + 16 }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.overlay} onPress={close} accessible={false} importantForAccessibility="no" />
        <View
          style={[styles.popup, {
            maxHeight: Math.max(1, height - insets.top - 16),
            height: Math.min(Math.max(1, height - insets.top - 16), contentHeight + headerHeight + (hasFooter ? footerHeight : 0) + Math.max(insets.bottom, 16)),
            paddingBottom: Math.max(insets.bottom, 16),
            backgroundColor: scheme === 'dark' ? '#1c1c1e' : theme.background,
          }]}
          accessibilityViewIsModal
          onAccessibilityEscape={close}
        >
          <View style={styles.header} onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>
            <Text ref={heading} accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('sheet.close')} accessibilityState={{ disabled: !dismissible }} disabled={!dismissible} onPress={close} style={styles.close}>
              <Ionicons name="close" size={24} color={theme.text} accessible={false} />
            </Pressable>
          </View>
          <ScrollView
            ref={body}
            style={styles.body}
            onLayout={revealFocusedInput}
            // TextInput focus bubbles here even when the keyboard stays open
            // and neither its visibility nor the body's layout changes.
            onFocus={revealFocusedInput}
            onContentSizeChange={(_width, contentSize) => setContentHeight(contentSize)}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={false}
            testID="account-sheet-body"
            onScroll={event => {
              scrollOffset.current = event.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={16}
          >
            {children}
          </ScrollView>
          {footer && (
            <View style={styles.footer} onLayout={event => setFooterHeight(event.nativeEvent.layout.height)} testID="account-sheet-footer">
              {footer}
            </View>
          )}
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
  footer: { flexShrink: 0, paddingTop: 12 },
});
