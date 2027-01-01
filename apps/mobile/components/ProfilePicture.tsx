import { useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

type Props = {
  name: string;
  /** The person's photo. Without one, or if it can't load, initials are shown. */
  uri?: string | null;
  /** Keeps the colour the same everywhere, even if the name changes. */
  userId?: string;
  size: number;
  style?: StyleProp<ViewStyle>;
};

/** All readable under white text (at least 4.5:1). */
export const INITIALS_COLORS = ['#0A58A5', '#8A3FA0', '#B3261E', '#2E6B34', '#8A5000', '#00696E', '#5B4DB0', '#A0305F'];

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => Array.from(word)[0]).join('').toLocaleUpperCase() || '?';
}

export function initialsColor(key: string): string {
  let hash = 0;
  for (const letter of key) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return INITIALS_COLORS[hash % INITIALS_COLORS.length];
}

/** A person's photo or initials. Use it wherever a person is shown. */
export default function ProfilePicture({ name, uri, userId, size, style }: Props) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const round = { width: size, height: size, borderRadius: size / 2 };
  const showPhoto = !!uri && uri !== failedUri;
  // Initials stay behind the photo until it has loaded.
  const photoLoaded = showPhoto && uri === loadedUri;

  return (
    <View
      style={[styles.circle, round, !photoLoaded && { backgroundColor: initialsColor(userId || name) }, style]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {!photoLoaded && (
        <Text style={[styles.initials, { fontSize: size * 0.4 }]} allowFontScaling={false}>{initialsOf(name)}</Text>
      )}
      {showPhoto && (
        <Image
          source={{ uri }}
          style={[StyleSheet.absoluteFill, round]}
          contentFit="cover"
          recyclingKey={uri}
          onLoad={() => setLoadedUri(uri)}
          onError={() => setFailedUri(uri)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: { color: '#FFFFFF', fontWeight: '600' },
});
