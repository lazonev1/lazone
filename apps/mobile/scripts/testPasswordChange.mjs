import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function load(path, dependencies) {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    if (name in dependencies) return dependencies[name];
    if (['react/jsx-runtime'].includes(name)) return require(name);
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports);
  return exports;
}
const policy = { isValid: true, passwordPolicy: { customStrengthOptions: { minPasswordLength: 8, maxPasswordLength: 64 } } };
const account = { uid: 'owner', email: 'owner@example.test', providerData: [{ providerId: 'password' }, { providerId: 'phone' }] };
const auth = { currentUser: account };
const calls = [];
const dependencies = {
  validatePassword: async (_auth, value) => { calls.push(['policy', value]); return policy; },
  EmailAuthProvider: { credential: (email, value) => ({ email, value }) },
  reauthenticateWithCredential: async (user, credential) => { calls.push(['reauth', user.uid, credential]); },
  updatePassword: async (user, value) => { calls.push(['update', user.uid, value]); },
};
const servicePath = '../backend/main/src/services/passwordChangeService.ts';
const unit = load(servicePath, { 'firebase/auth': dependencies });
for (const [values, key] of [
  [['', 'new-pass', 'new-pass'], 'required'], [['old-pass', 'new-pass', 'different'], 'mismatch'],
  [['old-pass', 'old-pass', 'old-pass'], 'samePassword'],
]) {
  await assert.rejects(unit.changeAccountPassword(auth, ...values), error => unit.passwordChangeErrorKey(error) === key);
}
assert.equal(calls.length, 0);
await unit.changeAccountPassword(auth, ' old pass ', ' new pass ', ' new pass ');
assert.deepEqual(calls.map(call => call[0]), ['policy', 'reauth', 'update']);
assert.equal(calls[1][2].value, ' old pass ', 'current password must not be trimmed');
assert.equal(calls[2][2], ' new pass ', 'new password must not be trimmed');
assert.equal(auth.currentUser, account);
assert.deepEqual(unit.passwordPolicyViolations({ ...policy,
  meetsMinPasswordLength: false, meetsMaxPasswordLength: false, containsLowercaseLetter: false,
  containsUppercaseLetter: false, containsNumericCharacter: false, containsNonAlphanumericCharacter: false,
}), [{ key: 'minLength', count: 8 }, { key: 'maxLength', count: 64 }, { key: 'lowercase' }, { key: 'uppercase' }, { key: 'number' }, { key: 'symbol' }]);
await assert.rejects(unit.changeAccountPassword({ currentUser: null }, 'old', 'new-pass', 'new-pass'), error => unit.passwordChangeErrorKey(error) === 'sessionChanged');
await assert.rejects(unit.changeAccountPassword({ currentUser: { ...account, providerData: [{ providerId: 'phone' }] } }, 'old', 'new-pass', 'new-pass'), error => unit.passwordChangeErrorKey(error) === 'unsupported');
let updated = 0;
let release;
const held = load(servicePath, { 'firebase/auth': {
  ...dependencies,
  reauthenticateWithCredential: () => new Promise(resolve => { release = resolve; }),
  updatePassword: async () => { updated++; },
} });
const first = held.changeAccountPassword(auth, 'old', 'new-pass', 'new-pass');
await Promise.resolve();
await assert.rejects(held.changeAccountPassword(auth, 'old', 'new-pass', 'new-pass'), error => held.passwordChangeErrorKey(error) === 'busy');
release(); await first;
assert.equal(updated, 1, 'duplicate requests must not update twice');
for (const stage of ['validatePassword', 'reauthenticateWithCredential']) {
  updated = 0; auth.currentUser = account;
  const switched = load(servicePath, { 'firebase/auth': {
    ...dependencies,
    [stage]: async () => { auth.currentUser = { ...account, uid: 'someone-else' }; return policy; },
    updatePassword: async () => { updated++; },
  } });
  await assert.rejects(switched.changeAccountPassword(auth, 'old', 'new-pass', 'new-pass'), error => switched.passwordChangeErrorKey(error) === 'sessionChanged');
  assert.equal(updated, 0, 'an account switch must stop the mutation');
}
auth.currentUser = account;
const rejected = load(servicePath, { 'firebase/auth': {
  ...dependencies, validatePassword: async () => ({ ...policy, isValid: false, meetsMinPasswordLength: false, containsNumericCharacter: false }),
  reauthenticateWithCredential: async () => { assert.fail('policy failure must not attempt reauthentication'); },
} });
await assert.rejects(rejected.changeAccountPassword(auth, 'old', 'short', 'short'), error => {
  assert.deepEqual(error.violations, [{ key: 'minLength', count: 8 }, { key: 'number' }]);
  return rejected.passwordChangeErrorKey(error) === 'policy';
});
let attempt = 0;
const retry = load(servicePath, { 'firebase/auth': {
  ...dependencies, reauthenticateWithCredential: async () => { if (++attempt === 1) throw { code: 'auth/network-request-failed' }; },
} });
await assert.rejects(retry.changeAccountPassword(auth, 'old', 'new-pass', 'new-pass'), error => retry.passwordChangeErrorKey(error) === 'network');
await retry.changeAccountPassword(auth, 'old', 'new-pass', 'new-pass');
for (const [code, key] of [
  ['auth/invalid-credential', 'wrongPassword'], ['auth/wrong-password', 'wrongPassword'],
  ['auth/network-request-failed', 'network'], ['auth/too-many-requests', 'tooManyRequests'],
  ['auth/requires-recent-login', 'sessionChanged'], ['auth/user-token-expired', 'sessionChanged'],
  ['auth/password-does-not-meet-requirements', 'policy'], ['auth/weak-password', 'policy'],
  ['auth/internal-error', 'unavailable'], ['lazone/password-change/unknown', 'unavailable'],
]) assert.equal(unit.passwordChangeErrorKey({ code }), key);

// Exercise real screen handlers with a small hook harness; no native or live Auth imports.
let cells = []; let cellIndex = 0; let effectIndex = 0; let mountedEffects = [];
const hooks = {
  useState: initial => {
    const index = cellIndex++;
    if (!(index in cells)) cells[index] = initial;
    return [cells[index], value => { cells[index] = typeof value === 'function' ? value(cells[index]) : value; }];
  },
  useRef: value => { const index = cellIndex++; return cells[index] ??= { current: value }; },
  useEffect: callback => { const index = effectIndex++; if (!(index in mountedEffects)) mountedEffects[index] = callback(); },
};
let language = 'en'; let scheme = 'light'; let methods = ['password', 'phone'];
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale, JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/account.json`, import.meta.url), 'utf8'))]));
const navigation = []; let changeCalls = 0; let changeBehavior = async () => {};
const Screen = load('../app/account/change-password.tsx', {
  react: hooks,
  'react-native': {
    ...Object.fromEntries(['KeyboardAvoidingView', 'Pressable', 'ScrollView', 'Text', 'TextInput', 'View'].map(name => [name, name])),
    Keyboard: { dismiss: () => {} }, Platform: { OS: 'ios' }, StyleSheet: { create: value => value }, useColorScheme: () => scheme,
  },
  'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => ({ back: () => navigation.push('back'), replace: path => navigation.push(path) }) },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 34 }) },
  'react-i18next': { useTranslation: () => ({ t: (key, values = {}) => {
    const text = key.split('.').reduce((value, part) => value?.[part], resources[language]) ?? key;
    return text.replace('{{count}}', values.count ?? '');
  } }) },
  '@lazone/ui': { Button: 'Button' },
  '@/backend/main/src/config/firebase': { auth },
  '@/backend/main/src/services/passwordChangeService': { ...unit, changeAccountPassword: async (...args) => { changeCalls++; return changeBehavior(...args); } },
  '@/contexts/auth': { useAuth: () => ({ user: account, identities: { methods, email: account.email } }) },
  '@/components/auth/PasswordRecoveryScreen': { __esModule: true, default: 'Recovery' },
}).PasswordChangeForm;
function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return [tree, ...elements(tree.props?.children)];
}
const render = () => { cellIndex = 0; effectIndex = 0; return Screen({ user: account, identities: { methods, email: account.email } }); };
const reset = () => { mountedEffects.forEach(cleanup => cleanup?.()); cells = []; mountedEffects = []; };
const inputs = tree => elements(tree).filter(node => node.type === 'TextInput');
const save = tree => elements(tree).find(node => node.type === 'Button');
const text = tree => elements(tree).filter(node => node.type === 'Text').map(node => node.props.children).join(' ');
for (language of ['en', 'fr']) for (scheme of ['light', 'dark']) {
  reset(); let tree = render(); tree = render();
  assert.equal(inputs(tree).length, 3);
  assert.ok(inputs(tree).every(input => input.props.secureTextEntry && input.props.accessibilityLabel));
  assert.equal(inputs(tree)[0].props.autoComplete, 'current-password');
  assert.equal(inputs(tree)[1].props.autoComplete, 'new-password');
  const before = changeCalls;
  await save(tree).props.onPress();
  tree = render(); assert.ok(text(tree).includes(resources[language].passwordChange.errors.required));
  assert.equal(changeCalls, before);
  for (const [index, value] of ['old-pass', 'new-pass', 'different'].entries()) inputs(tree)[index].props.onChangeText(value);
  tree = render(); await save(tree).props.onPress(); tree = render();
  assert.ok(text(tree).includes(resources[language].passwordChange.errors.mismatch));
  assert.equal(changeCalls, before);
  inputs(tree)[2].props.onChangeText('new-pass'); tree = render();
  let resolve;
  changeBehavior = () => new Promise(done => { resolve = done; });
  const saving = save(tree).props.onPress();
  await save(tree).props.onPress();
  tree = render();
  assert.ok(save(tree).props.loading && save(tree).props.disabled);
  assert.ok(inputs(tree).every(input => input.props.editable === false));
  assert.equal(changeCalls, before + 1);
  resolve(); await saving; tree = render();
  assert.equal(inputs(tree).length, 0, 'secrets must not remain on the success view');
  assert.ok(text(tree).includes(resources[language].passwordChange.successTitle));
  save(tree).props.onPress(); assert.equal(navigation.at(-1), 'back');
}
reset(); methods = ['phone']; let tree = render(); tree = render();
assert.equal(inputs(tree).length, 0);
save(tree).props.onPress(); assert.equal(navigation.at(-1), '/account/login-methods');
methods = ['password']; reset(); tree = render(); tree = render();
for (const [index, value] of ['old-pass', 'new-pass', 'new-pass'].entries()) inputs(tree)[index].props.onChangeText(value);
changeBehavior = async () => { throw { code: 'auth/network-request-failed' }; };
tree = render(); await save(tree).props.onPress(); tree = render();
assert.ok(text(tree).includes(resources[language].passwordChange.errors.network));
assert.deepEqual(inputs(tree).map(input => input.props.value), ['old-pass', 'new-pass', 'new-pass'], 'failed request preserves the retry draft');
elements(tree).find(node => node.type === 'Pressable' && node.props.accessibilityRole === 'switch').props.onPress();
assert.ok(inputs(render()).every(input => !input.props.secureTextEntry));
tree = render();
elements(tree).find(node => node.type === 'Pressable' && node.props.accessibilityRole === 'button').props.onPress();
tree = render();
const recovery = elements(tree).find(node => node.type === 'Recovery');
assert.equal(recovery.props.initialEmail, account.email);
assert.equal(recovery.props.showPhoneHint, false);
assert.equal(recovery.props.embedded, true);
assert.equal(recovery.props.backLabel, resources[language].passwordChange.back);
recovery.props.onBack();
assert.ok(inputs(render()).every(input => input.props.value === '' && input.props.secureTextEntry), 'recovery clears password drafts');
const info = readFileSync(new URL('../app/account/info.tsx', import.meta.url), 'utf8');
assert.match(info, /router.push\('\/account\/change-password'\)/);
assert.doesNotMatch(info, /Handle change password/);
console.log('Password change unit/component checks passed: policy, reauthentication, session races, duplicate guards, retry, EN/FR/themes, secure fields, success, phone-only fallback and recovery.');

if (process.argv.includes('--emulator')) {
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost|0\.0\.0\.0):9099$/, 'Auth emulator required; never run against shared Firebase');
  // Use the same RN Auth build as the app so phone linking is exercised too.
  const authModulePath = require.resolve('@firebase/auth/package.json', { paths: [require.resolve('firebase/package.json')] })
    .replace('package.json', 'dist/rn/index.js');
  const firebaseAuth = require(authModulePath);
  const { initializeApp, deleteApp } = require('firebase/app');
  const app = initializeApp({ apiKey: 'demo-key', projectId: 'demo-password-change' }, `password-change-${Date.now()}`);
  const realAuth = firebaseAuth.getAuth(app);
  firebaseAuth.connectAuthEmulator(realAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
  // The emulator does not implement getPasswordPolicy. Only that read is
  // substituted; reauthentication, mutation and subsequent login use real SDK
  // calls against the disposable emulator. Policy mapping is unit-tested above.
  const real = load(servicePath, { 'firebase/auth': { ...firebaseAuth, validatePassword: async () => policy } });
  const phoneNumber = '+16505550123';
  const phoneCredential = async () => {
    const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=demo-key', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phoneNumber, recaptchaToken: 'emulator' }),
    });
    assert.equal(response.status, 200);
    const { sessionInfo } = await response.json();
    const codesResponse = await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-password-change/verificationCodes');
    assert.equal(codesResponse.status, 200);
    const { verificationCodes } = await codesResponse.json();
    const { code } = verificationCodes.find(entry => entry.sessionInfo === sessionInfo);
    return firebaseAuth.PhoneAuthProvider.credential(sessionInfo, code);
  };
  try {
    const email = `change-${Date.now()}@example.test`;
    const oldPassword = 'Before-change-123!'; const nextPassword = 'After-change-456!';
    const user = (await firebaseAuth.createUserWithEmailAndPassword(realAuth, email, oldPassword)).user;
    const uid = user.uid;
    await firebaseAuth.linkWithCredential(user, await phoneCredential());
    await assert.rejects(real.changeAccountPassword(realAuth, 'Wrong-password', nextPassword, nextPassword), error => real.passwordChangeErrorKey(error) === 'wrongPassword');
    await real.changeAccountPassword(realAuth, oldPassword, nextPassword, nextPassword);
    assert.equal(realAuth.currentUser.uid, uid);
    assert.equal(realAuth.currentUser.phoneNumber, phoneNumber);
    await firebaseAuth.signOut(realAuth);
    await assert.rejects(firebaseAuth.signInWithEmailAndPassword(realAuth, email, oldPassword));
    assert.equal((await firebaseAuth.signInWithEmailAndPassword(realAuth, email, nextPassword)).user.uid, uid);
    await firebaseAuth.signOut(realAuth);
    assert.equal((await firebaseAuth.signInWithCredential(realAuth, await phoneCredential())).user.uid, uid, 'linked phone still signs in to the same account');
    console.log('Real Auth emulator passed: wrong current password rejected; password changed on same UID; old password rejected; new password and linked phone both sign in. Policy lookup is substituted because the emulator does not implement it.');
  } finally { await deleteApp(app); }
}
