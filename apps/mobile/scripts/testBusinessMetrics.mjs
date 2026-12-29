import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../app/(tabs)/business.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale,
  JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/provider.json`, import.meta.url), 'utf8')),
]));
let language = 'en';
let role = 'both';
let loading = false;
let error = null;
let completed = [];
const navigation = [];
const translate = key => key.replace(/^provider:/, '').split('.').reduce((value, part) => value?.[part], resources[language]) ?? key;
const exports = {};
const native = Object.fromEntries(['View', 'SafeAreaView', 'ScrollView', 'TouchableOpacity', 'RefreshControl', 'ActivityIndicator'].map(name => [name, name]));
Object.assign(native, { StyleSheet: { create: value => value }, Appearance: { getColorScheme: () => 'light' }, Alert: {} });
runInNewContext(`(function(require, exports) { ${compiled}\n})`)(name => {
  if (name === 'react-native') return native;
  if (name === 'react') return { useState: initial => [initial, () => {}] };
  if (name === 'expo-router') return { useRouter: () => ({ push: target => navigation.push(target) }) };
  if (name === '@/contexts/auth') return { useAuth: () => ({ user: { uid: 'provider' }, userProfile: { role } }) };
  if (name === '@/hooks/useBookings') return { useProviderBookings: () => ({
    allBookings: completed, completedBookings: completed, incomingRequests: [], upcomingBookings: [],
    isLoading: loading, isRefreshing: false, error, refreshBookings: () => {},
  }) };
  if (name === '@/components/ThemedText') return { ThemedText: 'Text' };
  if (name === '@/components/ProfileName') return { __esModule: true, default: 'ProfileName' };
  if (name === '@/components/ThemedView') return { ThemedView: 'View' };
  if (name === '@/constants/Colors') return { Colors: { light: { text: '#111', background: '#fff' } } };
  if (name === '@expo/vector-icons') return { Ionicons: 'Icon' };
  if (name === '@lazone/ui') return { Button: 'Button' };
  if (name === '@/components/ui/Toast') return { __esModule: true, default: 'Toast' };
  if (name === '@/components/verification/GetVerifiedCard') return { __esModule: true, default: 'GetVerifiedCard' };
  if (name === '@/hooks/useToast') return { useToast: () => ({ toast: {}, showToast: () => {}, hideToast: () => {} }) };
  if (name === '@/components/booking/BookingStatus') return {};
  if (name === 'react-i18next') return { useTranslation: () => ({ t: translate }) };
  if (name === '@/localization') return { __esModule: true, default: { get language() { return language; }, t: translate } };
  return require(name);
}, exports);

function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (typeof tree.type === 'function') return elements(tree.type(tree.props));
  return [tree, ...elements(tree.props?.children)];
}
const text = tree => elements(tree).filter(node => node.type === 'Text').map(node => node.props.children).flat(Infinity).join(' ');
const booking = (id, price) => ({ id, price, serviceName: `Service ${id}`, requesterName: 'Requester', bookingDate: '2026-11-28T12:00:00Z' });

for (language of ['en', 'fr']) {
  const copy = resources[language].business;
  completed = [booking('one', 1500), booking('two', 2500)];
  let tree = exports.default();
  const visible = text(tree);
  assert.ok(visible.includes(copy.metrics.completedValue));
  assert.equal(copy.paymentNotice, undefined, 'the card title replaces the explanatory paragraph');
  assert.ok(!/Payments are not tracked|LaZone ne suit pas les paiements/.test(visible));
  const labelNode = elements(tree).find(node => node.type === 'Text' && node.props.children === copy.metrics.completedValue);
  assert.equal(labelNode.props.style.fontSize, 13, 'preserve develop card-label typography');
  assert.equal(labelNode.props.style.opacity, 0.6);
  const valueNode = elements(tree).find(node => node.type === 'Text' && node.props.children === (4000).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US') + ' CFA');
  assert.equal(valueNode.props.type, 'defaultSemiBold');
  assert.equal(valueNode.props.style.fontSize, 18, 'preserve develop metric-value typography');
  assert.equal(valueNode.props.style.fontFamily, undefined);
  assert.ok(visible.includes(copy.completedBookings));
  assert.ok(visible.includes((4000).toLocaleString(language === 'fr' ? 'fr-FR' : 'en-US') + ' CFA'));
  assert.ok(!/\bEarnings\b|\bRevenus\b|Profile Views|Vues du profil|Avg Rating|Note moyenne/.test(visible));
  assert.equal(elements(tree).filter(node => node.type === 'Icon' && ['document-text-outline', 'checkmark-done-outline'].includes(node.props.name)).length, 2);
  const row = elements(tree).find(node => node.type === 'TouchableOpacity' && text(node).includes('Service one'));
  row.props.onPress();
  assert.equal(navigation.at(-1), '/booking/one?role=provider');
  for (const price of [NaN, Infinity, -1, undefined, '2500', Number.MAX_SAFE_INTEGER]) {
    completed = [booking('one', 1500), booking('bad', price)];
    const invalid = text(exports.default());
    assert.ok(invalid.includes(copy.valueUnavailable), 'invalid records/unsafe totals must not masquerade as valid money');
    assert.ok(!invalid.includes('NaN CFA') && !invalid.includes('Infinity CFA'));
  }
  completed = [];
  tree = exports.default();
  assert.ok(text(tree).includes(copy.noCompleted));
  assert.ok(text(tree).includes('0 CFA'));
  loading = true;
  tree = exports.default();
  assert.ok(elements(tree).some(node => node.type === 'ActivityIndicator'));
  assert.ok(!text(tree).includes(copy.metrics.completedValue), 'loading must not claim a zero total');
  loading = false;
  error = new Error('offline');
  assert.ok(!text(exports.default()).includes(copy.metrics.completedValue), 'failed initial load must not claim a zero total');
  error = null;
  role = 'requester';
  assert.ok(text(exports.default()).includes(copy.startSubtitle));
  role = 'both';
}
assert.deepEqual(Object.keys(resources.en.business.metrics).sort(), Object.keys(resources.fr.business.metrics).sort());
console.log('Business dashboard checks passed: truthful EN/FR metrics, totals, empty/loading/error states, requester copy, and completed-booking navigation.');
