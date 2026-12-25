import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

function collect(node, predicate) {
  const found = predicate(node) ? [node] : [];
  ts.forEachChild(node, child => { found.push(...collect(child, predicate)); });
  return found;
}
function readRoute(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal(ast.parseDiagnostics.length, 0);
  return ast;
}
const visitor = readRoute('../app/provider/[id].tsx');
const owner = readRoute('../app/provider/preview.tsx');
const strings = ast => collect(ast, ts.isStringLiteral).map(node => node.text);
const buttons = ast => collect(ast, node => (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(ast) === 'Button');
const attribute = (node, name) => node.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText() === name);

for (const ast of [visitor, owner]) {
  assert.ok(!strings(ast).includes('profile.follow'), 'do not advertise unsupported follow behavior');
  for (const button of buttons(ast)) {
    const handler = attribute(button, 'onPress')?.initializer?.expression;
    assert.ok(!(handler && ts.isArrowFunction(handler) && ts.isBlock(handler.body) && handler.body.statements.length === 0), 'profile buttons must not expose empty handlers');
  }
}
assert.ok(!strings(owner).includes('profile.message'), 'an owner preview must not offer a fake self-message action');
assert.ok(strings(owner).includes('preview.editProfile'), 'keep the functional owner editor');
const message = buttons(visitor).find(button => strings(attribute(button, 'label')).includes('profile.message'));
assert.ok(message, 'visitors must retain the message action');
const handler = attribute(message, 'onPress').initializer.expression;
const calls = collect(handler, ts.isCallExpression).map(call => call.expression.getText(visitor));
assert.ok(calls.includes('requireAuth'), 'messaging still requires sign-in');
assert.ok(calls.includes('messageRepository.findOrCreateConversation'), 'messaging still creates/loads the canonical conversation');
assert.ok(calls.includes('router.push'), 'messaging still navigates to the conversation');
assert.ok(calls.includes('showToast'), 'messaging failures retain feedback');
const visitorCalls = collect(visitor, ts.isCallExpression).map(call => call.expression.getText(visitor));
assert.ok(visitorCalls.includes('toggleBookmark'), 'saving a provider remains available');
for (const locale of ['en', 'fr']) {
  const resource = JSON.parse(readFileSync(new URL(`../localization/locales/${locale}/provider.json`, import.meta.url), 'utf8'));
  assert.equal(resource.profile.follow, undefined);
  assert.ok(resource.profile.message && resource.preview.editProfile);
}
console.log('Provider action source-contract checks passed: no fake Follow/self-message controls, no empty Button handlers, preserved visitor messaging/auth/error recovery, bookmarks, owner editing, and EN/FR copy.');
