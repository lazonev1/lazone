import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../hooks/useBookingFieldVisibility.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports, require: () => ({}) });
const { focusedFieldOffset } = exports;

// Visible rows remain stationary, including when moving between visible inputs.
assert.equal(focusedFieldOffset(100, 200, 50, 100, 500), 100);
assert.equal(focusedFieldOffset(100, 440, 48, 100, 500), 100);
// A clipped second/last row scrolls only enough to expose the field.
assert.equal(focusedFieldOffset(100, 470, 50, 100, 500), 132);
assert.equal(focusedFieldOffset(100, 80, 50, 100, 500), 68);
assert.equal(focusedFieldOffset(10, 70, 50, 100, 500), 0);
// Long multiline fields align their top; a collapsed viewport never scrolls.
assert.equal(focusedFieldOffset(200, 150, 450, 100, 500), 238);
assert.equal(focusedFieldOffset(200, 150, 50, 100, 110), 200);

const form = readFileSync(new URL('../components/booking/BookingRequestForm.tsx', import.meta.url), 'utf8');
assert.doesNotMatch(form, /scrollToEnd|keyboardVerticalOffset/);
assert.match(form, /automaticallyAdjustKeyboardInsets/);
assert.match(form, /lastChecklistInput\.current\?\.focus\(\)/);
assert.equal((form.match(/onFocus=\{revealFocusedField\}/g) ?? []).length, 3);
console.log('Booking field visibility: focused rows, clipped viewport, long input, and form wiring passed.');
