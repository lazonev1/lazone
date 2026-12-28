import { Appearance, Pressable, StyleSheet, View } from "react-native";
import { ThemedText } from "../ThemedText";
import ProfileName from '@/components/ProfileName';
import { Colors } from "@/constants/Colors";
import { Image, type ImageProps } from "expo-image";
import { useTranslation } from 'react-i18next';

type ConversationItemProps = {
    senderId: string;
    sender: string;
    text: string;
    time: string;
    unreadCount?: number;
    avatar?: ImageProps['source'];
    profession?: string;
    isFromOther?: boolean;
    isTyping?: boolean;
    onPress: () => void;
}

export function ConversationItem({
    senderId,
    sender,
    text,
    time,
    unreadCount = 0,
    avatar,
    profession,
    isFromOther = true,
    isTyping = false,
    onPress
}: ConversationItemProps) {
    const { t } = useTranslation('messages');
    const colorScheme = Appearance.getColorScheme()
    const theme = colorScheme === 'dark' ? Colors.dark : Colors.light
    const styles = createStyle(theme, colorScheme)

    return (
        <Pressable
            style={[
                styles.card,
                // unreadCount > 0 && styles.unreadCard
            ]}
            onPress={onPress}
            accessibilityRole="button"
        >
            <View style={styles.leftContainer}>
                <Image
                    source={avatar ?? require('@/assets/images/avatar-placeholder.png')}
                    style={styles.avatar}
                    contentFit="cover"
                    accessible={false}
                />
                <View style={styles.contentContainer}>
                    <View style={styles.header}>
                        <ProfileName
                            type="subtitle"
                            userId={senderId}
                            name={sender}
                            containerStyle={styles.sender}
                            style={styles.senderName}
                        />
                        <ThemedText style={styles.time}>
                            {time}
                        </ThemedText>
                    </View>

                    <View style={styles.messagePreview}>
                        {profession && (
                            <ThemedText style={styles.profession}>
                                {profession} •
                            </ThemedText>
                        )}
                        <ThemedText
                            style={[
                                styles.text,
                                unreadCount > 0 && styles.unreadText
                            ]}
                            numberOfLines={1}
                            ellipsizeMode="tail"
                        >
                            {isTyping ? t('list.typing') : !text.trim() ? t('list.previewUnavailable') : isFromOther ? text : t('list.fromYou', { text })}
                        </ThemedText>
                    </View>
                </View>
            </View>

            {unreadCount > 0 && (
                <View style={styles.unreadBadge}>
                    <ThemedText style={styles.unreadCount}>
                        {unreadCount}
                    </ThemedText>
                </View>
            )}
        </Pressable>
    )
}

function createStyle(theme: typeof Colors.light, colorScheme: string | null | undefined) {
    return StyleSheet.create({
        card: {
            flexDirection: 'row',
            backgroundColor: colorScheme === 'dark' ? '#1C1C1E' : theme.background,
            padding: 16,
            borderBottomWidth: 1,
            borderBottomColor: colorScheme === 'dark' ? '#2C2C2E' : '#E0E0E0',
            alignItems: 'center',
            justifyContent: 'space-between',
            // borderRadius: 8,
            // margin: 4
        },
        unreadCard: {
            backgroundColor: colorScheme === 'dark' ? '#2C2C2E' : '#F8F8F8',
        },
        leftContainer: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
        },
        avatar: {
            width: 56,
            height: 56,
            borderRadius: 28,
            marginRight: 12,
        },
        contentContainer: {
            flex: 1,
            minWidth: 0,
            justifyContent: 'center',
        },
        header: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 4,
        },
        senderName: {
            fontSize: 16,
            fontWeight: '600',
        },
        sender: {
            flex: 1,
            minWidth: 0,
            marginRight: 8,
        },
        time: {
            fontSize: 12,
            color: colorScheme === 'dark' ? '#B9BCC0' : '#61707C',
            flexShrink: 0,
        },
        messagePreview: {
            flexDirection: 'row',
            alignItems: 'center',
        },
        profession: {
            fontSize: 13,
            color: colorScheme === 'dark' ? '#8E8E93' : '#6E6E73',
            marginRight: 4,
        },
        text: {
            fontSize: 14,
            color: colorScheme === 'dark' ? '#8E8E93' : '#6E6E73',
            flex: 1,
        },
        unreadText: {
            color: colorScheme === 'dark' ? '#FFFFFF' : '#000000',
            fontWeight: '500',
        },
        unreadBadge: {
            backgroundColor: '#0A58A5',
            minWidth: 20,
            minHeight: 20,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 6,
            marginLeft: 8,
        },
        unreadCount: {
            color: '#FFFFFF',
            fontSize: 12,
            fontWeight: '600',
        }
    });
}
