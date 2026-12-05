import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../components/account/BottomPopup.tsx', import.meta.url), 'utf8');
const editor = readFileSync(new URL('../components/account/EditInfoPopup.tsx', import.meta.url), 'utf8');
assert.doesNotMatch(editor, /<ScrollView\b/, 'account editing must use the sheet scroller, not nest another vertical scroller');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
let height = 600;
let scheme = 'light';
let language = 'en';
let reduced = true;
let headerHeight = 64;
let contentHeight = 2000;
let stateIndex = 0;
let effect;
let listener;
let removed = 0;
let closed = 0;
const focused = [];
const platform = { OS: 'ios' };
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale,
  JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/common.json`, import.meta.url), 'utf8')).sheet,
]));
const exports = {};
runInNewContext(`(function(require, exports) { ${compiled}\n})`)(name => {
  if (name === 'react') return {
    useRef: value => ({ current: value }), useState: () => [
      [reduced, value => { reduced = value; }],
      [headerHeight, value => { headerHeight = value; }],
      [contentHeight, value => { contentHeight = value; }],
    ][stateIndex++],
    useEffect: callback => { effect = callback; },
  };
  if (name === 'react-native') return {
    ...Object.fromEntries(['KeyboardAvoidingView', 'Modal', 'Pressable', 'ScrollView', 'Text', 'View'].map(key => [key, key])),
    Platform: platform, StyleSheet: { create: styles => styles, absoluteFillObject: { position: 'absolute' } },
    useWindowDimensions: () => ({ height }), useColorScheme: () => scheme,
    findNodeHandle: target => target,
    AccessibilityInfo: {
      addEventListener: (event, callback) => { assert.equal(event, 'reduceMotionChanged'); listener = callback; return { remove: () => { removed++; } }; },
      isReduceMotionEnabled: async () => false,
      setAccessibilityFocus: node => focused.push(node),
    },
  };
  if (name === '@expo/vector-icons') return { Ionicons: 'Icon' };
  if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ top: 44, bottom: 34 }) };
  if (name === 'react-i18next') return { useTranslation: () => ({ t: key => resources[language][key.split('.')[1]] }) };
  if (name === '@/constants/Colors') return { Colors: { light: { text: '#111', background: '#fff' }, dark: { text: '#fff' } } };
  return require(name);
}, exports);
function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...[tree.props?.children].flat(Infinity).flatMap(elements)];
}
const find = (tree, type) => elements(tree).find(node => node.type === type);
const render = props => { stateIndex = 0; return exports.BottomPopup(props); };
let selected = false;
const children = Array.from({ length: 100 }, (_, index) => ({ type: 'Button', props: { title: `Row ${index}`, onPress: () => { selected = true; } } }));
for (language of ['en', 'fr']) {
  for (platform.OS of ['ios', 'android']) {
    height = 320; scheme = 'dark'; reduced = true;
    headerHeight = 64; contentHeight = 2000;
    let tree = render({ visible: true, onClose: () => { closed++; }, title: 'A long translated title', children });
    assert.equal(tree.props.visible, true);
    assert.equal(tree.props.animationType, 'none');
    assert.equal(find(tree, 'KeyboardAvoidingView').props.behavior, platform.OS === 'ios' ? 'padding' : 'height');
    assert.equal(find(tree, 'KeyboardAvoidingView').props.style[1].paddingTop, 60, 'keyboard must not push the header into the status bar');
    const panel = elements(tree).find(node => node.props.accessibilityViewIsModal);
    assert.equal(panel.props.style[1].maxHeight, 260);
    assert.equal(panel.props.style[1].height, 260);
    assert.equal(panel.props.style[1].paddingBottom, 34);
    assert.equal(panel.props.style[1].backgroundColor, '#1c1c1e');
    const body = find(tree, 'ScrollView');
    assert.equal(body.props.children.length, 100);
    assert.equal(body.props.keyboardShouldPersistTaps, 'handled');
    assert.equal(body.props.keyboardDismissMode, 'on-drag');
    body.props.children[99].props.onPress(); assert.ok(selected);
    elements(tree).find(node => node.props.onLayout).props.onLayout({ nativeEvent: { layout: { height: 96 } } });
    body.props.onContentSizeChange(300, 100);
    const compact = render({ visible: true, onClose: () => {}, title: 'Title', children });
    assert.equal(elements(compact).find(node => node.props.accessibilityViewIsModal).props.style[1].height, 230, 'short content sizes to its measured header/body/safe area');
    const close = elements(tree).find(node => node.props.accessibilityRole === 'button');
    assert.equal(close.props.accessibilityLabel, resources[language].close);
    assert.ok(close.props.style.minWidth >= 48 && close.props.style.minHeight >= 48);
    assert.ok(!elements(body).includes(close), 'close control must stay outside the scrolling body');
    const start = closed;
    close.props.onPress(); tree.props.onRequestClose(); panel.props.onAccessibilityEscape();
    elements(tree).find(node => node.type === 'Pressable' && node.props.accessible === false).props.onPress();
    assert.equal(closed, start + 4);
    const heading = find(tree, 'Text'); heading.props.ref.current = 77; tree.props.onShow();
    assert.equal(focused.at(-1), 77);
    const cleanup = effect();
    listener(true); await Promise.resolve();
    assert.equal(reduced, true, 'a late initial preference cannot overwrite a newer system event');
    cleanup();
    height = 900; scheme = 'light'; reduced = false;
    tree = render({ visible: false, onClose: () => {}, title: 'Title', children });
    assert.equal(tree.props.visible, false);
    assert.equal(tree.props.animationType, 'slide');
    assert.equal(elements(tree).find(node => node.props.accessibilityViewIsModal).props.style[1].maxHeight, 840);
  }
}
assert.equal(removed, 4);
console.log('BottomPopup checks passed: 100 children/last action, bounded responsive viewport, safe area, keyboard behavior, fixed accessible close, back/backdrop/escape, heading focus, reduced motion, and EN/FR.');
