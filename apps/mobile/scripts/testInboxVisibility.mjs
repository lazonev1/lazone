import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Exercise the actual inbox repository subscription without connecting to
// shared development accounts or writing any messages.
const compiled = ts.transpileModule(
  readFileSync(new URL('../repositories/messageRepository.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const listeners = new Map();
const history = new Map();
const summaries = new Map();
const fallbackReads = [];
const unreadReads = [];
let failure;
const timestamp = date => ({ toDate: () => new Date(date) });
const message = (senderId, text, createdAt) => ({ senderId, text, createdAt: timestamp(createdAt) });
const participants = { a: { name: 'Requester' }, b: { name: 'Provider' } };
const conversation = (id, extra = {}) => ({
  _id: id, participants: ['a', 'b'], participantDetails: participants,
  lastRead: {}, typing: {}, updatedAt: timestamp('2026-12-01T00:00:00Z'), ...extra,
});
const repo = {};
runInNewContext(`(function(require, exports) { ${compiled}\n})`, { console: { error() {} } })(name => ({
  'firebase/firestore': {
    getDoc: async ref => ({ exists: () => summaries.has(ref), data: () => summaries.get(ref) }),
    collection: (_db, ...path) => path,
    getDocs: async path => {
      unreadReads.push(path[1]);
      return { docs: (history.get(path[1]) ?? []).map(value => ({ data: () => value })) };
    },
    query: value => value,
    where: () => {},
  },
  '@/backend/main/src/config/firebase': { db: {}, COLLECTIONS: { CONVERSATIONS: 'conversations', MESSAGES: 'messages' } },
  '@/backend/main/src/services/conversationService': {
    getConversations: (uid, update) => { listeners.set(uid, update); return () => listeners.delete(uid); },
    getMessagePage: async (id, limit) => {
      fallbackReads.push({ id, limit });
      if (id === failure) throw new Error('history read failed');
      return { messages: (history.get(id) ?? []).slice(-limit) };
    },
  },
})[name], repo);

const rows = new Map();
const errors = new Map();
const unsubscribe = ['a', 'b'].map(uid =>
  repo.subscribeToConversationsList(uid, value => rows.set(uid, value), error => errors.set(uid, error)));
const emit = async records => {
  await Promise.all([...listeners.values()].map(update => update(records)));
};
const ids = uid => Array.from(rows.get(uid), row => row._id);
const draft = conversation('draft', { typing: { a: true } });
await emit([draft]);
assert.deepEqual(ids('a'), []);
assert.deepEqual(ids('b'), [], 'typing or opening a conversation must not expose it to the other participant');
assert.equal(unreadReads.length, 0, 'empty records need no unread-count scan');

// Only a confirmed message is published; both live inboxes update together.
const first = message('a', 'Hello', '2026-12-03T12:00:00Z');
history.set('draft', [first]);
summaries.set('first-message', first);
await emit([{ ...draft, lastMessage: 'first-message' }]);
assert.deepEqual(ids('a'), ['draft']);
assert.deepEqual(ids('b'), ['draft']);
assert.equal(rows.get('a')[0].lastMessage.isFromMe, true);
assert.equal(rows.get('b')[0].lastMessage.isFromMe, false);
assert.equal(rows.get('b')[0].unreadCount, 1);

// Existing legacy history survives a missing summary, even if the old
// conversation updatedAt timestamp is newer than the actual last message.
const legacy = conversation('legacy', { updatedAt: timestamp('2026-12-10T12:00:00Z') });
history.set('legacy', [message('b', 'Existing history', '2026-12-02T12:00:00Z')]);
const brokenPointer = conversation('broken-summary', { lastMessage: 'missing-reference' });
history.set('broken-summary', [message('a', 'Recovered preview', '2026-12-04T00:00:00Z')]);
const blankLegacy = conversation('blank-legacy');
history.set('blank-legacy', [message('b', '', '2026-11-30T00:00:00Z')]);
await emit([legacy, brokenPointer, blankLegacy, { ...draft, lastMessage: 'first-message' }, conversation('empty')]);
assert.deepEqual(ids('a'), ['broken-summary', 'draft', 'legacy', 'blank-legacy']);
assert.deepEqual(ids('b'), ids('a'));
assert.ok(fallbackReads.every(read => read.limit === 1), 'legacy existence checks must be bounded');
assert.ok(!unreadReads.includes('empty'));
assert.ok(rows.get('a').some(row => row.lastMessage.text === 'Existing history'));
failure = 'legacy';
await emit([legacy]);
assert.ok(errors.get('a') && errors.get('b'), 'lookup failures must not masquerade as an empty inbox');
assert.deepEqual(ids('a'), ['broken-summary', 'draft', 'legacy', 'blank-legacy'], 'failed refresh retains the previously delivered list');
unsubscribe.forEach(stop => stop());
assert.equal(listeners.size, 0);
console.log('Inbox visibility checks passed: no unsent or typing-only rows, first committed message on both sides, unread counts, legacy recovery, chronological order and failed refresh.');
