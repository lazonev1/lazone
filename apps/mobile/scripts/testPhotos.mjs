// Photos in the app: preparing one for upload, retrying, and showing people.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function load(path, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('require', 'exports', 'console', outputText)(
    (name) => (name in modules ? modules[name] : require(name)), exports, { warn() {} },
  );
  return exports;
}
const elements = (tree) => !tree || typeof tree !== 'object' ? []
  : [tree, ...[tree.props?.children].flat(Infinity).flatMap(elements)];

// ---- Preparing a photo: always JPEG, never larger than its use needs.
const resizes = [];
let picked;
const photos = load('../utils/photos.ts', {
  'expo-image-manipulator': {
    SaveFormat: { JPEG: 'jpeg' },
    ImageManipulator: { manipulate: (uri) => {
      const context = {
        resize: (size) => { resizes.push(size); return context; },
        renderAsync: async () => ({ saveAsync: async (options) => { assert.equal(options.format, 'jpeg'); return { uri: `${uri}#ready` }; } }),
      };
      return context;
    } },
  },
  'expo-image-picker': { launchImageLibraryAsync: async () => picked },
});
await photos.preparePhoto({ uri: 'wide', width: 4000, height: 3000 }, 'cover');
await photos.preparePhoto({ uri: 'tall', width: 3000, height: 4000 }, 'avatar');
await photos.preparePhoto({ uri: 'small', width: 300, height: 300 }, 'avatar');
assert.deepEqual(resizes, [{ width: 1600 }, { height: 512 }], 'a small photo is never enlarged');
picked = { canceled: true };
assert.equal(await photos.pickPhoto('avatar'), null);
picked = { canceled: false, assets: [{ uri: 'file:///photo.heic', width: 10, height: 10 }] };
assert.equal(await photos.pickPhoto('avatar'), 'file:///photo.heic#ready');

// ---- Retrying sends the same photo again, without choosing it twice.
const alerts = [];
let picks = 0;
const photoUpload = load('../hooks/usePhotoUpload.ts', {
  react: { useState: (value) => [value, () => {}], useRef: (current) => ({ current }), useCallback: (fn) => fn, useEffect: (effect) => { effect(); } },
  'react-native': { Alert: { alert: (title, message, buttons = []) => alerts.push({ message, buttons }) } },
  'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
  '@/utils/photos': { pickPhoto: async () => { picks += 1; return 'file:///chosen.jpg'; } },
});
const saved = [];
let failure = Object.assign(new Error('offline'), { code: 'storage/retry-limit-exceeded' });
const { choosePhoto } = photoUpload.usePhotoUpload('avatar', async (uri) => { saved.push(uri); if (failure) throw failure; });
await choosePhoto();
assert.equal(alerts[0].message, 'media.uploadFailed');
failure = null;
alerts[0].buttons.find((button) => button.text === 'actions.retry').onPress();
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual([picks, saved, alerts.length], [1, ['file:///chosen.jpg', 'file:///chosen.jpg'], 1]);
failure = Object.assign(new Error(), { code: 'photo/too-large' });
await choosePhoto();
assert.equal(alerts[1].message, 'media.tooLarge');
assert.equal(alerts[1].buttons.length, 1, 'retrying a photo that is too large cannot help');

// ---- A person without a photo gets initials, never a shared picture.
const state = [];
let slot = 0;
const { default: ProfilePicture, initialsOf, initialsColor, INITIALS_COLORS } = load('../components/ProfilePicture.tsx', {
  react: { useState: (initial) => { const index = slot++; return [state[index] ?? initial, (value) => { state[index] = value; }]; } },
  'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: (value) => value, absoluteFill: {} } },
  'expo-image': { Image: 'Image' },
});
assert.deepEqual(
  ['Awa Traoré', 'awa', 'Jean  Marie Édouard', '  ', ''].map(initialsOf),
  ['AT', 'A', 'JÉ', '?', '?'],
);
assert.equal(initialsColor('user-1'), initialsColor('user-1'));
assert.ok(new Set(Array.from({ length: 50 }, (_, index) => initialsColor(`user-${index}`))).size > 4, 'people get different colours');
for (const color of INITIALS_COLORS) {
  const [r, g, b] = color.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  assert.ok(1.05 / (r * 0.2126 + g * 0.7152 + b * 0.0722 + 0.05) >= 4.5, `${color} is readable under white`);
}
const show = (props) => { slot = 0; return elements(ProfilePicture({ name: 'Awa Traoré', userId: 'awa', size: 52, ...props })); };
const image = (tree) => tree.find((node) => node.type === 'Image');
const initials = (tree) => tree.find((node) => node.type === 'Text').props.children;
assert.equal(image(show({})), undefined);
assert.equal(initials(show({})), 'AT');
assert.equal(image(show({ uri: '' })), undefined);
const photo = image(show({ uri: 'https://photos/1' }));
assert.equal(photo.props.source.uri, 'https://photos/1');
assert.equal(initials(show({ uri: 'https://photos/1' })), 'AT', 'initials show while the photo loads');
photo.props.onLoad();
assert.equal(show({ uri: 'https://photos/1' }).some((node) => node.type === 'Text'), false);
photo.props.onError();
assert.equal(image(show({ uri: 'https://photos/1' })), undefined, 'a photo that cannot load falls back to initials');
assert.ok(image(show({ uri: 'https://photos/2' })), 'a new photo is tried again');

console.log('Photo preparation, retry and profile picture tests passed.');
