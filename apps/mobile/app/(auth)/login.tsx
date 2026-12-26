import React, { useState, useCallback, useEffect } from 'react';
import {
  Image,
  StyleSheet,
  View,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  BackHandler,
} from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutUp,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/auth';
import { useTranslation } from 'react-i18next';
import EditableField from '@/components/account/EditableField';
import { ThemedText } from '@/components/ThemedText';
import CheckBox from '@/components/ui/CheckBox';
import Ionicons from '@expo/vector-icons/Ionicons';
import PasswordRecoveryScreen from '@/components/auth/PasswordRecoveryScreen';
import PhoneVerificationForm, { LinkButton } from '@/components/auth/PhoneVerificationForm';
import { accountAccessErrorKey } from '@/backend/main/src/services/accountAccessErrors';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const TAB_WIDTH = (SCREEN_WIDTH - 48 - 8) / 2;

type AuthMode = 'login' | 'signup';
// Phone and email are equal first choices; neither requires the other.
type AuthMethod = 'choose' | 'phone' | 'email';

export default function LoginScreen() {
  // ── Shared state ──
  const [method, setMethod] = useState<AuthMethod>('choose');
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const router = useRouter();
  const { login, signup, loginWithPhone } = useAuth();

  // The phone form handles its own back presses; recovery has its own handler.
  useEffect(() => {
    if (method !== 'email' || showRecovery) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isLoading) setMethod('choose');
      return true;
    });
    return () => subscription.remove();
  }, [method, showRecovery, isLoading]);
  const { t } = useTranslation(['auth', 'common']);

  // ── Signup-only state ──
  const [fullName, setFullName] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);

  // ── Animated pill indicator ──
  const tabOffset = useSharedValue(0);

  const animatedIndicator = useAnimatedStyle(() => ({
    transform: [{ translateX: tabOffset.value }],
  }));

  const switchMode = useCallback((newMode: AuthMode) => {
    setMode(newMode);
    tabOffset.value = withSpring(newMode === 'login' ? 0 : TAB_WIDTH, {
      damping: 18,
      stiffness: 200,
    });
  }, [tabOffset]);

  // ── Handlers ──
  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert(t('common:alerts.error'), t('login.errors.missingFields'));
      return;
    }
    setIsLoading(true);
    try {
      await login(email.trim(), password);
    } catch (error) {
      Alert.alert(t('login.errors.loginFailedTitle'), t(`accessErrors.${accountAccessErrorKey(error)}`));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignup = async () => {
    if (!termsAgreed) {
      Alert.alert(t('signup.errors.agreementTitle'), t('signup.errors.agreementMessage'));
      return;
    }
    if (!fullName || !email || !password) {
      Alert.alert(t('signup.errors.missingTitle'), t('signup.errors.missingMessage'));
      return;
    }
    setIsLoading(true);
    try {
      await signup(fullName, email.trim(), password);
    } catch (error) {
      Alert.alert(t('signup.errors.signupFailedTitle'), t(`accessErrors.${accountAccessErrorKey(error)}`));
    } finally {
      setIsLoading(false);
    }
  };

  // ── Derived values ──
  const isLogin = mode === 'login';
  const title = isLogin ? t('login.title') : t('signup.title');
  const subtitle = isLogin ? t('login.subtitle') : t('signup.subtitle');

  if (showRecovery) {
    return <PasswordRecoveryScreen initialEmail={email} onBack={(recoveryEmail) => {
      setEmail(recoveryEmail);
      setPassword('');
      setShowRecovery(false);
    }} />;
  }

  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── Logo ── */}
          <View style={styles.logoContainer}>
            <Image
              source={require('../../assets/images/lazone-logo.png')}
              style={styles.logo}
            />
          </View>

          {method === 'choose' && (
            <View style={styles.choiceZone}>
              <ThemedText style={styles.title}>{t('entry.title')}</ThemedText>
              <ThemedText style={styles.subtitle}>{t('entry.subtitle')}</ThemedText>
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.methodButton}
                onPress={() => setMethod('phone')}
                activeOpacity={0.85}
              >
                <Ionicons name="call-outline" size={20} color="#fff" />
                <ThemedText style={styles.primaryButtonText}>{t('entry.continueWithPhone')}</ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.methodButton}
                onPress={() => setMethod('email')}
                activeOpacity={0.85}
              >
                <Ionicons name="mail-outline" size={20} color="#fff" />
                <ThemedText style={styles.primaryButtonText}>{t('entry.continueWithEmail')}</ThemedText>
              </TouchableOpacity>
              <LinkButton label={t('common:actions.back')} color="#fcbd02" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')} />
            </View>
          )}

          {method === 'phone' && (
            <View style={styles.choiceZone}>
              <ThemedText style={styles.title}>{t('phone.title')}</ThemedText>
              <ThemedText style={styles.subtitle}>{t('phone.subtitle')}</ThemedText>
              <PhoneVerificationForm
                submitLabel={t('phone.verify')}
                onVerified={(credential) => loginWithPhone(credential)}
                onBack={() => setMethod('choose')}
              />
              <LinkButton label={t('entry.back')} color="#fcbd02" onPress={() => setMethod('choose')} />
            </View>
          )}

          {method === 'email' && (
            <>
            {/* ── Pill Toggle ── */}
            <View style={styles.toggleContainer}>
              <Animated.View style={[styles.toggleIndicator, animatedIndicator]} />
              <TouchableOpacity
                style={styles.toggleTab}
                onPress={() => switchMode('login')}
                activeOpacity={0.7}
              >
                <ThemedText
                  style={[
                    styles.toggleLabel,
                    isLogin && styles.toggleLabelActive,
                  ]}
                >
                  {t('tabs.login')}
                </ThemedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.toggleTab}
                onPress={() => switchMode('signup')}
                activeOpacity={0.7}
              >
                <ThemedText
                  style={[
                    styles.toggleLabel,
                    !isLogin && styles.toggleLabelActive,
                  ]}
                >
                  {t('tabs.signup')}
                </ThemedText>
              </TouchableOpacity>
            </View>

            {/* ── Title & Subtitle ── */}
            <Animated.View
              key={mode + '-header'}
              entering={FadeInDown.duration(300).delay(50)}
              exiting={FadeOutUp.duration(200)}
              style={styles.headerZone}
            >
              <ThemedText style={styles.title}>{title}</ThemedText>
              <ThemedText style={styles.subtitle}>{subtitle}</ThemedText>
            </Animated.View>

            {/* ── Form ── */}
            <Animated.View
              layout={LinearTransition.springify().damping(18)}
              style={styles.formZone}
            >
              {/* Signup-only: Full Name */}
              {!isLogin && (
                <Animated.View
                  entering={FadeInDown.duration(250).delay(50)}
                  exiting={FadeOutUp.duration(200)}
                >
                  <EditableField
                    placeholder={t('signup.fullName')}
                    value={fullName}
                    onChangeText={setFullName}
                    autoCapitalize="words"
                    returnKeyType="next"
                  />
                </Animated.View>
              )}

              {/* Email */}
              <EditableField
                placeholder={
                  isLogin
                    ? t('login.emailAddress')
                    : t('signup.emailAddress')
                }
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                returnKeyType="next"
              />

              {/* Password with eye toggle */}
              <View style={styles.passwordContainer}>
                <EditableField
                  placeholder={t('login.password')}
                  secureTextEntry={!isPasswordVisible}
                  value={password}
                  onChangeText={setPassword}
                  returnKeyType="done"
                />
                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() => setIsPasswordVisible((v) => !v)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons
                    name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
                    size={22}
                    color="#888"
                  />
                </TouchableOpacity>
              </View>

              {/* Login-only: Password recovery */}
              {isLogin && (
                <Animated.View
                  entering={FadeInDown.duration(250)}
                  exiting={FadeOutUp.duration(200)}
                  style={styles.optionsRow}
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={isLoading}
                    style={styles.recoveryLink}
                    onPress={() => setShowRecovery(true)}
                    activeOpacity={0.7}
                  >
                    <ThemedText style={styles.forgotText}>
                      {t('login.forgotPassword')}
                    </ThemedText>
                  </TouchableOpacity>
                </Animated.View>
              )}

              {/* Signup-only: Terms agreement */}
              {!isLogin && (
                <Animated.View
                  entering={FadeInDown.duration(250).delay(150)}
                  exiting={FadeOutUp.duration(200)}
                  style={styles.termsRow}
                >
                  <CheckBox
                    isChecked={termsAgreed}
                    setChecked={() => setTermsAgreed((v) => !v)}
                  />
                  <ThemedText style={styles.termsText}>
                    {t('signup.agreement')}
                  </ThemedText>
                </Animated.View>
              )}

              {/* Primary CTA */}
              <TouchableOpacity
                style={[styles.primaryButton, isLoading && styles.primaryButtonDisabled]}
                onPress={isLogin ? handleLogin : handleSignup}
                disabled={isLoading}
                activeOpacity={0.85}
              >
                {isLoading ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator color="#fff" size="small" />
                    <ThemedText style={styles.primaryButtonText}>
                      {isLogin
                        ? t('login.loggingIn')
                        : t('signup.signingUp')}
                    </ThemedText>
                  </View>
                ) : (
                  <ThemedText style={styles.primaryButtonText}>
                    {isLogin
                      ? t('login.loginButton')
                      : t('signup.signUpButton')}
                  </ThemedText>
                )}
              </TouchableOpacity>
            </Animated.View>
              <LinkButton label={t('entry.back')} color="#fcbd02" disabled={isLoading} onPress={() => setMethod('choose')} />
            </>
          )}

          {/* ── Bottom Zone ── */}
          <View style={styles.bottomZone}>
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <ThemedText style={styles.dividerText}>{t('or')}</ThemedText>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity
              style={styles.ghostButton}
              onPress={() => router.replace('/(tabs)')}
              activeOpacity={0.7}
            >
              <Ionicons name="compass-outline" size={20} color="#fcbd02" />
              <ThemedText style={styles.ghostButtonText}>
                {t('login.browseFirst')}
              </ThemedText>
            </TouchableOpacity>

            <ThemedText style={styles.motto}>
              {t('motto')}
            </ThemedText>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: {
    flex: 1,
    backgroundColor: '#151718',
    paddingTop: Platform.OS === 'ios' ? 56 : 32,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 40,
  },

  /* Logo */
  logoContainer: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logo: {
    height: 40,
    width: 160,
    resizeMode: 'contain',
  },

  /* Pill Toggle */
  toggleContainer: {
    flexDirection: 'row',
    backgroundColor: '#1e1f20',
    borderRadius: 14,
    padding: 4,
    marginBottom: 28,
    position: 'relative',
    overflow: 'hidden',
  },
  toggleIndicator: {
    position: 'absolute',
    top: 4,
    left: 4,
    width: TAB_WIDTH,
    height: '100%',
    backgroundColor: '#0A58A5',
    borderRadius: 11,
  },
  toggleTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    zIndex: 1,
  },
  toggleLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#888',
  },
  toggleLabelActive: {
    color: '#fff',
  },

  /* Method choice and phone flow */
  choiceZone: {
    gap: 16,
  },
  methodButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 52,
    backgroundColor: '#0A58A5',
    borderRadius: 14,
    paddingVertical: 14,
  },

  /* Header */
  headerZone: {
    marginBottom: 24,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: '#ECEDEE',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 15,
    color: '#aaa',
  },

  /* Form */
  formZone: {
    width: '100%',
  },
  passwordContainer: {
    position: 'relative',
    justifyContent: 'center',
  },
  eyeButton: {
    position: 'absolute',
    right: 14,
    top: 14,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginBottom: 8,
  },
  recoveryLink: { minHeight: 48, justifyContent: 'center' },
  forgotText: {
    fontSize: 13,
    color: '#fcbd02',
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  termsText: {
    fontSize: 13,
    color: '#aaa',
    flexShrink: 1,
  },

  /* Primary CTA */
  primaryButton: {
    width: '100%',
    backgroundColor: '#0A58A5',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  primaryButtonDisabled: {
    opacity: 0.6,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },

  /* Bottom */
  bottomZone: {
    marginTop: 'auto',
    alignItems: 'center',
    paddingTop: 32,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 20,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#2a2b2c',
  },
  dividerText: {
    marginHorizontal: 14,
    fontSize: 13,
    color: '#555',
  },
  ghostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    borderWidth: 1.5,
    borderColor: '#fcbd02',
    borderRadius: 14,
    paddingVertical: 14,
  },
  ghostButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#fcbd02',
  },
  motto: {
    textAlign: 'center',
    fontSize: 12,
    color: '#555',
    marginTop: 20,
    fontStyle: 'italic',
    letterSpacing: 0.3,
  },
});
