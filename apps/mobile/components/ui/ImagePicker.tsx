import { View, StyleSheet, TouchableOpacity, Image, Appearance, Alert } from 'react-native';
import { ThemedText } from '@/components/ThemedText';
import { Colors } from '@/constants/Colors';
import { Ionicons } from '@expo/vector-icons';
import { TextBox } from './TextBox';
import { pickPhoto } from '@/utils/photos';
import { PORTFOLIO_LIMITS } from '@/backend/main/src/services/profilePhotoService';
import type { PortfolioItem } from '@/types/provider';
import { useTranslation } from 'react-i18next';

type Props = {
  images: PortfolioItem[];
  onChange: (images: PortfolioItem[]) => void;
  maxImages?: number;
  allowCaptions?: boolean;
  captionPlaceholder?: string;
};

export function PortfolioImagePicker({
  images,
  onChange,
  maxImages = PORTFOLIO_LIMITS.photos,
  allowCaptions = false,
  captionPlaceholder
}: Props) {
  const { t } = useTranslation('common');
  captionPlaceholder = captionPlaceholder ?? t('media.captionPlaceholder');
  const colorScheme = Appearance.getColorScheme();
  const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;
  const styles = createStyles(theme, colorScheme);

  const pickImage = async () => {
    try {
      const image = await pickPhoto('portfolio');
      if (image) onChange([...images, { id: Date.now().toString(), image }]);
    } catch (error) {
      console.warn('[PortfolioImagePicker] Unable to open the photo:', error);
      Alert.alert(t('media.uploadFailedTitle'), t('media.pickFailed'));
    }
  };

  const removeImage = (id: string) => {
    onChange(images.filter(img => img.id !== id));
  };

  const updateCaption = (id: string, caption: string) => {
    onChange(
      images.map(img => 
        img.id === id ? { ...img, caption } : img
      )
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.imageGrid}>
        {images.map((img) => (
          <View key={img.id} style={styles.imageContainer}>
            <Image source={{ uri: img.image }} style={styles.image} />
            <TouchableOpacity
              style={styles.removeButton}
              onPress={() => removeImage(img.id)}
            >
              <Ionicons name="close-circle" size={24} color="#FF3B30" />
            </TouchableOpacity>
            {allowCaptions && (
              <TextBox
                value={img.caption}
                onChangeText={(text) => updateCaption(img.id, text)}
                placeholder={captionPlaceholder}
                style={styles.caption}
                maxLength={PORTFOLIO_LIMITS.captionLength}
                multiline
              />
            )}
          </View>
        ))}
        
        {images.length < maxImages && (
          <TouchableOpacity
            style={styles.addButton}
            onPress={pickImage}
          >
            <Ionicons name="add" size={32} color={theme.text} />
            <ThemedText style={styles.addText}>{t('media.addPhoto')}</ThemedText>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const createStyles = (
  theme: typeof Colors.light,
  colorScheme: ReturnType<typeof Appearance.getColorScheme>
) => StyleSheet.create({
  container: {
    marginVertical: 8,
  },
  imageGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  imageContainer: {
    width: '48%',
    marginBottom: 16,
  },
  image: {
    width: '100%',
    height: 120,
    borderRadius: 8,
  },
  removeButton: {
    position: 'absolute',
    top: -8,
    right: -8,
    backgroundColor: 'white',
    borderRadius: 12,
  },
  caption: {
    marginTop: 4,
  },
  addButton: {
    width: '48%',
    height: 120,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colorScheme === 'dark' ? '#333' : '#ccc',
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colorScheme === 'dark' ? '#1c1c1e' : theme.background,
  },
  addText: {
    fontSize: 14,
    marginTop: 4,
  },
});
