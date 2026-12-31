import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function load(path, mocks) {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  runInNewContext(`(function(require, exports) { ${outputText}\n})`)(name => {
    if (name in mocks) return mocks[name];
    if (name.endsWith('.png')) return 1;
    return require(name);
  }, exports);
  return exports;
}
function hooks() {
  let cursor = 0;
  let slots = [];
  let effects = [];
  return {
    useState(value) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = value;
      return [slots[index], next => { slots[index] = next; }];
    },
    useRef(value) {
      const index = cursor++;
      return slots[index] ??= { current: value };
    },
    useEffect(effect) { effects.push(effect); },
    render(component) { cursor = 0; return component(); },
    mount() { const cleanup = effects.map(effect => effect()); effects = []; return () => cleanup.forEach(fn => fn?.()); },
    reset() { cursor = 0; slots = []; effects = []; },
  };
}
const elements = tree => !tree || typeof tree !== 'object' ? []
  : [tree, ...[tree.props?.children].flat(Infinity).flatMap(elements)];
const native = {
  View: 'View', SafeAreaView: 'SafeAreaView', ScrollView: 'ScrollView', Image: 'Image',
  Pressable: 'Pressable', TouchableOpacity: 'TouchableOpacity', ActivityIndicator: 'ActivityIndicator', Switch: 'Switch',
  StyleSheet: { create: value => value, hairlineWidth: 0.5 },
  Appearance: { getColorScheme: () => 'light' },
};
const translations = { useTranslation: () => ({ t: key => key }) };
const theme = { text: '#11181C', background: '#fff', tint: '#0A58A5', icon: '#687076' };
let profile = { firstName: 'Test', lastName: 'Account', role: 'requester', avatar: 'https://example.test/avatar.png' };
let user = { uid: 'test' };
let profileLoading = false;
const navigations = [];
const router = { push: route => navigations.push(route), replace: route => navigations.push(route) };
const accountHooks = hooks();
const { default: Account } = load('app/(tabs)/account.tsx', {
  react: accountHooks,
  'react-native': native,
  'expo-router': { useRouter: () => router },
  'react-i18next': translations,
  '@expo/vector-icons': { Ionicons: 'Icon' },
  '@lazone/ui': { Button: 'Button' },
  '@/components/ThemedText': { ThemedText: 'Text' },
  '@/components/ProfileName': { __esModule: true, default: 'ProfileName' },
  '@/components/ProfilePicture': { __esModule: true, default: 'ProfilePicture' },
  '@/components/ThemedView': { ThemedView: 'View' },
  '@/constants/Colors': { Colors: { light: theme, dark: theme } },
  '@/constants/account': { getProfileMenuItems: () => ({ general: 'general', settings: 'settings', support: 'support' }) },
  '@/components/ui/MenuSection': { MenuSection: 'MenuSection' },
  '@/components/account/LogoutButton': { __esModule: true, default: 'LogoutButton' },
  '@/components/auth/LoginPrompt': { LoginPrompt: 'LoginPrompt' },
  '@/utils/phone': { formatPhoneNumber: value => value ?? '' },
  '@/contexts/auth': { useAuth: () => ({ user, userProfile: profile, identities: {}, profileLoading }) },
});
for (const role of ['requester', 'provider', 'both']) {
  profile = { ...profile, role };
  accountHooks.reset();
  const tree = accountHooks.render(Account);
  const nodes = elements(tree);
  const card = nodes.find(node => node.props.testID === 'account-become-provider');
  const sections = nodes.filter(node => node.type === 'MenuSection');
  assert.ok(nodes.find(node => node.type === 'ScrollView').props.contentContainerStyle, 'padding must scroll with content so the footer clears the tab bar');
  assert.equal(nodes.filter(node => node.type === 'LogoutButton').length, 1);
  assert.ok(nodes.findIndex(node => node.type === 'LogoutButton') > nodes.indexOf(sections.at(-1)));
  if (role === 'requester') {
    assert.ok(card, 'requesters can discover provider onboarding');
    assert.ok(nodes.indexOf(card) < nodes.indexOf(sections[0]), 'provider card must precede every menu section');
    assert.equal(card.props.accessibilityRole, 'button');
    assert.ok(card.props.style.minHeight >= 48);
    card.props.onPress();
    assert.equal(navigations.pop(), '/provider/registration');
  } else assert.equal(card, undefined, 'existing providers do not see onboarding');
}
profile = null;
accountHooks.reset();
assert.ok(elements(accountHooks.render(Account)).some(node => node.type === 'LogoutButton'), 'profile errors must not trap the account');
profileLoading = true;
assert.ok(elements(accountHooks.render(Account)).some(node => node.type === 'ActivityIndicator'));
user = null;
assert.equal(accountHooks.render(Account).type, 'LoginPrompt');
assert.doesNotMatch(readFileSync(new URL('../app/account/info.tsx', import.meta.url), 'utf8'), /handleLogout|styles\.logout|<LogoutButton/);

const logoutHooks = hooks();
const alerts = [];
let logoutCalls = 0;
let resolveLogout;
let rejectLogout;
const { default: Logout } = load('components/account/LogoutButton.tsx', {
  react: logoutHooks,
  'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
  'react-i18next': translations,
  'expo-router': { useRouter: () => router },
  '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/components/ThemedText': { ThemedText: 'Text' },
  '@/components/ProfileName': { __esModule: true, default: 'ProfileName' },
  '@/components/ProfilePicture': { __esModule: true, default: 'ProfilePicture' },
  '@/hooks/useThemeColor': { useThemeColor: () => theme.text },
  '@/contexts/auth': { useAuth: () => ({ logout: () => {
    logoutCalls++;
    return new Promise((resolve, reject) => { resolveLogout = resolve; rejectLogout = reject; });
  } }) },
});
const renderLogout = () => elements(logoutHooks.render(Logout)).find(node => node.type === 'Pressable');
let button = renderLogout();
const unmount = logoutHooks.mount();
assert.equal(button.props.accessibilityRole, 'button');
assert.ok(button.props.style({ pressed: false })[0].minHeight >= 48);
button.props.onPress();
button.props.onPress();
assert.equal(alerts.length, 1, 'repeated taps must not stack confirmation dialogs');
assert.equal(logoutCalls, 0, 'opening confirmation must not log out');
alerts.pop()[2][0].onPress();
button.props.onPress();
alerts.pop()[3].onDismiss();
button.props.onPress();
let confirmation = alerts.pop();
const signingOut = confirmation[2][1].onPress();
confirmation[2][1].onPress();
assert.equal(logoutCalls, 1, 'confirmation is single-flight');
button = renderLogout();
assert.equal(button.props.disabled, true);
assert.equal(button.props.accessibilityState.busy, true);
button.props.onPress();
assert.equal(alerts.length, 0);
assert.equal(navigations.length, 0, 'do not navigate before sign-out succeeds');
rejectLogout(new Error('offline'));
await signingOut;
assert.equal(alerts.pop()[0], 'info.logoutFailedTitle');
assert.equal(navigations.length, 0, 'a failed sign-out leaves the current screen available');
button = renderLogout();
assert.equal(button.props.disabled, false);
button.props.onPress();
confirmation = alerts.pop();
const retry = confirmation[2][1].onPress();
resolveLogout();
await retry;
assert.equal(navigations.pop(), '/(tabs)');
assert.equal(logoutCalls, 2);
unmount();
console.log('Account actions passed: requester/provider placement, guest/loading/error states, onboarding route, one logout location, confirmation cancel/dismiss, duplicate-tap guards, pending accessibility, failed logout/retry and success navigation.');
