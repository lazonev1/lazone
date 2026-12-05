import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const compiled = ts.transpileModule(readFileSync(new URL('../components/ui/Toast.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
let refs = [];
let cursor = 0;
let cleanup;
let effect;
let language = 'en';
let dismissed = 0;
let nextTimer = 0;
const timers = new Map();
const animations = [];
const announced = [];
const resources = Object.fromEntries(['en', 'fr'].map(locale => [locale,
  JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/common.json`, import.meta.url), 'utf8')).toast,
]));
const exports = {};
runInNewContext(`(function(require, exports) { ${compiled}\n})`, {
  setTimeout: (fn, duration) => { timers.set(++nextTimer, { fn, duration }); return nextTimer; },
  clearTimeout: id => timers.delete(id),
})(name => {
  if (name === 'react') return {
    useRef: value => refs[cursor++] ?? (refs[cursor - 1] = { current: value }),
    useCallback: callback => callback,
    useEffect: callback => { effect = callback; },
  };
  if (name === 'react-native') return {
    View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
    StyleSheet: { create: styles => styles }, useWindowDimensions: () => ({ height: 480 }),
    useAnimatedValue: () => ({ stopAnimation() {} }),
    AccessibilityInfo: { announceForAccessibility: message => announced.push(message) },
    Animated: { View: 'AnimatedView', Value: class { stopAnimation() {} },
      timing: () => ({}), spring: () => ({}), parallel: () => ({ start: callback => { if (callback) animations.push(callback); } }),
    },
  };
  if (name === '@expo/vector-icons') return { Ionicons: 'Icon' };
  if (name === '@/components/ThemedText') return { ThemedText: 'Text' };
  if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ bottom: 34 }) };
  if (name === 'react-i18next') return { useTranslation: () => ({ t: key => resources[language][key.split('.')[1]] }) };
  return require(name);
}, exports);

function render(props) {
  cleanup?.();
  cursor = 0;
  const tree = exports.default({ onDismiss: () => { dismissed++; }, ...props });
  cleanup = effect();
  return tree;
}
function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...[tree.props?.children].flat(Infinity).flatMap(elements)];
}
const find = (tree, type) => elements(tree).find(node => node.type === type);
for (language of ['en', 'fr']) {
  cleanup?.(); refs = []; timers.clear(); dismissed = 0;
  const message = 'A long error with recovery instructions. '.repeat(20);
  let tree = render({ visible: true, message, type: 'error' });
  assert.equal(timers.size, 0, 'errors must not disappear automatically');
  assert.equal(find(tree, 'Text').props.children, message);
  assert.equal(find(tree, 'Text').props.numberOfLines, undefined, 'never truncate recovery instructions');
  assert.equal(find(tree, 'ScrollView').props.style.maxHeight, 168, 'long text stays within the viewport');
  const close = find(tree, 'Pressable');
  assert.equal(close.props.accessibilityLabel, resources[language].dismiss);
  assert.equal(close.props.accessibilityRole, 'button');
  assert.ok(close.props.style.minWidth >= 48 && close.props.style.minHeight >= 48);
  assert.equal(announced.at(-1), message);
  close.props.onPress(); close.props.onPress();
  animations.at(-1)({ finished: true });
  assert.equal(dismissed, 1, 'duplicate dismiss taps run only one dismissal');
  tree = render({ visible: true, message: 'Saved', type: 'success' });
  assert.ok([...timers.values()][0].duration >= 5000);
  [...timers.values()][0].fn();
  const oldDismiss = animations.at(-1);
  tree = render({ visible: true, message: 'New error', type: 'error' });
  oldDismiss({ finished: true });
  assert.equal(dismissed, 1, 'an old animation cannot dismiss a newer message');
  assert.equal(timers.size, 0, 'replacement cancels the old timer');
  render({ visible: true, message: 'Another success', type: 'success' });
  const alreadyQueuedTimer = [...timers.values()][0].fn;
  render({ visible: true, message: 'Must remain visible', type: 'error' });
  const animationsBeforeStaleTimer = animations.length;
  alreadyQueuedTimer();
  assert.equal(animations.length, animationsBeforeStaleTimer, 'a canceled timer already in the event queue cannot hide its replacement');
  for (const duration of [NaN, Infinity, -1]) {
    render({ visible: true, message: 'Information', type: 'info', duration });
    const timeout = [...timers.values()][0].duration;
    assert.ok(Number.isFinite(timeout) && timeout >= 5000, 'invalid duration must not cause immediate dismissal');
  }
  assert.equal(render({ visible: false, message: '' }), null);
}
cleanup?.();
assert.equal(timers.size, 0);
console.log('Toast checks passed: persistent errors, readable long text, bounded scrolling, EN/FR accessible dismiss, announcements, timer cleanup, and stale-dismiss protection.');
