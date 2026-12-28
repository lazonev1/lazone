import { Pressable, StyleSheet, Text, useColorScheme, View, type LayoutChangeEvent } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Colors } from '@/constants/Colors';
import type { ProviderSection } from '@/hooks/useProviderSections';

export function ProviderSectionTabs({ onSelect, onLayout }: {
  onSelect: (section: ProviderSection) => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  const { t } = useTranslation('provider');
  const dark = useColorScheme() === 'dark';
  const theme = dark ? Colors.dark : Colors.light;
  return (
    <View onLayout={onLayout} style={[styles.bar, { backgroundColor: theme.background, borderColor: dark ? '#3A4148' : '#DDE3EA' }]}>
      {(['about', 'portfolio', 'reviews'] as const).map(section => (
        <Pressable key={section} accessibilityRole="button" accessibilityLabel={t(`profile.${section}`)} onPress={() => onSelect(section)} style={({ pressed }) => [styles.button, pressed && { backgroundColor: dark ? '#26364B' : '#EDF4FC' }]}>
          <Text style={[styles.label, { color: dark ? '#9BCBFF' : '#0A58A5' }]}>{t(`profile.${section}`)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1 },
  button: { flex: 1, minWidth: 48, minHeight: 48, paddingHorizontal: 8, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
});
