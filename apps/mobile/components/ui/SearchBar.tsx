import { useRef } from 'react';
import { TextInput, StyleSheet, View, Pressable, useColorScheme, type StyleProp, type ViewStyle } from 'react-native';
import { Colors } from '@/constants/Colors';
import { ThemedText } from '@/components/ThemedText';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

interface SearchBarProps {
  value?: string;
  onChangeText?: (text: string) => void;
  onSubmit?: () => void;
  showFilterButton?: boolean;
  onFilterPress?: () => void;
  filterButtonText?: string;
  filtersExpanded?: boolean;
  placeholder?: string;
  style?: StyleProp<ViewStyle>;
}

export default function SearchBar({
  value = '',
  onChangeText,
  onSubmit,
  showFilterButton = false,
  onFilterPress,
  filterButtonText,
  filtersExpanded,
  placeholder,
  style,
}: SearchBarProps) {
  const { t } = useTranslation('explore');
  const input = useRef<TextInput>(null);
  filterButtonText = filterButtonText ?? t('search.filters');
  placeholder = placeholder ?? t('searchPlaceholder');
  const colorScheme = useColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const styles = createStyles(theme);

  return (
    <View style={[styles.container, style]}>
      <View style={[styles.inputContainer]}>
        <Ionicons name="search" size={20} color={theme.icon} style={{ marginRight: 8 }} accessible={false} />
        <TextInput
          ref={input}
          accessibilityLabel={placeholder}
          accessibilityRole="search"
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.icon}
          style={styles.input}
          returnKeyType="search"
          onSubmitEditing={onSubmit}
          autoCorrect={false}
          autoCapitalize="none"
        />
        {value.length > 0 && onChangeText && (
          <Pressable
            style={styles.clearButton}
            accessibilityRole="button"
            accessibilityLabel={t('search.clear')}
            onPress={() => { onChangeText(''); input.current?.focus(); }}
          >
            <Ionicons name="close-circle" size={20} color={theme.icon} accessible={false} />
          </Pressable>
        )}
      </View>
      {showFilterButton && onFilterPress && (
        <Pressable onPress={onFilterPress} style={styles.filterButton} accessibilityRole="button" accessibilityLabel={filterButtonText} accessibilityState={{ expanded: filtersExpanded }}>
          <ThemedText>{filterButtonText}</ThemedText>
        </Pressable>
      )}
    </View>
  );
}

function createStyles(theme: typeof Colors.light) {
    return StyleSheet.create({
        container: {
            flexDirection: 'row',
            alignItems: 'center',
            padding: 16,
          },
          inputContainer: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: 12,
            paddingHorizontal: 12,
            backgroundColor: theme.background,
          },
          input: {
            flex: 1,
            minWidth: 0,
            minHeight: 48,
            paddingVertical: 12,
            borderRadius: 12,
            fontSize: 16,
            color : theme.text,
          },
          
          clearButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
          filterButton: {
            minWidth: 48,
            minHeight: 48,
            maxWidth: 120,
            padding: 12,
            justifyContent: 'center',
            borderRadius: 8,
            backgroundColor: theme.background,
            marginLeft: 8,
          },
    });
  }
