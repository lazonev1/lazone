import { useState } from 'react';
import { View, StyleSheet, Alert, ActivityIndicator, Appearance } from 'react-native';
import { BottomPopup } from './BottomPopup';
import EditableField from './EditableField';
import { Button } from '@lazone/ui';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/contexts/auth';
import { useTranslation } from 'react-i18next';

type Props = {
	onClose: () => void;
	initialData: {
		firstName: string;
		lastName: string;
	};
};

// Mounted for one editing session so reopening starts from the current profile,
// while profile refreshes cannot overwrite an unsaved draft mid-session.
export default function EditInfoPopup({ onClose, initialData }: Props) {
	const [firstName, setFirstName] = useState(initialData.firstName);
	const [lastName, setLastName] = useState(initialData.lastName);
	const [saving, setSaving] = useState(false);

	const { updateProfile } = useAuth();
	const { t } = useTranslation(['account', 'common']);
	const colorScheme = Appearance.getColorScheme();
	const theme = colorScheme === 'dark' ? Colors.dark : Colors.light;

	const handleSave = () => {
		if (!firstName.trim() || !lastName.trim()) {
			Alert.alert(t('info.editPopup.missingInfoTitle'), t('info.editPopup.missingInfoMessage'));
			return;
		}

		Alert.alert(
			t('info.editPopup.confirmTitle'),
			t('info.editPopup.confirmMessage'),
			[
				{ text: t('common:actions.cancel'), style: 'cancel' },
				{
					text: t('info.editPopup.update'),
					onPress: async () => {
						setSaving(true);
						try {
							await updateProfile({
								firstName: firstName.trim(),
								lastName: lastName.trim(),
							});
							Alert.alert(t('common:alerts.success'), t('info.editPopup.successMessage'));
							onClose();
						} catch {
							Alert.alert(t('common:alerts.error'), t('info.editPopup.errorMessage'));
						}
						setSaving(false);
					},
				},
			]
		);
	};

	return (
		<BottomPopup
			visible
			dismissible={!saving}
			onClose={onClose}
			title={t('info.editPopup.title')}
			footer={
				<View style={styles.buttonContainer}>
					{saving ? (
						<ActivityIndicator size="large" color={theme.tint} />
					) : (
						<View style={styles.buttonRow}>
							<View style={styles.buttonWrapper}>
								<Button label={t('common:actions.cancel')} onPress={onClose} variant="secondary" />
							</View>
							<View style={styles.buttonWrapper}>
								<Button label={t('common:actions.save')} onPress={handleSave} variant="primary" />
							</View>
						</View>
					)}
				</View>
			}
		>
			<View>
					<EditableField
						label={t('info.editPopup.firstName')}
						value={firstName}
						onChangeText={setFirstName}
						placeholder={t('info.editPopup.firstNamePlaceholder')}
					/>
					<EditableField
						label={t('info.editPopup.lastName')}
						value={lastName}
						onChangeText={setLastName}
						placeholder={t('info.editPopup.lastNamePlaceholder')}
					/>
			</View>
		</BottomPopup>
	);
}

const styles = StyleSheet.create({
	buttonContainer: {
		marginTop: 8,
		marginBottom: 16,
	},
	buttonRow: {
		flexDirection: 'row',
		gap: 12,
	},
	buttonWrapper: {
		flex: 1,
	},
});
