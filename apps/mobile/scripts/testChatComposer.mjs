import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../app/messages/[id].tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('chat.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
assert.equal(ast.parseDiagnostics.length, 0);
assert.doesNotMatch(source, /requestRecordingPermissionsAsync|useAudioRecorder|handleVoiceRecord|chat\.comingSoon|chat\.addAttachment/);
assert.match(source, /onChangeText=\{handleTextChange\}/);
assert.match(source, /onPress=\{handleSendMessage\}/);
assert.match(source, /disabled=\{!messageText\.trim\(\)\}/);
assert.match(source, /accessibilityState=\{\{ disabled: !messageText\.trim\(\) \}\}/);
assert.match(source, /sendButton: \{[\s\S]*?width: 48,\s*height: 48,/);
assert.match(source, /onRetry=\{item\.message\.deliveryStatus === 'failed'/);
assert.match(source, /useEffect\(\(\) => clearTyping, \[clearTyping\]\)/);
console.log('Chat composer contracts passed: real text send, disabled empty action, accessible target, retry, typing cleanup, no simulated media delivery.');
