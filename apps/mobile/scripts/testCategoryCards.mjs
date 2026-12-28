import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function load(path, dependencies) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(`(function(require, exports) { ${compiled}\n})`)(name => {
    if (name in dependencies) return dependencies[name];
    if (name === 'react/jsx-runtime') return require(name);
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports);
  return exports;
}
let language = 'en';
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale,
  JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/explore.json`, import.meta.url), 'utf8')),
]));
const categories = load('../constants/categories.ts', {
  '@/localization': { __esModule: true, default: { t: key => key.replace('explore:', '').split('.').reduce((value, part) => value[part], resources[language]) } },
});
const glyphs = JSON.parse(readFileSync(new URL('../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json', import.meta.url), 'utf8'));
let scheme = 'light';
const navigation = [];
const colors = { light: { text: '#11181C', background: '#fff' }, dark: { text: '#ECEDEE', background: '#151718' } };
const Card = load('../components/provider/ServiceCategoryCard.tsx', {
  'react-native': {
    View: 'View', Image: 'Image', Pressable: 'Pressable',
    StyleSheet: { create: styles => styles }, useColorScheme: () => scheme,
  },
  '@expo/vector-icons': { Ionicons: 'Icon' },
  'expo-router': { useRouter: () => ({ push: path => navigation.push(path) }) },
  '@/components/ThemedText': { ThemedText: 'Text' },
  '@/constants/Colors': { Colors: colors },
}).default;
function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return [tree, ...elements(tree.props?.children)];
}
const expectedIds = ['beauty', 'home', 'tech', 'health', 'education', 'events', 'automotive', 'legal', 'creative', 'fitness'];
for (language of ['en', 'fr']) {
  const list = categories.getCategories();
  assert.equal(JSON.stringify(list.map(category => category.id)), JSON.stringify(expectedIds), 'stored IDs/order must not change');
  assert.equal(new Set(list.map(category => category.icon)).size, 10);
  for (scheme of ['light', 'dark']) {
    for (const category of list) {
      assert.ok(category.icon.endsWith('-outline') && glyphs[category.icon], `${category.id}: valid consistent installed icon`);
      assert.equal(category.name, resources[language].categories[category.id].name);
      const tree = Card(category);
      assert.equal(tree.props.accessibilityRole, 'button');
      assert.equal(tree.props.accessibilityLabel, category.name);
      tree.props.onPress();
      assert.equal(navigation.at(-1), `/explore/${category.id}`);
      const icon = elements(tree).find(node => node.type === 'Icon');
      assert.equal(icon.props.name, category.icon);
      assert.equal(icon.props.accessible, false, 'do not read the decorative icon separately');
      assert.equal(icon.props.color, scheme === 'dark' ? '#9BCBFF' : '#0A58A5');
      const styles = tree.props.style({ pressed: false });
      assert.ok(styles[0].width >= 48 && styles[0].minHeight >= 48);
      assert.ok(tree.props.style({ pressed: true })[1].backgroundColor);
      const label = elements(tree).find(node => node.type === 'Text');
      assert.equal(label.props.children, category.name);
      assert.equal(label.props.numberOfLines, undefined, 'translated/large labels must be able to wrap');
    }
  }
  assert.equal(categories.getCategoryById('HOME').id, 'home');
  assert.equal(categories.getCategoryByName(list[0].name).id, 'beauty');
  assert.equal(categories.getCategoryById('unknown'), undefined);
  assert.equal(JSON.stringify(categories.getCategoryOptions().map(option => option.value)), JSON.stringify(expectedIds));
}
const fallback = Card({ id: 'unknown', name: 'Other' });
assert.equal(elements(fallback).find(node => node.type === 'Icon').props.name, 'grid-outline');
const image = Card({ id: 'home', name: 'Home', image: { uri: 'https://example.test/image.jpg' } });
assert.ok(elements(image).some(node => node.type === 'Image'));
assert.ok(!elements(image).some(node => node.type === 'Icon'));
console.log('Category cards passed: ten installed outline icons, unchanged IDs/routes/options, EN/FR, light/dark, wrapping labels, named targets, pressed state, image and fallback.');
