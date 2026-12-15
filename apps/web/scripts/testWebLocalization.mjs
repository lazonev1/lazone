// French and English must have the same keys and placeholders, with no blanks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = name => JSON.parse(readFileSync(new URL(`../src/locales/${name}.json`, import.meta.url), 'utf8'));

function leaves(resource, prefix = '') {
  const result = {};
  for (const [key, value] of Object.entries(resource)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      assert.ok(value.trim(), `${path} must not be blank`);
      result[path] = value;
    } else {
      assert.ok(value && typeof value === 'object' && !Array.isArray(value), `${path} must be a string or object`);
      Object.assign(result, leaves(value, path));
    }
  }
  return result;
}
const placeholders = value => [...value.matchAll(/{{\s*(\w+)\s*}}/g)].map(match => match[1]).sort();

const fr = leaves(load('fr'));
const en = leaves(load('en'));
assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort(), 'FR/EN keys differ');
for (const key of Object.keys(fr)) assert.deepEqual(placeholders(en[key]), placeholders(fr[key]), `${key}: placeholders differ`);
console.log(`Web localization passed: ${Object.keys(fr).length} keys in French and English.`);
