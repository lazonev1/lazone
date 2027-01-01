import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const same = (a, b) => a && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
function harness() {
  const slots = [];
  let cursor = 0;
  let effects = [];
  return {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
        return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
      },
      useRef(initial) { const index = cursor++; return slots[index] ?? (slots[index] = { current: initial }); },
      useCallback(fn, deps) {
        const index = cursor++;
        if (!same(slots[index]?.deps, deps)) slots[index] = { deps, fn };
        return slots[index].fn;
      },
      useEffect(effect, deps) {
        const index = cursor++;
        if (same(slots[index]?.deps, deps)) return;
        const previous = slots[index];
        effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() }; });
      },
    },
    render(Component, props = {}) {
      cursor = 0;
      const tree = Component(props);
      const pending = effects; effects = []; pending.forEach(effect => effect());
      return tree;
    },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}
function load(path, dependencies) {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    // Keep CommonJS fixture imports stable across TypeScript 5/6 defaults.
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: false },
  }).outputText;
  const exports = {};
  runInNewContext(`(function(require, exports) { ${compiled}\n})`, { console: { error() {}, warn() {} } })(name =>
    name in dependencies ? dependencies[name] : require(name), exports);
  return exports;
}
const all = tree => !tree || typeof tree !== 'object' ? []
  : [tree, ...[tree.props?.children].flat(Infinity).flatMap(all)];
const find = (tree, type) => all(tree).find(element => element.type === type);
const native = {
  View: 'View', ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: value => value }, Appearance: { getColorScheme: () => 'light' }, Alert: { alert() {} },
};
const shared = {
  'react-native': native,
  '@/constants/Colors': { Colors: { light: {}, dark: {} } },
  '@/components/ThemedText': { ThemedText: 'ThemedText' },
  '@lazone/ui': { Button: 'Button' },
  '@expo/vector-icons': { Ionicons: 'Ionicons' },
  'react-i18next': { useTranslation: () => ({ t: key => key }) },
};

let ids = 0;
const stepHarness = harness();
const { default: Step } = load('../components/provider/ServiceDetailsStep.tsx', {
  ...shared, react: stepHarness.react,
  '@/components/ui/TextBox': { TextBox: 'TextBox' },
  '@/components/ui/ImagePicker': { PortfolioImagePicker: 'PortfolioImagePicker' },
  '@/utils/generateId': { generateServiceId: () => `service-${++ids}` },
  '@/utils/validation': { validateService: () => ({ isValid: true, errors: {} }) },
  '@/constants/Marketplace': { MARKETPLACE_LIMITS: { maxProviderServices: 20 } },
});
let draft;
const stepProps = { initialData: {}, onSubmit() {}, onBack() {}, onDraftChange: value => { draft = value; } };
let tree = stepHarness.render(Step, stepProps);
find(tree, 'TextBox').props.onChangeText('A durable draft service');
tree = stepHarness.render(Step, stepProps);
assert.equal(draft.services[0].name, 'A durable draft service');
find(tree, 'PortfolioImagePicker').props.onChange([{ id: 'photo-1', image: 'file:///local-draft.jpg', caption: 'Draft photo' }]);
tree = stepHarness.render(Step, stepProps);
assert.equal(draft.portfolio[0].caption, 'Draft photo');
assert.equal(ids, 1, 'rerenders must not reserve new service IDs');
stepHarness.unmount();
const restoredHarness = harness();
const { default: RestoredStep } = load('../components/provider/ServiceDetailsStep.tsx', {
  ...shared, react: restoredHarness.react,
  '@/components/ui/TextBox': { TextBox: 'TextBox' },
  '@/components/ui/ImagePicker': { PortfolioImagePicker: 'PortfolioImagePicker' },
  '@/utils/generateId': { generateServiceId: () => `service-${++ids}` },
  '@/utils/validation': {}, '@/constants/Marketplace': { MARKETPLACE_LIMITS: { maxProviderServices: 20 } },
});
tree = restoredHarness.render(RestoredStep, { ...stepProps, initialData: draft });
assert.equal(find(tree, 'TextBox').props.value, 'A durable draft service');
assert.equal(find(tree, 'PortfolioImagePicker').props.images[0].caption, 'Draft photo');
assert.equal(ids, 1);

const routeHarness = harness();
let auth = { user: { uid: 'owner' }, userProfile: { _id: 'owner' }, refreshUserProfile: async () => {} };
let params = {};
let saves = 0;
let rejectSave;
let resolveSave;
let retries = 0;
let savePortfolio = async (userId, photos) => ({ photos, failed: 0 });
let alerts = 0;
let providerState = {
  provider: null, isLoading: false, refetch: async () => { retries++; },
  saveProviderProfile: () => { saves++; return new Promise((resolve, reject) => { resolveSave = resolve; rejectSave = reject; }); },
};
native.Alert.alert = () => { alerts++; };
const { default: Route } = load('../app/provider/registration.tsx', {
  ...shared, react: routeHarness.react,
  '@/components/provider/BusinessInfoStep': { default: 'BusinessInfoStep' },
  '@/components/provider/ServiceDetailsStep': { default: 'ServiceDetailsStep' },
  'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => ({ push() {}, back() {} }), useLocalSearchParams: () => params },
  '@/hooks/useProvider': { useProvider: () => providerState },
  '@/backend/main/src/services/profilePhotoService': { savePortfolio: (...args) => savePortfolio(...args) },
  '@/contexts/auth': { useAuth: () => auth },
  '@/components/auth/LoginPrompt': { LoginPrompt: 'LoginPrompt' },
  '@/utils/validation': { validateBusinessInfo: data => ({ isValid: Boolean(data.businessName && data.serviceCategory && data.description && data.location?.city && data.location?.country) }) },
});
const Form = Route().type;
tree = routeHarness.render(Form);
find(tree, 'BusinessInfoStep').props.onNext({ businessName: 'Draft business' });
tree = routeHarness.render(Form);
find(tree, 'ServiceDetailsStep').props.onDraftChange(draft);
tree = routeHarness.render(Form);
const back = find(tree, 'StackScreen').props.options.headerLeft();
back.props.onPress();
tree = routeHarness.render(Form);
assert.equal(find(tree, 'BusinessInfoStep').props.initialData.services[0].name, 'A durable draft service');
find(tree, 'BusinessInfoStep').props.onNext({ businessName: 'Draft business' });
tree = routeHarness.render(Form);
const submit = find(tree, 'ServiceDetailsStep').props.onSubmit;
const firstSave = submit(draft);
const duplicateSave = submit(draft);
assert.equal(saves, 1);
rejectSave(new Error('offline'));
await Promise.all([firstSave, duplicateSave]);
tree = routeHarness.render(Form);
assert.equal(find(tree, 'ServiceDetailsStep').props.initialData.services[0].name, 'A durable draft service');
assert.equal(alerts, 1);
// A completed old-account request must not navigate or report success after unmount.
const oldSave = find(tree, 'ServiceDetailsStep').props.onSubmit(draft);
routeHarness.unmount();
resolveSave('owner');
await oldSave;
assert.equal(alerts, 1);
auth = { ...auth, user: { uid: 'new-owner' } };
assert.equal(Route().key, 'new-owner', 'changing account remounts the session form');
auth = { ...auth, user: null };
assert.equal(find(routeHarness.render(Form), 'LoginPrompt').type, 'LoginPrompt');
auth = { user: { uid: 'owner' }, userProfile: { _id: 'owner' } };
params = { editMode: 'true', providerId: 'someone-else' };
tree = routeHarness.render(Form);
assert.equal(find(tree, 'BusinessInfoStep'), undefined);
params = { editMode: 'true', providerId: 'owner' };
providerState = { ...providerState, provider: null, isLoading: false };
tree = routeHarness.render(Form);
assert.equal(find(tree, 'BusinessInfoStep'), undefined, 'failed edit load must not expose an empty new form');
find(tree, 'Button').props.onPress();
assert.equal(retries, 1);
const shortcutHarness = harness();
const { default: ShortcutRoute } = load('../app/provider/registration.tsx', {
  ...shared, react: shortcutHarness.react,
  '@/components/provider/BusinessInfoStep': { default: 'BusinessInfoStep' },
  '@/components/provider/ServiceDetailsStep': { default: 'ServiceDetailsStep' },
  'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => ({ push() {}, back() {} }), useLocalSearchParams: () => params },
  '@/hooks/useProvider': { useProvider: () => providerState },
  '@/backend/main/src/services/profilePhotoService': { savePortfolio: (...args) => savePortfolio(...args) },
  '@/contexts/auth': { useAuth: () => auth },
  '@/components/auth/LoginPrompt': { LoginPrompt: 'LoginPrompt' },
  '@/utils/validation': { validateBusinessInfo: data => ({ isValid: Boolean(data.businessName && data.serviceCategory && data.description && data.location?.city && data.location?.country) }) },
});
params = { editMode: 'true', providerId: 'owner', section: 'portfolio' };
providerState = { ...providerState, provider: { name: 'Owner', businessName: 'Business', categoryName: 'tech', bio: 'Description', locationDetails: { city: 'Ouaga', country: 'BF' }, services: draft.services, portfolio: draft.portfolio } };
const ShortcutForm = ShortcutRoute().type;
shortcutHarness.render(ShortcutForm);
tree = shortcutHarness.render(ShortcutForm);
assert.equal(find(tree, 'ServiceDetailsStep').props.initialSection, 'portfolio');
assert.equal(find(tree, 'ServiceDetailsStep').props.initialData.services[0].name, draft.services[0].name);
assert.equal(find(tree, 'BusinessInfoStep'), undefined);
const scroll = find(stepHarness.render(Step, { ...stepProps, initialSection: 'portfolio' }), 'ScrollView');
const offsets = [];
scroll.props.ref.current = { scrollTo: value => offsets.push(value.y) };
const portfolioSection = all(scroll).find(node => node.props?.onLayout && all(node).some(child => child.type === 'PortfolioImagePicker'));
portfolioSection.props.onLayout({ nativeEvent: { layout: { y: 600 } } });
scroll.props.onContentSizeChange();
assert.deepEqual(offsets, [600], 'shortcut scrolls to measured portfolio once');
console.log('Provider form recovery tests passed: draft publication/restoration, stable IDs, Back/forward, failed save, duplicate submit, stale session, owner guard, signed-out access, and failed-load Retry.');

// Photos are sent after the profile is saved. A failed one is offered again on
// its own: the profile isn't saved twice and sent photos aren't sent again.
{
  const photoHarness = harness();
  const alerted = [];
  const sent = [];
  let profileSaves = 0;
  auth = { user: { uid: 'owner' }, userProfile: { _id: 'owner' }, refreshUserProfile: async () => {} };
  params = { editMode: 'true', providerId: 'owner' };
  providerState = {
    ...providerState,
    isLoading: false,
    provider: {
      name: 'Owner', businessName: 'Business', categoryName: 'tech', bio: 'Description',
      locationDetails: { city: 'Ouaga', country: 'BF' }, services: draft.services,
      portfolio: [{ id: 'old', image: 'https://photos/old', caption: '' }],
    },
    saveProviderProfile: async () => { profileSaves++; return 'owner'; },
  };
  savePortfolio = async (userId, photos) => {
    sent.push(photos.map(photo => photo.image));
    return sent.length === 1
      ? { failed: 1, photos: photos.map(photo => photo.id === 'a' ? { ...photo, image: 'https://photos/a' } : photo) }
      : { failed: 0, photos };
  };
  native.Alert.alert = (title, message, buttons) => { alerted.push(title); buttons.at(-1).onPress?.(); };
  const { default: PhotoRoute } = load('../app/provider/registration.tsx', {
    ...shared, react: photoHarness.react,
    '@/components/provider/BusinessInfoStep': { default: 'BusinessInfoStep' },
    '@/components/provider/ServiceDetailsStep': { default: 'ServiceDetailsStep' },
    'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => ({ push() {}, back() {} }), useLocalSearchParams: () => params },
    '@/hooks/useProvider': { useProvider: () => providerState },
    '@/backend/main/src/services/profilePhotoService': { savePortfolio: (...args) => savePortfolio(...args) },
    '@/contexts/auth': { useAuth: () => auth },
    '@/components/auth/LoginPrompt': { LoginPrompt: 'LoginPrompt' },
    '@/utils/validation': { validateBusinessInfo: () => ({ isValid: true }) },
  });
  const PhotoForm = PhotoRoute().type;
  photoHarness.render(PhotoForm);
  let form = photoHarness.render(PhotoForm);
  find(form, 'BusinessInfoStep').props.onNext({});
  form = photoHarness.render(PhotoForm);
  const step = find(form, 'ServiceDetailsStep');
  const unchanged = step.props.initialData.portfolio;
  await step.props.onSubmit({ portfolio: unchanged });
  assert.equal(sent.length, 0, 'an unchanged portfolio is not sent again');
  await step.props.onSubmit({ portfolio: [...unchanged, { id: 'a', image: 'file:///a.jpg' }, { id: 'b', image: 'file:///b.jpg' }] });
  assert.equal(profileSaves, 2);
  assert.deepEqual(sent, [
    ['https://photos/old', 'file:///a.jpg', 'file:///b.jpg'],
    ['https://photos/old', 'https://photos/a', 'file:///b.jpg'],
  ]);
  assert.deepEqual(alerted, ['registration.alerts.updatedTitle', 'registration.alerts.photosFailedTitle', 'registration.alerts.updatedTitle']);

  // Photos that couldn't be read must not look like an empty portfolio.
  const unreadable = harness();
  providerState = { ...providerState, provider: { ...providerState.provider, portfolio: [], portfolioLoadFailed: true } };
  const { default: UnreadableRoute } = load('../app/provider/registration.tsx', {
    ...shared, react: unreadable.react,
    '@/components/provider/BusinessInfoStep': { default: 'BusinessInfoStep' },
    '@/components/provider/ServiceDetailsStep': { default: 'ServiceDetailsStep' },
    'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => ({ push() {}, back() {} }), useLocalSearchParams: () => params },
    '@/hooks/useProvider': { useProvider: () => providerState },
    '@/backend/main/src/services/profilePhotoService': { savePortfolio },
    '@/contexts/auth': { useAuth: () => auth },
    '@/components/auth/LoginPrompt': { LoginPrompt: 'LoginPrompt' },
    '@/utils/validation': { validateBusinessInfo: () => ({ isValid: true }) },
  });
  const UnreadableForm = UnreadableRoute().type;
  unreadable.render(UnreadableForm);
  const failed = unreadable.render(UnreadableForm);
  assert.equal(find(failed, 'BusinessInfoStep'), undefined);
  assert.equal(find(failed, 'Button').props.label, 'common:actions.retry');
}
