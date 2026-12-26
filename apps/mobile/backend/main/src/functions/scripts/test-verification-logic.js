// Verification rules without Firebase: business days, document lists, call
// times and completeness.
const assert = require('node:assert/strict');
// These tests choose their own window, whatever the functions' .env says.
process.env.VERIFICATION_REVIEW_HOURS = '48';
const { addBusinessDays } = require('../verification/businessDays');
const {
  DOCUMENT_LIMITS, InvalidInput, applicableChecks, callWindowMs, missingRequirements, parseCallSlots, parseDocumentList,
} = require('../verification/requirements');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Benin time is UTC+1: 09:00 in Cotonou is 08:00Z.
const benin = (isoDate, hour = 9) => new Date(`${isoDate}T${String(hour - 1).padStart(2, '0')}:00:00Z`);
const beninDate = date => new Date(date.getTime() + HOUR).toISOString().slice(0, 10);

// Business days: Monday 2027-01-04 to Sunday 2027-01-10.
assert.equal(beninDate(addBusinessDays(benin('2027-01-04'), 7)), '2027-01-13', 'Mon + 7 = Wed next week');
assert.equal(beninDate(addBusinessDays(benin('2027-01-08'), 1)), '2027-01-11', 'Fri + 1 = Mon');
assert.equal(beninDate(addBusinessDays(benin('2027-01-09'), 1)), '2027-01-11', 'Sat + 1 = Mon');
assert.equal(beninDate(addBusinessDays(benin('2027-01-10'), 7)), '2027-01-19', 'Sun + 7 = Tue a week later');
assert.equal(beninDate(addBusinessDays(benin('2027-01-08'), 5)), '2027-01-15', 'Fri + 5 = next Fri');
assert.equal(addBusinessDays(benin('2027-01-04', 14), 2).getTime() - benin('2027-01-04', 14).getTime(), 2 * DAY, 'same clock time');
assert.equal(addBusinessDays(benin('2027-01-04'), 0).getTime(), benin('2027-01-04').getTime());
// 23:30 Friday in Benin is still Friday there (22:30Z), though UTC midnight is close.
assert.equal(beninDate(addBusinessDays(new Date('2027-01-08T22:30:00Z'), 1)), '2027-01-11', 'late Friday in Benin');
// 00:30 Saturday in Benin is 23:30Z Friday: Benin's calendar decides.
assert.equal(beninDate(addBusinessDays(new Date('2027-01-08T23:30:00Z'), 1)), '2027-01-11', 'early Saturday in Benin');
assert.throws(() => addBusinessDays(new Date(), -1));
assert.throws(() => addBusinessDays(new Date(), 1.5));

// Document lists.
const reason = fn => { try { fn(); } catch (error) { assert.ok(error instanceof InvalidInput); return error.reason; } return null; };
const id = n => `doc${String(n).padStart(6, '0')}`;
assert.deepEqual(parseDocumentList([{ id: id(1), kind: 'passport', extra: 1 }]), [{ id: id(1), kind: 'passport' }]);
assert.deepEqual(parseDocumentList([]), []);
assert.equal(reason(() => parseDocumentList('x')), 'documents_invalid');
assert.equal(reason(() => parseDocumentList([{ id: 'short', kind: 'selfie' }])), 'documents_invalid');
assert.equal(reason(() => parseDocumentList([{ id: '../escape1', kind: 'selfie' }])), 'documents_invalid');
assert.equal(reason(() => parseDocumentList([{ id: id(1), kind: 'tax_return' }])), 'documents_invalid');
assert.equal(reason(() => parseDocumentList([{ id: id(1), kind: 'selfie' }, { id: id(1), kind: 'ifu' }])), 'documents_invalid');
assert.equal(reason(() => parseDocumentList([{ id: id(1), kind: 'selfie' }, { id: id(2), kind: 'selfie' }])), 'too_many_documents');
const maxQualifications = Array.from({ length: DOCUMENT_LIMITS.qualification }, (_, n) => ({ id: id(n), kind: 'qualification' }));
assert.equal(parseDocumentList(maxQualifications).length, DOCUMENT_LIMITS.qualification);
assert.equal(reason(() => parseDocumentList([...maxQualifications, { id: id(99), kind: 'qualification' }])), 'too_many_documents');

// Call times: 2-3 distinct times, at least an hour ahead, within the review window.
const now = new Date('2027-01-04T08:00:00Z');
const at = ms => now.getTime() + ms;
assert.deepEqual(parseCallSlots([at(2 * DAY), at(DAY)], now).map(slot => slot.getTime()), [at(DAY), at(2 * DAY)], 'sorted');
assert.deepEqual(parseCallSlots([], now), []);
assert.equal(reason(() => parseCallSlots([at(DAY), at(DAY + HOUR), at(DAY + 2 * HOUR), at(DAY + 3 * HOUR)], now)), 'call_slots_invalid', 'four slots');
assert.equal(reason(() => parseCallSlots([at(30 * 60 * 1000)], now)), 'call_slots_invalid', 'less than an hour ahead');
assert.equal(reason(() => parseCallSlots([at(2 * DAY + 1)], now)), 'call_slots_invalid', 'after the review window');
assert.equal(parseCallSlots([at(6 * DAY)], now, 7 * DAY).length, 1, 'a longer window allows later times');
assert.equal(reason(() => parseCallSlots([at(DAY), at(DAY)], now)), 'call_slots_invalid', 'duplicates');
assert.equal(reason(() => parseCallSlots(['tomorrow'], now)), 'call_slots_invalid', 'not a number');
assert.equal(reason(() => parseCallSlots('x', now)), 'call_slots_invalid');

// Completeness: identity (ID card both sides, or passport), selfie, 2 call times, consent.
const doc = kind => ({ id: `${kind}-0001`, kind });
const complete = {
  documents: [doc('id_front'), doc('id_back'), doc('selfie')],
  callSlots: [new Date(at(DAY)), new Date(at(2 * DAY))],
  consentAt: now,
};
assert.deepEqual(missingRequirements(complete, now), []);
assert.deepEqual(missingRequirements({ ...complete, documents: [doc('passport'), doc('selfie')] }, now), [], 'passport instead of ID card');
assert.deepEqual(missingRequirements({ ...complete, documents: [doc('id_front'), doc('selfie')] }, now), ['identity'], 'one side only');
assert.deepEqual(missingRequirements({ ...complete, documents: [doc('passport')] }, now), ['selfie']);
assert.deepEqual(missingRequirements({ ...complete, callSlots: [new Date(at(DAY))] }, now), ['call_slots']);
assert.deepEqual(missingRequirements({ ...complete, consentAt: null }, now), ['consent']);
assert.deepEqual(missingRequirements({}, now), ['identity', 'selfie', 'call_slots', 'consent']);
assert.deepEqual(missingRequirements({ ...complete, callSlots: [new Date(at(DAY)), new Date(at(9 * DAY))] }, now), ['call_slots'], 'saved under a longer window');
// Answering a change request: the review time left, but a day at least.
const left = hours => callWindowMs({ status: 'changes_requested', reviewRemainingMs: hours * HOUR });
assert.deepEqual([callWindowMs(null), left(38), left(5), left(-3)], [48 * HOUR, 38 * HOUR, DAY, DAY]);
// Business registration and qualifications are optional.
assert.deepEqual(missingRequirements({ ...complete, documents: [...complete.documents, doc('ifu'), doc('qualification')] }, now), []);
// Call times that have passed since saving no longer count; Firestore Timestamps are read too.
const later = new Date(at(DAY + 30 * 60 * 1000));
assert.deepEqual(missingRequirements(complete, later), ['call_slots'], 'a slot passed');
const timestamp = date => ({ toDate: () => date });
assert.deepEqual(missingRequirements({ ...complete, callSlots: complete.callSlots.map(timestamp) }, now), []);

// Checks: identity and the call always; the others only with documents.
assert.deepEqual(applicableChecks(complete), ['identity', 'selfie', 'call']);
assert.deepEqual(applicableChecks({ documents: [doc('passport'), doc('rccm')] }), ['identity', 'selfie', 'business', 'call']);
assert.deepEqual(applicableChecks({ documents: [doc('qualification')] }), ['identity', 'selfie', 'qualifications', 'call']);

// The review window is one setting; the alert follows it.
const { reviewAlertMs, reviewWindowMs } = require('../verification/config');
assert.deepEqual([reviewWindowMs(), reviewAlertMs()], [48 * HOUR, 12 * HOUR]);
process.env.VERIFICATION_REVIEW_HOURS = '336';
assert.deepEqual([reviewWindowMs(), reviewAlertMs(), callWindowMs(null)], [14 * DAY, 84 * HOUR, 14 * DAY], 'all follow the setting');
delete process.env.VERIFICATION_REVIEW_HOURS;
assert.throws(reviewWindowMs, /VERIFICATION_REVIEW_HOURS/, 'no hidden default');
process.env.VERIFICATION_REVIEW_HOURS = '48';

// Change requests: what was asked for must change; call times only if needed.
const asked = (items, documentIds, extra = {}) => ({
  ...complete, status: 'changes_requested', changeRequests: [{ items, documentIds }], ...extra,
});
const idCard = ['id_back-0001', 'id_front-0001'];
assert.deepEqual(missingRequirements(asked(['identity'], { identity: idCard }), now), ['identity'], 'nothing replaced');
assert.deepEqual(missingRequirements(asked(['identity'], { identity: ['id_back-0001', 'old-front-1'] }), now), [], 'one side replaced');
assert.deepEqual(missingRequirements(asked(['qualifications'], { qualifications: [] }), now), ['qualifications'], 'nothing added');
assert.deepEqual(missingRequirements(asked(['business'], { business: ['ifu-0001'] }), now), [], 'withdrawn');
assert.deepEqual(missingRequirements(asked(['call_slots'], {}, { callSlots: [] }), now), ['call_slots']);
assert.deepEqual(missingRequirements(asked(['selfie'], { selfie: ['old-selfie'] }, { callSlots: [], callTimesNeeded: false }), now), [], 'call already passed');

console.log('Verification logic passed: Benin business days, document lists and limits, call times, completeness with optional IFU/RCCM and qualifications, applicable checks, change requests.');
