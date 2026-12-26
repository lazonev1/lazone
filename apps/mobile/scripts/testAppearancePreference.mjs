import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const load = (path, dependencies) => {
  const compiled = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, require: name => dependencies[name] });
  return exports;
};
let stored = 'dark';
let readFails = false;
let writeFails = false;
const nativeCalls = [];
const storage = {
  async getItem(key) { assert.equal(key, 'userAppearance'); if (readFails) throw Error('read failed'); return stored; },
  async setItem(key, value) { assert.equal(key, 'userAppearance'); if (writeFails) throw Error('write failed'); stored = value; },
};
const preference = load('../utils/appearancePreference.ts', {
  '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  'react-native': { Appearance: { setColorScheme: scheme => nativeCalls.push(scheme) } },
});
let notifications = 0;
const unsubscribe = preference.subscribeAppearance(() => notifications++);
await preference.initializeAppearance();
assert.equal(preference.getAppearancePreference(), 'dark');
assert.equal(nativeCalls.at(-1), 'dark');
let systemScheme = 'light';
const { useColorScheme: renderColorScheme } = load('../hooks/useColorScheme.ts', {
  'react-native': { useColorScheme: () => systemScheme },
  react: { useSyncExternalStore: (_subscribe, get) => get() },
  '@/utils/appearancePreference': preference,
});
assert.equal(renderColorScheme(), 'dark', 'explicit preference wins even if native events are delayed');
await preference.saveAppearance('light');
assert.equal(stored, 'light');
assert.equal(renderColorScheme(), 'light');
assert.equal(notifications, 2);
await preference.saveAppearance('system');
assert.equal(nativeCalls.at(-1), 'unspecified');
systemScheme = 'dark';
assert.equal(renderColorScheme(), 'dark');
systemScheme = 'light';
assert.equal(renderColorScheme(), 'light');
writeFails = true;
await assert.rejects(preference.saveAppearance('dark'));
assert.equal(preference.getAppearancePreference(), 'system');
assert.equal(nativeCalls.length, 3);
unsubscribe();
stored = 'invalid';
await preference.initializeAppearance();
assert.equal(nativeCalls.at(-1), 'unspecified');
assert.equal(notifications, 3);
readFails = true;
await preference.initializeAppearance();
assert.equal(preference.getAppearancePreference(), 'system');
assert.equal(JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo.userInterfaceStyle, 'automatic');
console.log('Appearance preference checks passed: persistence, invalid/read-failure fallback, save failure, system mode, explicit override, and subscriber cleanup.');
