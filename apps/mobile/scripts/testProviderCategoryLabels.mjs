import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function load(path, dependencies) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
    return dependencies[name];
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
const { getProviderCategoryLabel } = load('../utils/providerCategoryLabel.ts', { '@/constants/categories': categories });
for (language of ['en', 'fr']) {
  for (const category of categories.getCategories()) {
    const provider = Object.freeze({ profession: category.id, categoryName: category.id });
    assert.equal(getProviderCategoryLabel(provider), category.name);
    assert.equal(getProviderCategoryLabel({ profession: ` ${category.id.toUpperCase()} `, categoryName: '' }), category.name);
    assert.equal(getProviderCategoryLabel({ profession: ' ', categoryName: category.id }), category.name);
  }
  assert.equal(getProviderCategoryLabel({ profession: '  Custom professional title  ', categoryName: 'home' }), 'Custom professional title', 'preserve user-entered titles rather than silently translating/replacing them');
  assert.equal(getProviderCategoryLabel({ profession: '', categoryName: 'unknown' }), '');
  assert.equal(getProviderCategoryLabel({ profession: null, categoryName: 'home' }), resources[language].categories.home.name);
  assert.equal(getProviderCategoryLabel({ profession: 42, categoryName: [] }), '', 'malformed legacy data must not crash profile rendering');
}
language = 'en';
assert.equal(getProviderCategoryLabel({ profession: 'home', categoryName: 'home' }), resources.en.categories.home.name);
language = 'fr';
assert.equal(getProviderCategoryLabel({ profession: 'home', categoryName: 'home' }), resources.fr.categories.home.name, 'language switches must not reuse cached labels');
for (const route of ['../app/provider/[id].tsx', '../app/provider/preview.tsx']) {
  const source = readFileSync(new URL(route, import.meta.url), 'utf8');
  assert.match(source, /\{getProviderCategoryLabel\(provider\)\}/);
  assert.doesNotMatch(source, /<ThemedText>\{provider.profession\}<\/ThemedText>/);
}
console.log('Provider category labels passed: all ten IDs in EN/FR, uppercase/whitespace, category fallback, custom title preservation, runtime locale changes and both profile callers.');
