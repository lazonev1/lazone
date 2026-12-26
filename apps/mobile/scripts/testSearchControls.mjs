import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
let scheme = 'light'; let language = 'en'; let focused = 0;
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale,
  JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/explore.json`, import.meta.url), 'utf8')),
]));
const source = readFileSync(new URL('../components/ui/SearchBar.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const exports = {};
runInNewContext(`(function(require, exports) { ${compiled}\n})`)(name => {
  if (name === 'react') return { useRef: () => ({ current: { focus: () => { focused++; } } }) };
  if (name === 'react-native') return {
    View: 'View', Pressable: 'Pressable', TextInput: 'Input',
    StyleSheet: { create: value => value }, useColorScheme: () => scheme,
  };
  if (name === '@/constants/Colors') return { Colors: {
    light: { background: '#fff', text: '#111', icon: '#687076' }, dark: { background: '#151718', text: '#ECEDEE', icon: '#9BA1A6' },
  } };
  if (name === '@/components/ThemedText') return { ThemedText: 'Text' };
  if (name === '@expo/vector-icons') return { Ionicons: 'Icon' };
  if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key.split('.').reduce((value, part) => value[part], resources[language]) }) };
  return require(name);
}, exports);
function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return [tree, ...elements(tree.props?.children)];
}
let changed; let submitted = 0; let filtered = 0;
for (language of ['en', 'fr']) for (scheme of ['light', 'dark']) {
  const tree = exports.default({
    value: 'plumbing', onChangeText: value => { changed = value; }, onSubmit: () => { submitted++; },
    showFilterButton: true, onFilterPress: () => { filtered++; }, filtersExpanded: true,
  });
  const nodes = elements(tree);
  const input = nodes.find(node => node.type === 'Input');
  assert.equal(input.props.accessibilityLabel, resources[language].searchPlaceholder);
  assert.equal(input.props.accessibilityRole, 'search');
  assert.equal(input.props.value, 'plumbing');
  assert.equal(input.props.returnKeyType, 'search');
  assert.ok(input.props.style.minHeight >= 48);
  input.props.onChangeText('electrician'); assert.equal(changed, 'electrician');
  input.props.onSubmitEditing();
  const clear = nodes.find(node => node.type === 'Pressable' && node.props.accessibilityLabel === resources[language].search.clear);
  assert.equal(clear.props.accessibilityRole, 'button');
  assert.ok(clear.props.style.minWidth >= 48 && clear.props.style.minHeight >= 48);
  const before = submitted;
  clear.props.onPress();
  assert.equal(changed, '');
  assert.equal(submitted, before, 'clearing must not submit/navigation');
  assert.ok(focused > 0);
  const filter = nodes.find(node => node.type === 'Pressable' && node !== clear);
  assert.equal(filter.props.accessibilityLabel, resources[language].search.filters);
  assert.equal(filter.props.accessibilityState.expanded, true);
  assert.ok(filter.props.style.minWidth >= 48 && filter.props.style.minHeight >= 48);
  filter.props.onPress(); assert.ok(filtered > 0);
  assert.ok(nodes.filter(node => node.type === 'Icon').every(node => node.props.accessible === false));
  const closed = elements(exports.default({ showFilterButton: true, onFilterPress: () => {}, filtersExpanded: false }))
    .find(node => node.type === 'Pressable');
  assert.equal(closed.props.accessibilityState.expanded, false);
  assert.equal(elements(exports.default({ value: '', onChangeText: () => {} })).filter(node => node.type === 'Pressable').length, 0);
  assert.equal(elements(exports.default({ value: 'readonly', showFilterButton: true })).filter(node => node.type === 'Pressable').length, 0, 'never advertise actions without callbacks');
  const messages = elements(exports.default({ placeholder: 'Search conversations' })).find(node => node.type === 'Input');
  assert.equal(messages.props.accessibilityLabel, 'Search conversations', 'respect each caller’s context');
}
const results = readFileSync(new URL('../app/explore/search-results.tsx', import.meta.url), 'utf8');
assert.match(results, /filtersExpanded=\{showFilters\}/);
console.log('Search controls passed: EN/FR light/dark, named input, independent 48-unit clear/filter targets, expansion state, change/submit/clear/focus behavior, contextual labels and no dead controls.');
