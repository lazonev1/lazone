import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../components/provider/ProviderListItem.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
let language = 'en'; let scheme = 'light'; let user = { uid: 'requester' };
let saved = false; let loading = false; let pending = false; let failed = false;
let toggled = 0; let refreshed = 0; let opened = 0;
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale, {
  provider: JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/provider.json`, import.meta.url), 'utf8')),
  account: JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/account.json`, import.meta.url), 'utf8')),
}]));
function translate(key, values = {}) {
  const [namespace, path] = key.includes(':') ? key.split(':') : ['provider', key];
  return path.split('.').reduce((value, part) => value[part], resources[language][namespace])
    .replace('{{rating}}', values.rating ?? '');
}
const colors = { light: { text: '#11181C', background: '#FFFFFF' }, dark: { text: '#ECEDEE', background: '#151718' } };
const exports = {};
runInNewContext(`(function(require, exports) { ${compiled}\n})`)(name => {
  if (name === 'react-native') return {
    ...Object.fromEntries(['View', 'Image', 'Pressable', 'TouchableOpacity'].map(key => [key, key])),
    StyleSheet: { create: value => value }, useColorScheme: () => scheme,
  };
  if (name === '@expo/vector-icons') return { Ionicons: 'Icon' };
  if (name === '@/components/ThemedText') return { ThemedText: 'Text' };
  if (name === '@/components/verification/VerifiedBadge') return { __esModule: true, default: 'VerifiedBadge' };
  if (name === '@/constants/Colors') return { Colors: colors };
  if (name === '@/hooks/useBookmarks') return { useBookmarks: () => ({
    isBookmarked: () => saved, isBookmarkPending: () => pending, isLoading: loading, hasLoadError: failed,
    toggleBookmark: id => { assert.equal(id, 'provider'); toggled++; }, refreshBookmarkIds: () => { refreshed++; },
  }) };
  if (name === '@/contexts/auth') return { useAuth: () => ({ user }) };
  if (name === '@/utils/auth') return { requireAuth: uid => Boolean(uid) };
  if (name === 'react-i18next') return { useTranslation: () => ({ t: translate, i18n: { resolvedLanguage: language, language } }) };
  if (name === '@/components/ProfilePicture') return { __esModule: true, default: 'ProfilePicture' };
  return require(name);
}, exports);
function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return [tree, ...elements(tree.props?.children)];
}
const props = { id: 'provider', name: 'A long provider name that must wrap', description: 'Service description', metadata: 'Nearby', rating: 4.5, onPress: () => { opened++; } };
const render = changes => exports.default({ ...props, ...changes });
function contrast(foreground, background) {
  const luminance = hex => {
    const channels = hex.replace('#', '').match(/../g).map(value => parseInt(value, 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const [a, b] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (a + 0.05) / (b + 0.05);
}
for (language of ['en', 'fr']) for (scheme of ['light', 'dark']) {
  const tree = render();
  const profile = elements(tree).find(node => node.type === 'Pressable');
  const bookmark = elements(tree).find(node => node.type === 'TouchableOpacity');
  assert.equal(profile.props.accessibilityRole, 'button');
  assert.ok(profile.props.accessibilityLabel.includes(props.name));
  assert.ok(profile.props.accessibilityLabel.includes(language === 'fr' ? '4,5 sur 5' : '4.5 out of 5'));
  assert.ok(!elements(profile).includes(bookmark), 'Save must not nest inside the profile button');
  const picture = elements(render({ avatar: 'https://example.test/photo.jpg' })).find(node => node.type === 'ProfilePicture');
  assert.deepEqual([picture.props.uri, picture.props.name, picture.props.userId], ['https://example.test/photo.jpg', props.name, props.id]);
  const badge = elements(tree).find(node => node.type === 'VerifiedBadge');
  assert.equal(badge.props.providerId, 'provider');
  assert.ok(!elements(profile).includes(badge), 'The badge must not nest inside the profile button');
  assert.ok(badge.props.style.minWidth >= 48 && badge.props.style.minHeight >= 48);
  profile.props.onPress(); assert.ok(opened > 0);
  assert.ok(bookmark.props.style.minWidth >= 48 && bookmark.props.style.minHeight >= 48);
  const name = elements(tree).find(node => node.type === 'Text' && node.props.children === props.name);
  assert.equal(name.props.style.flexShrink, 1);
  assert.equal(name.props.numberOfLines, undefined);
  const texts = elements(tree).filter(node => node.type === 'Text');
  const background = scheme === 'dark' ? '#333333' : '#FFFFFF';
  for (const text of texts) if (text.props.style.color) assert.ok(contrast(text.props.style.color, background) >= 4.5, `${scheme}: text contrast`);
  const star = elements(tree).find(node => node.type === 'Icon' && node.props.name === 'star');
  assert.equal(star.props.accessible, false);
  assert.equal(star.props.color, '#FFD700', 'preserve the original decorative gold star');
  saved = true;
  const savedTree = render();
  assert.equal(elements(savedTree).find(node => node.type === 'TouchableOpacity').props.accessibilityState.selected, true);
  assert.equal(elements(savedTree).find(node => node.type === 'Icon' && node.props.name === 'bookmark').props.accessible, false);
  saved = false;
  for (const rating of [0, NaN, Infinity, -1, 6]) {
    const noRating = render({ rating });
    const label = rating === 0 ? resources[language].provider.card.noReviews : resources[language].provider.card.ratingUnavailable;
    assert.ok(elements(noRating).some(node => node.type === 'Text' && node.props.children === label));
    assert.ok(!elements(noRating).some(node => node.type === 'Icon' && node.props.name === 'star'));
  }
}
let tree = render();
const bookmark = () => elements(tree).find(node => node.type === 'TouchableOpacity');
const initialOpened = opened;
bookmark().props.onPress(); assert.equal(toggled, 1); assert.equal(opened, initialOpened);
user = null; tree = render(); bookmark().props.onPress(); assert.equal(toggled, 1);
user = { uid: 'requester' }; failed = true; tree = render(); bookmark().props.onPress();
assert.equal(refreshed, 1); assert.equal(toggled, 1);
failed = false;
for (const state of ['loading', 'pending']) {
  loading = state === 'loading'; pending = state === 'pending'; tree = render();
  assert.equal(bookmark().props.disabled, true);
  assert.equal(bookmark().props.accessibilityState.disabled, true);
  assert.equal(elements(bookmark()).find(node => node.type === 'Icon').props.style.opacity, 0.5, 'pending save must also look disabled');
  bookmark().props.onPress(); assert.equal(toggled, 1);
}
console.log('Provider cards passed: readable text/star contrast, EN/FR decimal ratings and names, unrated/invalid states, wrapping titles, independent 48-unit save target, auth/retry/loading/pending guards and profile navigation.');
