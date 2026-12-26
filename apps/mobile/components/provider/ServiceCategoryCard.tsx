import { View, Image, StyleSheet, Pressable, useColorScheme, type ImageSourcePropType } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { ThemedText } from '@/components/ThemedText';
import { Colors } from '@/constants/Colors';
import type { CategoryIconName } from '@/constants/categories';

type Props = {
  id: string;           // Category ID for URL routing
  name: string;         // Display name
  icon?: CategoryIconName;
  image?: ImageSourcePropType;
};

export default function ServiceCategoryCard({ id, name, icon, image }: Props) {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const dark = colorScheme === 'dark';
  const styles = createStyles(theme, dark);

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={() => router.push(`/explore/${id}`)}
    >
      {image ? (
        <Image source={image} style={styles.image} accessible={false} />
      ) : (
        <View style={styles.imagePlaceholder}>
          <Ionicons name={icon ?? 'grid-outline'} size={28} color={dark ? '#9BCBFF' : '#0A58A5'} accessible={false} />
        </View>
      )}
      <ThemedText type="defaultSemiBold" style={styles.label}>
        {name}
      </ThemedText>
    </Pressable>
  );
}

function createStyles(theme: typeof Colors.light, dark: boolean) {
  return StyleSheet.create({
    card: {
      width: 100,
      alignItems: 'center',
      marginRight: 12,
      backgroundColor: dark ? '#1c1c1e' : theme.background,
      borderRadius: 12,
      padding: 10,
      borderWidth: 1,
      borderColor: dark ? '#343C45' : '#E3EAF2',
      minHeight: 112,
    },
    pressed: { backgroundColor: dark ? '#253449' : '#EAF2FC' },
    image: {
      width: 60,
      height: 60,
      borderRadius: 8,
      resizeMode: 'cover',
      marginBottom: 6,
    },
    imagePlaceholder: {
      width: 60,
      height: 60,
      borderRadius: 16,
      backgroundColor: dark ? '#20364F' : '#EDF4FC',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
    },
    label: {
      textAlign: 'center',
      fontSize: 14,
      lineHeight: 20,
      color: theme.text,
    },
  });
}
