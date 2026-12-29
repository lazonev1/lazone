import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { ThemedText, type ThemedTextProps } from '@/components/ThemedText';
import VerifiedBadge from '@/components/verification/VerifiedBadge';

type Props = Omit<ThemedTextProps, 'children'> & {
  /** The account the name belongs to. */
  userId?: string;
  name: string;
  containerStyle?: StyleProp<ViewStyle>;
};

/**
 * A person's name with their verification badge. Use it wherever a profile's
 * name is shown, so the badge follows the profile everywhere.
 */
export default function ProfileName({ userId, name, containerStyle, style, ...text }: Props) {
  return (
    <View style={[styles.row, containerStyle]}>
      <ThemedText {...text} style={[style, styles.name]}>{name}</ThemedText>
      <VerifiedBadge providerId={userId} compact />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
});
