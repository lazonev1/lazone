// The reviewer's side of verification (docs/provider-verification.md, "Review
// operations"): the queue, claims, checklist, calls and decisions. Callers have
// already checked the `reviewer` claim.
//
// The provider can read their application, so only what they may see goes there:
// the status, change requests and the decision's message. Reviewer names, notes
// and check results stay in the server-only review document.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { VERIFICATION_EVENTS, VERIFICATION_REVIEWERS, VERIFICATION_REVIEWS, VERIFIED_PROVIDERS } = require('./collections');
const {
  CHANGES_EXPIRY_MS, CHANGES_WARNING_MS, MAX_CHANGE_REQUESTS, REAPPLY_AFTER_MS, RETENTION_MS, reviewAlertMs,
} = require('./config');
const { settleFee } = require('./fees');
const {
  CHANGE_ITEMS, applicableChecks, callWindowMs, documentIdsOfKinds, missingRequirements,
} = require('./requirements');
const { VerificationError, applications, documentPath, recordEvent, reviews } = require('./store');

const NOTE_MAX = 2000;
const MESSAGE_MAX = 1000;
const URL_LIFETIME_MS = 5 * 60 * 1000;
const LIST_LIMIT = 200;
const VERIFIED_PAGE = 50;
const MISSED_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const RESULTS = ['pass', 'fail', 'changes'];

const invalid = reason => new VerificationError('invalid-argument', reason);
const refused = reason => new VerificationError('failed-precondition', reason);
const millis = value => (value && typeof value.toMillis === 'function' ? value.toMillis() : null);

// When the countdown turns urgent, the same moment reviewers are alerted.
const dueSoonAt = application => (application.reviewDueAt ? application.reviewDueAt.toMillis() - reviewAlertMs() : null);

function parseText(value, max, reason, required = false) {
  if (value !== undefined && value !== null && typeof value !== 'string') throw invalid(reason);
  const text = (value || '').trim();
  if (text.length > max || (required && !text)) throw invalid(reason);
  return text;
}

function parseApplicationId(input) {
  const id = input && input.applicationId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw invalid('application_invalid');
  return id;
}

// Reviewers never handle their own application.
function assertNotOwn(application, uid) {
  if (application.uid === uid) throw new VerificationError('permission-denied', 'own_application');
}

// Runs one change on an application and its review in a transaction. `apply`
// gets both and returns { application?, review?, event, result?, writes? }.
// Everything happens during the review, except revoking (`approved: true`).
async function change(db, applicationId, uid, now, { claimed = true, approved = false }, apply) {
  const ref = applications(db).doc(applicationId);
  const reviewRef = reviews(db).doc(applicationId);
  return db.runTransaction(async transaction => {
    const [snapshot, reviewSnapshot] = await Promise.all([transaction.get(ref), transaction.get(reviewRef)]);
    if (!snapshot.exists) throw new VerificationError('not-found', 'not_found');
    const application = snapshot.data();
    const review = reviewSnapshot.data() || {};
    assertNotOwn(application, uid);
    if (approved && application.status !== 'approved') throw refused('not_approved');
    if (!approved && application.status !== 'in_review') throw refused('not_in_review');
    if (claimed && review.reviewerUid !== uid) throw refused('not_claimed');

    const outcome = await apply({ application, review, transaction });
    if (!outcome) return { status: application.status };
    if (outcome.application) transaction.update(ref, { ...outcome.application, updatedAt: Timestamp.fromDate(now) });
    if (outcome.review) {
      transaction.set(reviewRef, { ...review, ...outcome.review, updatedAt: Timestamp.fromDate(now) }); // replaces
    }
    if (outcome.writes) outcome.writes();
    recordEvent(transaction, db, { applicationId, uid: application.uid, actorUid: uid, at: now, ...outcome.event });
    const status = (outcome.application && outcome.application.status) || application.status;
    return {
      status,
      ...(outcome.notify ? { notification: { uid: application.uid, kind: outcome.notify, language: application.language } } : {}),
    };
  });
}

const ACTIONS = {
  // Fees are settled before the review, so this needs no claim. The provider can
  // read the reference, so it doesn't say who waived the fee; the audit log does.
  async waive_fee({ db, applicationId, uid, input, now }) {
    const note = parseText(input.note, NOTE_MAX, 'note_required', true);
    const snapshot = await applications(db).doc(applicationId).get();
    if (snapshot.exists) assertNotOwn(snapshot.data(), uid);
    const result = await settleFee(db, applicationId, {
      source: 'waiver', reference: `waiver:${applicationId}`, amountXof: 0, actorUid: uid, note,
    }, now);
    if (!result.applied) throw refused(result.reason);
    return result;
  },

  // One reviewer per application. Taking over someone else's must be asked for.
  claim({ db, applicationId, uid, input, now }) {
    return change(db, applicationId, uid, now, { claimed: false }, ({ review }) => {
      if (review.reviewerUid === uid) return null;
      if (review.reviewerUid && input.takeOver !== true) throw refused('claimed_by_other');
      return {
        review: { reviewerUid: uid, claimedAt: Timestamp.fromDate(now) },
        event: { action: 'claimed', details: review.reviewerUid ? { from: review.reviewerUid } : {} },
      };
    });
  },

  release({ db, applicationId, uid, now }) {
    return change(db, applicationId, uid, now, {}, () => ({
      review: { reviewerUid: null, claimedAt: null },
      event: { action: 'released' },
    }));
  },

  record_check({ db, applicationId, uid, input, now }) {
    const { check, result } = input;
    if (!RESULTS.includes(result)) throw invalid('result_invalid');
    const note = parseText(input.note, NOTE_MAX, 'note_invalid');
    return change(db, applicationId, uid, now, {}, ({ application, review }) => {
      if (!applicableChecks(application).includes(check)) throw invalid('check_invalid');
      return {
        review: { checks: { ...review.checks, [check]: { result, note, at: Timestamp.fromDate(now), by: uid } } },
        event: { action: 'check_recorded', details: { check, result, note } },
      };
    });
  },

  // A call nobody answered. An answered call is recorded as the call check.
  record_missed_call({ db, applicationId, uid, now }) {
    return change(db, applicationId, uid, now, {}, ({ review }) => ({
      review: { unansweredCalls: (review.unansweredCalls || 0) + 1 },
      event: { action: 'call_unanswered', details: { count: (review.unansweredCalls || 0) + 1 } },
    }));
  },

  // Stops the clock and hands the application back to the provider, asking for
  // whatever the checklist marks as needing changes.
  request_changes({ db, applicationId, uid, input, now }) {
    const message = parseText(input.message, MESSAGE_MAX, 'message_required', true);
    return change(db, applicationId, uid, now, {}, ({ application, review }) => {
      const previous = application.changeRequests || [];
      if (previous.length >= MAX_CHANGE_REQUESTS) throw refused('change_limit');
      const applicable = applicableChecks(application);
      const items = Object.keys(CHANGE_ITEMS).filter(item => {
        const { check } = CHANGE_ITEMS[item];
        return applicable.includes(check) && review.checks && review.checks[check] && review.checks[check].result === 'changes';
      });
      if (!items.length) throw refused('no_change_marked');
      const newCall = items.includes('call_slots');
      const callPassed = review.checks && review.checks.call && review.checks.call.result === 'pass';
      const documentIds = Object.fromEntries(items
        .filter(item => CHANGE_ITEMS[item].kinds.length)
        .map(item => [item, documentIdsOfKinds(application.documents, CHANGE_ITEMS[item].kinds)]));
      const asked = {
        status: 'changes_requested',
        changeRequests: [...previous, { at: Timestamp.fromDate(now), items, message, documentIds }],
        callTimesNeeded: newCall || !callPassed,
        callSlots: newCall ? [] : application.callSlots || [],
        reviewRemainingMs: application.reviewDueAt.toMillis() - now.getTime(),
      };
      return {
        application: {
          ...asked,
          missing: missingRequirements({ ...application, ...asked }, now),
          callWindowHours: Math.floor(callWindowMs(asked) / (60 * 60 * 1000)),
          reviewDueAt: FieldValue.delete(),
          warnAt: Timestamp.fromMillis(now.getTime() + CHANGES_WARNING_MS),
          warnedAt: FieldValue.delete(),
          expiresAt: Timestamp.fromMillis(now.getTime() + CHANGES_EXPIRY_MS),
        },
        // What was reviewed, to spot anything the provider changes.
        review: { documents: application.documents || [] },
        event: { action: 'changes_requested', details: { items, message } },
        notify: 'changes_requested',
      };
    });
  },

  approve({ db, applicationId, uid, now }) {
    return change(db, applicationId, uid, now, {}, async ({ application, review, transaction }) => {
      const required = applicableChecks(application);
      const open = required.filter(check => !(review.checks && review.checks[check] && review.checks[check].result === 'pass'));
      if (open.length) throw new VerificationError('failed-precondition', 'checks_incomplete', { checks: open });
      const userRef = db.doc(`users/${application.uid}`);
      if (!(await transaction.get(userRef)).exists) throw refused('not_provider');
      // Shown to the public: the photo is part of checking who someone is.
      const checks = required.filter(check => check !== 'selfie');
      const at = Timestamp.fromDate(now);
      const categories = application.category ? [application.category] : [];
      return {
        application: { ...decided(now), status: 'approved', decision: { result: 'approved', at, checks } },
        review: { decidedBy: uid, decidedAt: at },
        writes: () => {
          transaction.update(userRef, { verified: true, verifiedAt: at, verifiedCategories: categories, updatedAt: at });
          transaction.set(db.collection(VERIFIED_PROVIDERS).doc(application.uid), { applicationId, checks, categories, verifiedAt: at });
        },
        event: { action: 'approved', details: { checks, categories } },
        notify: 'approved',
      };
    });
  },

  reject({ db, applicationId, uid, input, now }) {
    const message = parseText(input.message, MESSAGE_MAX, 'message_required', true);
    if (input.fraud !== undefined && typeof input.fraud !== 'boolean') throw invalid('fraud_invalid');
    const fraud = input.fraud === true;
    return change(db, applicationId, uid, now, {}, ({ application, review }) => {
      const failed = applicableChecks(application)
        .filter(check => review.checks && review.checks[check] && review.checks[check].result === 'fail');
      if (!failed.length) throw refused('no_failed_check');
      const at = Timestamp.fromDate(now);
      return {
        application: {
          ...decided(now),
          status: 'rejected',
          decision: { result: 'rejected', at, message },
          reapplyAt: fraud ? null : Timestamp.fromMillis(now.getTime() + REAPPLY_AFTER_MS),
        },
        review: { decidedBy: uid, decidedAt: at, fraud },
        event: { action: 'rejected', details: { failed, message, fraud } },
        notify: 'rejected',
      };
    });
  },

  // Withdraws a badge for fraud or a serious complaint. Any reviewer can: the
  // review is over, so nobody holds the application. The provider can apply
  // again after the same wait as a rejection.
  revoke({ db, applicationId, uid, input, now }) {
    const message = parseText(input.message, MESSAGE_MAX, 'message_required', true);
    return change(db, applicationId, uid, now, { claimed: false, approved: true }, async ({ application, transaction }) => {
      const userRef = db.doc(`users/${application.uid}`);
      const user = await transaction.get(userRef);
      const at = Timestamp.fromDate(now);
      return {
        application: { status: 'revoked', decision: { result: 'revoked', at, message }, reapplyAt: Timestamp.fromMillis(now.getTime() + REAPPLY_AFTER_MS) },
        writes: () => {
          if (user.exists) {
            transaction.update(userRef, {
              verified: false, verifiedAt: FieldValue.delete(), verifiedCategories: FieldValue.delete(), updatedAt: at,
            });
          }
          transaction.delete(db.collection(VERIFIED_PROVIDERS).doc(application.uid));
        },
        event: { action: 'revoked', details: { message } },
        notify: 'revoked',
      };
    });
  },
};

function decided(now) {
  return {
    reviewDueAt: FieldValue.delete(),
    documentsDeleteAt: Timestamp.fromMillis(now.getTime() + RETENTION_MS),
  };
}

async function performAction(db, uid, input, now = new Date()) {
  const data = input && typeof input === 'object' ? input : {};
  if (typeof data.action !== 'string' || !Object.hasOwn(ACTIONS, data.action)) throw invalid('action_invalid');
  return ACTIONS[data.action]({ db, applicationId: parseApplicationId(data), uid, input: data, now });
}

async function getAllById(db, collectionPath, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const snapshots = await db.getAll(...unique.map(id => db.collection(collectionPath).doc(id)));
  return new Map(snapshots.map(snapshot => [snapshot.id, snapshot.data() || {}]));
}

const fullName = user => (user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : '');

// The review queue, most urgent first, then applications waiting on their
// provider or their fee (staff can waive it).
async function listQueue(db, uid, now = new Date()) {
  await db.collection(VERIFICATION_REVIEWERS).doc(uid).set({ lastSeenAt: Timestamp.fromDate(now) });
  const [inReview, changes, fees, missed] = await Promise.all([
    applications(db).orderBy('reviewDueAt').limit(LIST_LIMIT).get(),
    applications(db).where('status', '==', 'changes_requested').limit(LIST_LIMIT).get(),
    applications(db).where('status', '==', 'awaiting_fee').limit(LIST_LIMIT).get(),
    reviews(db)
      .where('deadlineMissedAt', '>=', Timestamp.fromMillis(now.getTime() - MISSED_WINDOW_MS)).count().get(),
  ]);
  const all = [...inReview.docs, ...changes.docs, ...fees.docs];
  const reviewById = await getAllById(db, VERIFICATION_REVIEWS, all.map(item => item.id));
  const users = await getAllById(db, 'users', [
    ...all.map(item => item.data().uid),
    ...[...reviewById.values()].map(review => review.reviewerUid),
  ]);
  const item = snapshot => {
    const application = snapshot.data();
    const { reviewerUid } = reviewById.get(snapshot.id) || {};
    return {
      id: snapshot.id,
      status: application.status,
      name: fullName(users.get(application.uid)),
      category: application.category || null,
      submittedAt: millis(application.submittedAt),
      reviewDueAt: millis(application.reviewDueAt),
      dueSoonAt: dueSoonAt(application),
      expiresAt: millis(application.expiresAt),
      callSlots: (application.callSlots || []).map(millis),
      reviewer: reviewerUid ? { name: fullName(users.get(reviewerUid)), mine: reviewerUid === uid } : null,
      own: application.uid === uid,
    };
  };
  const byExpiry = (a, b) => (a.expiresAt || 0) - (b.expiresAt || 0);
  return {
    inReview: inReview.docs.map(item),
    changesRequested: changes.docs.map(item).sort(byExpiry),
    awaitingFee: fees.docs.map(item).sort(byExpiry),
    missedLast30Days: missed.data().count,
  };
}

// Providers with a badge, latest first, a page at a time, to revoke one.
// `before` is the last page's oldest `verifiedAt`.
async function listVerified(db, uid, input) {
  const before = input && input.before;
  if (before !== undefined && before !== null && !Number.isSafeInteger(before)) throw invalid('before_invalid');
  let page = db.collection(VERIFIED_PROVIDERS).orderBy('verifiedAt', 'desc').limit(VERIFIED_PAGE + 1);
  if (before) page = page.where('verifiedAt', '<', Timestamp.fromMillis(before));
  const { docs } = await page.get();
  const badges = docs.slice(0, VERIFIED_PAGE);
  const users = await getAllById(db, 'users', badges.map(badge => badge.id));
  return {
    items: badges.map(badge => ({
      id: badge.data().applicationId,
      status: 'approved',
      name: fullName(users.get(badge.id)),
      category: badge.data().categories[0] || null,
      verifiedAt: millis(badge.data().verifiedAt),
      reviewer: null,
      own: badge.id === uid,
    })),
    more: docs.length > VERIFIED_PAGE,
  };
}

// One application with everything a reviewer needs, and its audit history.
async function getReview(db, auth, uid, input) {
  const applicationId = parseApplicationId(input);
  const snapshot = await applications(db).doc(applicationId).get();
  // A draft hasn't been handed to LaZone yet.
  if (!snapshot.exists || snapshot.data().status === 'draft') throw new VerificationError('not-found', 'not_found');
  const application = snapshot.data();
  assertNotOwn(application, uid);

  const [reviewSnapshot, provider, account, eventsSnapshot] = await Promise.all([
    reviews(db).doc(applicationId).get(),
    db.doc(`providers/${application.uid}`).get(),
    auth.getUser(application.uid).catch(() => null),
    db.collection(VERIFICATION_EVENTS).where('applicationId', '==', applicationId).get(),
  ]);
  const review = reviewSnapshot.data() || {};
  const events = eventsSnapshot.docs.map(item => item.data()).sort((a, b) => a.at.toMillis() - b.at.toMillis());
  const people = await getAllById(db, 'users', [application.uid, review.reviewerUid, ...events.map(event => event.actorUid)]);
  const user = people.get(application.uid) || {};
  const business = provider.data() || {};
  return {
    id: applicationId,
    status: application.status,
    provider: {
      name: fullName(user),
      businessName: business.businessName || null,
      profession: business.profession || null,
      services: (Array.isArray(business.services) ? business.services : []).map(service => service && service.name).filter(Boolean),
      // The sign-in number is confirmed by SMS; the profile's may not be.
      phone: (account && account.phoneNumber) || user.phoneNumber || null,
      phoneConfirmed: Boolean(account && account.phoneNumber),
      dob: millis(user.dob),
    },
    category: application.category || null,
    // `opened`: by any reviewer (the history says who), and not overwritten since.
    documents: (application.documents || []).map(({ id, kind, contentType, size, generation }) => ({
      id, kind, contentType, size,
      opened: events.some(({ action, details }) => action === 'document_viewed'
        && details.documentId === id && (details.generation || null) === (generation || null)),
    })),
    callSlots: (application.callSlots || []).map(millis),
    fee: application.fee ? { source: application.fee.source, amountXof: application.fee.amountXof } : null,
    feeDueXof: application.feeDueXof || null,
    submittedAt: millis(application.submittedAt),
    reviewDueAt: millis(application.reviewDueAt),
    dueSoonAt: dueSoonAt(application),
    expiresAt: millis(application.expiresAt),
    changeRequests: (application.changeRequests || []).map(({ at, items, message }) => ({ at: millis(at), items, message })),
    changeRequestsLeft: Math.max(0, MAX_CHANGE_REQUESTS - (application.changeRequests || []).length),
    applicableChecks: applicableChecks(application),
    checks: Object.fromEntries(Object.entries(review.checks || {})
      .map(([check, { result, note, at }]) => [check, { result, note, at: millis(at) }])),
    unansweredCalls: review.unansweredCalls || 0,
    reviewer: review.reviewerUid ? { name: fullName(people.get(review.reviewerUid)), mine: review.reviewerUid === uid } : null,
    decision: application.decision
      ? { result: application.decision.result, message: application.decision.message || null, at: millis(application.decision.at), fraud: review.fraud === true }
      : null,
    history: events.map(event => ({
      action: event.action,
      at: millis(event.at),
      actor: !event.actorUid ? 'system' : event.actorUid === application.uid ? 'provider' : 'reviewer',
      name: fullName(people.get(event.actorUid)),
      note: [event.details && event.details.note, event.details && event.details.message].find(Boolean) || null,
      subject: (event.details && (event.details.check || event.details.kind)) || null,
      result: (event.details && event.details.check && event.details.result) || null,
    })),
  };
}

async function emulatorUrl(bucket, file) {
  const token = 'emulator';
  await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
  return `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${bucket.name}/o/${encodeURIComponent(file.name)}?alt=media&token=${token}`;
}

// A 5-minute link to one document, for the reviewer who holds the application.
// The access is logged before the link is given.
async function documentUrl(db, bucket, uid, input, now = new Date()) {
  const applicationId = parseApplicationId(input);
  let document;
  let ownerUid;
  await change(db, applicationId, uid, now, {}, ({ application }) => {
    document = (application.documents || []).find(item => item.id === input.documentId);
    if (!document) throw new VerificationError('not-found', 'document_not_found');
    ownerUid = application.uid;
    return { event: { action: 'document_viewed', details: { documentId: document.id, kind: document.kind, generation: document.generation || null } } };
  });
  const file = bucket.file(documentPath(ownerUid, applicationId, document.id));
  // The Storage emulator can't sign URLs; it only ever holds test files.
  if (process.env.FUNCTIONS_EMULATOR === 'true') return { url: await emulatorUrl(bucket, file), contentType: document.contentType };
  const [url] = await file.getSignedUrl({
    version: 'v4', action: 'read', expires: now.getTime() + URL_LIFETIME_MS,
    responseType: document.contentType, responseDisposition: 'inline',
  });
  return { url, contentType: document.contentType };
}

module.exports = { documentUrl, getReview, listQueue, listVerified, performAction };
