import { useEffect, useRef } from 'react';
import { AccessibilityInfo, type LayoutChangeEvent, ScrollView } from 'react-native';

export type ProviderSection = 'about' | 'portfolio' | 'reviews';

/** Content-relative layout coordinates stay valid before and after scrolling. */
export function useProviderSections(providerId: string | undefined) {
  const scrollRef = useRef<ScrollView>(null);
  const layout = useRef({ providerId, tabsHeight: 0, positions: {} as Partial<Record<ProviderSection, number>> });
  const reduceMotion = useRef(true);

  useEffect(() => {
    let active = true;
    let changed = false;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      changed = true;
      if (active) reduceMotion.current = enabled;
    });
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (active && !changed) reduceMotion.current = enabled;
    }).catch(() => {});
    return () => { active = false; listener.remove(); };
  }, []);

  const currentLayout = () => {
    if (layout.current.providerId !== providerId) {
      layout.current = { providerId, tabsHeight: 0, positions: {} };
    }
    return layout.current;
  };
  const onTabsLayout = (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    if (Number.isFinite(height) && height > 0) currentLayout().tabsHeight = height;
  };
  const onSectionLayout = (section: ProviderSection, event: LayoutChangeEvent) => {
    const y = event.nativeEvent.layout.y;
    if (Number.isFinite(y) && y >= 0) currentLayout().positions[section] = y;
  };
  const scrollToSection = (section: ProviderSection) => {
    if (layout.current.providerId !== providerId) return;
    const { positions, tabsHeight } = layout.current;
    const y = positions[section];
    if (y === undefined || tabsHeight <= 0) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - tabsHeight), animated: !reduceMotion.current });
  };
  return { scrollRef, onTabsLayout, onSectionLayout, scrollToSection };
}
