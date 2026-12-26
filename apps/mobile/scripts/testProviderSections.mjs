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
    if (name === 'react/jsx-runtime') return require(name);
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports);
  return exports;
}
const slots = []; let cursor = 0; let effect; let preferenceChanged; let removed = 0;
const { useProviderSections } = load('../hooks/useProviderSections.ts', {
  react: { useRef: value => slots[cursor++] ??= { current: value }, useEffect: callback => { effect = callback; } },
  'react-native': { AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: (name, callback) => { assert.equal(name, 'reduceMotionChanged'); preferenceChanged = callback; return { remove: () => { removed++; } }; },
  } },
});
const HookHarness = id => { cursor = 0; return useProviderSections(id); };
const event = (y = 0, height = 48) => ({ nativeEvent: { layout: { y, height } } });
const positions = [];
let navigation = HookHarness('one');
navigation.scrollRef.current = { scrollTo: value => positions.push(value) };
navigation.scrollToSection('about'); assert.equal(positions.length, 0, 'wait for measurements');
navigation.onTabsLayout(event());
navigation.onSectionLayout('about', event(400));
navigation.onSectionLayout('portfolio', event(700));
navigation.onSectionLayout('reviews', event(1200));
navigation.scrollToSection('reviews');
assert.deepEqual(positions.at(-1), { y: 1152, animated: false }, 'default to reduced motion until resolved');
const cleanup = effect();
preferenceChanged(true);
await Promise.resolve();
navigation.scrollToSection('reviews');
assert.equal(positions.at(-1).animated, false, 'late initial preference must not overwrite a newer system event');
preferenceChanged(false);
for (const [section, y] of [['about', 352], ['portfolio', 652], ['reviews', 1152], ['about', 352], ['reviews', 1152]]) {
  navigation.scrollToSection(section);
  assert.deepEqual(positions.at(-1), { y, animated: true }, 'repeat navigation must use content coordinates, not current screen position');
}
navigation.onTabsLayout(event(0, 80));
navigation.scrollToSection('about'); assert.equal(positions.at(-1).y, 320, 'remeasured header height must clear larger labels');
navigation.onSectionLayout('reviews', event(1800));
navigation.scrollToSection('reviews'); assert.equal(positions.at(-1).y, 1720, 'expanded content must refresh anchors');
navigation.onSectionLayout('about', event(20));
navigation.scrollToSection('about'); assert.equal(positions.at(-1).y, 0, 'never scroll to negative offsets');
for (const invalid of [NaN, Infinity, -1]) navigation.onSectionLayout('reviews', event(invalid));
navigation.scrollToSection('reviews'); assert.equal(positions.at(-1).y, 1720);
preferenceChanged(true); navigation.scrollToSection('reviews'); assert.equal(positions.at(-1).animated, false);
const beforeSwitch = positions.length;
navigation = HookHarness('two'); navigation.scrollToSection('reviews'); assert.equal(positions.length, beforeSwitch, 'never reuse anchors from another provider');
navigation.onTabsLayout(event()); navigation.scrollToSection('reviews'); assert.equal(positions.length, beforeSwitch);
navigation.onSectionLayout('reviews', event(600)); navigation.scrollToSection('reviews'); assert.equal(positions.at(-1).y, 552);
navigation.scrollRef.current = null; navigation.scrollToSection('reviews');
cleanup(); assert.equal(removed, 1);

let scheme = 'light'; let language = 'en'; let chosen;
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale,
  JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/provider.json`, import.meta.url), 'utf8')),
]));
const { ProviderSectionTabs } = load('../components/provider/ProviderSectionTabs.tsx', {
  'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', StyleSheet: { create: value => value }, useColorScheme: () => scheme },
  'react-i18next': { useTranslation: () => ({ t: key => key.split('.').reduce((value, part) => value[part], resources[language]) }) },
  '@/constants/Colors': { Colors: { light: { background: '#fff' }, dark: { background: '#151718' } } },
});
for (language of ['en', 'fr']) for (scheme of ['light', 'dark']) {
  const tree = ProviderSectionTabs({ onSelect: section => { chosen = section; }, onLayout: () => {} });
  assert.equal(tree.props.children.length, 3);
  for (const [index, section] of ['about', 'portfolio', 'reviews'].entries()) {
    const button = tree.props.children[index];
    assert.equal(button.props.accessibilityRole, 'button');
    assert.equal(button.props.accessibilityLabel, resources[language].profile[section]);
    assert.ok(button.props.style({ pressed: false })[0].minHeight >= 48);
    assert.ok(button.props.style({ pressed: false })[0].minWidth >= 48);
    button.props.onPress(); assert.equal(chosen, section);
    assert.equal(button.props.children.props.numberOfLines, undefined);
  }
}

function collect(node, predicate) {
  const result = predicate(node) ? [node] : [];
  ts.forEachChild(node, child => { result.push(...collect(child, predicate)); });
  return result;
}
for (const [path, expectedIndex] of [['../app/provider/[id].tsx', 4], ['../app/provider/preview.tsx', 3]]) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(ast.parseDiagnostics.length, 0);
  const scroll = collect(ast, node => ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'ScrollView')
    .find(node => node.openingElement.attributes.properties.some(property => property.name?.getText(ast) === 'stickyHeaderIndices'));
  assert.ok(scroll);
  assert.ok(scroll.openingElement.attributes.properties.some(property => property.name?.getText(ast) === 'contentContainerStyle'), 'padding belongs to content, not the sticky viewport');
  const children = scroll.children.filter(node => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node));
  const tabs = children.map((node, index) => ({ node, index })).filter(({ node }) => (node.openingElement?.tagName ?? node.tagName).getText(ast) === 'ProviderSectionTabs');
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].index, expectedIndex, 'native sticky index must identify the actual direct child');
  const sticky = scroll.openingElement.attributes.properties.find(property => property.name?.getText(ast) === 'stickyHeaderIndices');
  assert.equal(sticky.initializer.expression.elements[0].text, String(expectedIndex));
  assert.doesNotMatch(source, /tabsRowSticky|pageY\s*-\s*100|stickyHeaderOpacity/);
  for (const section of ['about', 'portfolio', 'reviews']) assert.ok(source.includes(`onSectionLayout('${section}', event)`));
}
console.log('Provider sections passed: repeated/expanded/measured anchor navigation, provider isolation, reduced motion/cleanup, EN/FR light/dark named 48-unit controls, and exact single native sticky-child placement in visitor and owner routes.');
