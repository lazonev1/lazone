import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../hooks/useProvider.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const slots = [];
let cursor = 0;
let effects = [];
let user = { uid: 'viewer-a' };
const requests = [];
const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const react = {
  useState(initial) {
    const index = cursor++;
    if (!(index in slots)) slots[index] = initial;
    return [slots[index], value => { slots[index] = value; }];
  },
  useRef(initial) {
    const index = cursor++;
    return slots[index] ??= { current: initial };
  },
  useCallback(fn, deps) {
    const index = cursor++;
    if (!same(slots[index]?.deps, deps)) slots[index] = { deps, fn };
    return slots[index].fn;
  },
  useEffect(fn, deps) {
    const index = cursor++;
    if (same(slots[index]?.deps, deps)) return;
    effects.push(() => {
      slots[index]?.cleanup?.();
      slots[index] = { deps, cleanup: fn() };
    });
  },
};
const exports = {};
runInNewContext(code, { exports, require: name => ({
  react,
  '@/contexts/auth': { useAuth: () => ({ user }) },
  '@/repositories/providerRepository': {
    getProviderViewModel: id => new Promise((resolve, reject) => requests.push({ id, resolve, reject })),
    createOrUpdateProviderProfile: async () => 'provider-b',
  },
})[name] });
function render(id) {
  cursor = 0;
  const result = exports.useProvider(id);
  const currentEffects = effects;
  effects = [];
  currentEffects.forEach(fn => fn());
  return result;
}
const flush = () => new Promise(resolve => setImmediate(resolve));
assert.equal(render('provider-a').isLoading, true);
assert.equal(requests[0].id, 'provider-a');
assert.equal(render('provider-b').provider, null);
assert.equal(requests[1].id, 'provider-b');
requests[0].resolve({ id: 'provider-a' });
await flush();
assert.equal(render('provider-b').provider, null, 'late route response must not expose another provider');
requests[1].reject(new Error('network unavailable'));
await flush();
let state = render('provider-b');
assert.equal(state.isLoading, false);
assert.ok(state.error);
assert.equal(state.provider, null);
const retry = state.refetch();
assert.equal(render('provider-b').isLoading, true);
requests[2].resolve({ id: 'provider-b' });
await retry;
assert.equal(render('provider-b').provider.id, 'provider-b');
assert.equal(render('provider-b').error, null);
user = { uid: 'viewer-b' };
assert.equal(render('provider-b').provider, null, 'old account data disappears before its replacement loads');
requests[3].resolve(null);
await flush();
state = render('provider-b');
assert.equal(state.error, null, 'missing provider is not a fetch failure');
assert.equal(state.provider, null);
assert.equal(state.isLoading, false);
const first = state.refetch();
const second = state.refetch();
requests[5].resolve({ id: 'provider-b' });
await second;
requests[4].reject(new Error('old failure'));
await first;
assert.equal(render('provider-b').provider.id, 'provider-b');
assert.equal(render('provider-b').error, null, 'superseded failure must not overwrite the latest success');
assert.equal(await state.saveProviderProfile('viewer-b', 'provider-b', {}), 'provider-b');
assert.equal(requests.length, 6, 'a successful save does not depend on another provider read');
slots.forEach(slot => slot?.cleanup?.());

// Exercise the real booking entry screen, including its actual Retry handler.
const bookingSource = readFileSync(new URL('../app/booking/new.tsx', import.meta.url), 'utf8');
const bookingCode = ts.transpileModule(bookingSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const bookingExports = {};
const jsx = (type, props) => ({ type, props });
let providerState = { provider: null, isLoading: false, error: new Error('offline') };
let retries = 0;
let backs = 0;
let routeId = 'provider-b';
const dependencies = {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': { View: 'View', ActivityIndicator: 'ActivityIndicator', TouchableWithoutFeedback: 'TouchableWithoutFeedback',
    StyleSheet: { create: value => value }, Appearance: { getColorScheme: () => 'light' }, Keyboard: { dismiss() {} } },
  'expo-router': { Stack: { Screen: 'Screen' }, useLocalSearchParams: () => ({ providerId: routeId }),
    useRouter: () => ({ back: () => backs++ }) },
  '@/components/booking/BookingRequestForm': { BookingRequestForm: 'BookingRequestForm' },
  '@/hooks/useProvider': { useProvider: () => ({ ...providerState, refetch: () => retries++ }) },
  '@/hooks/useBookings': { useBookings: () => ({ createBookingRequestId: () => 'request' }) },
  '@/contexts/auth': { useAuth: () => ({ user: { uid: 'viewer-b' }, userProfile: {} }) },
  '@/components/ThemedText': { ThemedText: 'Text' },
  '@/constants/Colors': { Colors: { light: { background: '#fff' } } },
  '@/types/booking': {},
  '@/components/ui/Toast': { __esModule: true, default: 'Toast' },
  '@/hooks/useToast': { useToast: () => ({ toast: {} }) },
  react: { useMemo: fn => fn(), useState: value => [value, () => {}], useRef: value => ({ current: value }) },
  '@lazone/ui': { Button: 'Button' },
  'react-i18next': { useTranslation: () => ({ t: key => key }) },
};
runInNewContext(bookingCode, { exports: bookingExports, require: name => dependencies[name] });
const all = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(all)] : [];
const screen = () => all(bookingExports.default());
const button = label => screen().find(node => node.type === 'Button' && node.props.label === label);
assert.equal(screen().some(node => node.type === 'BookingRequestForm'), false);
button('common:actions.retry').props.onPress();
button('common:actions.back').props.onPress();
assert.equal(retries, 1);
assert.equal(backs, 1);
providerState = { provider: null, isLoading: false, error: null };
assert.equal(button('common:actions.retry'), undefined, 'missing provider is not a retryable fetch error');
providerState = { provider: { id: 'provider-b', name: 'Business', services: [{ id: 'service' }] }, isLoading: false, error: null };
assert.ok(screen().some(node => node.type === 'BookingRequestForm'), 'successful recovery exposes booking form');
routeId = ['provider-a', 'provider-b'];
assert.equal(screen().some(node => node.type === 'BookingRequestForm'), false, 'invalid link cannot open booking form');
console.log('Provider load recovery checks passed: route/account races, missing versus failed, retry, superseded failure, and acknowledged save.');
