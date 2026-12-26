import { useCallback, useEffect, useRef } from 'react';
import { Keyboard, ScrollView, TextInput, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

export function focusedFieldOffset(
  offset: number, fieldTop: number, fieldHeight: number, viewportTop: number, viewportBottom: number,
): number {
  const margin = 12;
  const top = viewportTop + margin;
  const bottom = viewportBottom - margin;
  if (bottom <= top) return offset;
  // For a tall multiline input, expose its beginning rather than oscillating
  // between the top and bottom on consecutive layout events.
  if (fieldHeight > bottom - top || fieldTop < top) {
    return Math.max(0, offset + fieldTop - top);
  }
  if (fieldTop + fieldHeight > bottom) {
    return Math.max(0, offset + fieldTop + fieldHeight - bottom);
  }
  return offset;
}

export function useBookingFieldVisibility() {
  const scrollRef = useRef<ScrollView>(null);
  const offset = useRef(0);
  const revision = useRef(0);
  const frame = useRef<number | null>(null);

  const invalidateMeasurement = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    return ++revision.current;
  }, []);

  const revealFocusedField = useCallback(() => {
    const request = invalidateMeasurement();
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const input = TextInput.State.currentlyFocusedInput();
      const scroll = scrollRef.current;
      if (!input || !scroll || !Keyboard.isVisible()) return;
      scroll.getNativeScrollRef()?.measureInWindow((_x, y, _width, height) => {
        input.measureInWindow((_inputX, inputY, _inputWidth, inputHeight) => {
          if (request !== revision.current || input !== TextInput.State.currentlyFocusedInput()) return;
          const bottom = Math.min(y + height, Keyboard.metrics()?.screenY ?? y + height);
          const next = focusedFieldOffset(offset.current, inputY, inputHeight, y, bottom);
          if (Math.abs(next - offset.current) > 1) scroll.scrollTo({ y: next, animated: true });
        });
      });
    });
  }, [invalidateMeasurement]);

  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', revealFocusedField);
    return () => {
      subscription.remove();
      invalidateMeasurement();
    };
  }, [invalidateMeasurement, revealFocusedField]);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y;
  }, []);

  return { scrollRef, revealFocusedField, onScroll };
}
