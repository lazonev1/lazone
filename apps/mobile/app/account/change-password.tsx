import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import { Redirect, Stack, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@lazone/ui';
import { auth } from '@/backend/main/src/config/firebase';
import { changeAccountPassword, passwordChangeErrorKey, passwordChangeInputError, type PasswordChangeErrorKey, type PolicyViolation } from '@/backend/main/src/services/passwordChangeService';
import { useAuth } from '@/contexts/auth';
import PasswordRecoveryScreen from '@/components/auth/PasswordRecoveryScreen';

export default function ChangePasswordScreen() {
  const { user, identities } = useAuth();
  if (!user) return <Redirect href="/(auth)/login" />;
  // A different account always gets a fresh form, never the previous draft.
  return <PasswordChangeForm key={user.uid} user={user} identities={identities} />;
}

export function PasswordChangeForm({ user, identities }: Pick<ReturnType<typeof useAuth>, 'user' | 'identities'>) {
  const { t } = useTranslation(['account', 'auth']);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const dark = useColorScheme() === 'dark';
  const palette = dark
    ? { background: '#151718', text: '#ECEDEE', field: '#242628', border: '#86929E', link: '#9BCBFF', error: '#FFB4AB' }
    : { background: '#F4F6F8', text: '#11181C', field: '#FFFFFF', border: '#687580', link: '#0A58A5', error: '#A82020' };
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [shown, setShown] = useState(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [error, setError] = useState<PasswordChangeErrorKey | null>(null);
  const [violations, setViolations] = useState<PolicyViolation[]>([]);
  const busy = useRef(false);
  const mounted = useRef(true);
  const nextInput = useRef<TextInput>(null);
  const confirmationInput = useRef<TextInput>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const submit = async () => {
    if (busy.current || !user) return;
    const inputError = passwordChangeInputError(current, next, confirmation);
    setError(inputError); setViolations([]);
    if (inputError) return;
    const uid = user.uid;
    const active = () => mounted.current && auth.currentUser?.uid === uid;
    busy.current = true; setPending(true);
    Keyboard.dismiss();
    try {
      await changeAccountPassword(auth, current, next, confirmation);
      if (active()) {
        setCurrent(''); setNext(''); setConfirmation(''); setShown(false); setDone(true);
      }
    } catch (failure) {
      if (active()) {
        setError(passwordChangeErrorKey(failure));
        setViolations((failure as { violations?: PolicyViolation[] }).violations ?? []);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  };

  const supported = identities?.methods.includes('password');
  const fieldStyle = [styles.input, { color: palette.text, backgroundColor: palette.field, borderColor: palette.border }];
  const clearError = () => { setError(null); setViolations([]); };
  if (recovering) return <>
    <Stack.Screen options={{ title: t('auth:recovery.title') }} />
    <PasswordRecoveryScreen initialEmail={identities?.email ?? ''} onBack={() => setRecovering(false)} backLabel={t('passwordChange.back')} showPhoneHint={false} embedded tone={dark ? 'dark' : 'light'} />
  </>;
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: palette.background }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Stack.Screen options={{ title: t('passwordChange.title') }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets={false}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>{t(done ? 'passwordChange.successTitle' : 'passwordChange.title')}</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: palette.text }]}>
          {t(done ? 'passwordChange.success' : !supported ? 'passwordChange.unsupported' : 'passwordChange.description')}
        </Text>
        {done ? <Button label={t('passwordChange.done')} onPress={() => router.back()} /> : !supported ? (
          <Button label={t('info.signInMethods')} onPress={() => router.replace('/account/login-methods')} />
        ) : <>
          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.text }]}>{t('passwordChange.current')}</Text>
            <TextInput accessibilityLabel={t('passwordChange.current')} style={fieldStyle} value={current} onChangeText={value => { setCurrent(value); clearError(); }} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password" editable={!pending} returnKeyType="next" onSubmitEditing={() => nextInput.current?.focus()} />
          </View>
          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.text }]}>{t('passwordChange.new')}</Text>
            <TextInput ref={nextInput} accessibilityLabel={t('passwordChange.new')} style={fieldStyle} value={next} onChangeText={value => { setNext(value); clearError(); }} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" editable={!pending} returnKeyType="next" onSubmitEditing={() => confirmationInput.current?.focus()} />
          </View>
          <View style={styles.field}>
            <Text style={[styles.label, { color: palette.text }]}>{t('passwordChange.confirm')}</Text>
            <TextInput ref={confirmationInput} accessibilityLabel={t('passwordChange.confirm')} style={fieldStyle} value={confirmation} onChangeText={value => { setConfirmation(value); clearError(); }} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" editable={!pending} returnKeyType="done" onSubmitEditing={submit} />
          </View>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: shown, disabled: pending }} accessibilityLabel={t('passwordChange.show')} disabled={pending} onPress={() => setShown(value => !value)} style={styles.toggle}>
            <Text style={[styles.label, { color: palette.link }]}>{t(shown ? 'passwordChange.hide' : 'passwordChange.show')}</Text>
          </Pressable>
          {error && <View accessibilityRole="alert" accessibilityLiveRegion="assertive">
            <Text style={[styles.copy, { color: palette.error }]}>{t(`passwordChange.errors.${error}`)}</Text>
            {violations.map(violation => <Text key={violation.key} style={[styles.copy, { color: palette.error }]}>{t(`passwordChange.policy.${violation.key}`, { count: violation.count })}</Text>)}
          </View>}
          <Button label={t(pending ? 'passwordChange.saving' : 'passwordChange.save')} onPress={submit} loading={pending} disabled={pending} />
          <Pressable accessibilityRole="button" disabled={pending} accessibilityState={{ disabled: pending }} onPress={() => { setCurrent(''); setNext(''); setConfirmation(''); setShown(false); clearError(); setRecovering(true); }} style={styles.toggle}>
            <Text style={[styles.copy, { color: palette.link }]}>{t('passwordChange.forgot')}</Text>
          </Pressable>
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 24, gap: 16, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '600', lineHeight: 32 },
  copy: { fontSize: 16, lineHeight: 24 },
  field: { gap: 8 },
  label: { fontSize: 16, lineHeight: 24 },
  input: { minHeight: 52, padding: 14, borderRadius: 12, borderWidth: 1, fontSize: 16 },
  toggle: { minHeight: 48, justifyContent: 'center' },
});
