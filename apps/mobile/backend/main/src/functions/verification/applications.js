// Provider-side application flow: save a draft, submit it
// (docs/provider-verification.md). Callable wrappers are in functions.js.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { addBusinessDays } = require('./businessDays');
const {
  DRAFT_EXPIRY_MS, DRAFT_WARNING_MS, UNPAID_EXPIRY_BUSINESS_DAYS, UNPAID_WARNING_BUSINESS_DAYS, reviewWindowMs,
} = require('./config');
const {
  CHANGE_ITEMS, CHECK_DOCUMENTS, DOCUMENT_CONTENT_TYPES, InvalidInput, MAX_DOCUMENT_BYTES, callWindowMs, missingRequirements, parseCallSlots, parseDocumentList,
} = require('./requirements');
const {
  VerificationError, applications, deleteDocumentFile, documentPath, getOpenApplication, recordEvent, reviewFields, reviews,
} = require('./store');

const PROVIDER_ROLES = ['provider', 'both'];

// Told to the page, so its picker stops where the server does.
const callWindowHours = application => Math.floor(callWindowMs(application) / (60 * 60 * 1000));

function parseDraftInput(input, now, application) {
  const data = input && typeof input === 'object' ? input : {};
  const parsed = {};
  try {
    if (data.documents !== undefined) parsed.documents = parseDocumentList(data.documents);
    if (data.callSlots !== undefined) parsed.callSlots = parseCallSlots(data.callSlots, now, callWindowMs(application));
  } catch (error) {
    if (error instanceof InvalidInput) throw new VerificationError('invalid-argument', error.reason);
    throw error;
  }
  if (data.consent !== undefined) {
    if (typeof data.consent !== 'boolean') throw new VerificationError('invalid-argument', 'consent_invalid');
    parsed.consent = data.consent;
  }
  return parsed;
}

// Reads one stored file, and checks that it's an allowed one. `generation`
// changes whenever the file is overwritten.
async function describeFile(bucket, path) {
  let metadata;
  try {
    [metadata] = await bucket.file(path).getMetadata();
  } catch (error) {
    if (error && error.code === 404) throw new VerificationError('failed-precondition', 'document_not_uploaded');
    throw error;
  }
  const size = Number(metadata.size);
  if (!DOCUMENT_CONTENT_TYPES.includes(metadata.contentType) || !(size > 0 && size <= MAX_DOCUMENT_BYTES)) {
    throw new VerificationError('invalid-argument', 'document_invalid');
  }
  return { contentType: metadata.contentType, size, generation: String(metadata.generation || '') };
}

// Reads what Storage holds for each listed document. Documents already recorded
// keep their stored details; new ones must exist and be an allowed file.
async function describeDocuments(bucket, uid, applicationId, listed, recorded, now) {
  const known = new Map((recorded || []).map(document => [document.id, document]));
  return Promise.all(listed.map(async ({ id, kind }) => {
    const previous = known.get(id);
    if (previous && previous.kind === kind) return previous;
    if (!applicationId) throw new VerificationError('failed-precondition', 'document_not_uploaded');
    const file = await describeFile(bucket, documentPath(uid, applicationId, id));
    return { id, kind, ...file, uploadedAt: Timestamp.fromDate(now) };
  }));
}

async function assertProvider(transaction, db, uid) {
  const [user, provider] = await Promise.all([
    transaction.get(db.doc(`users/${uid}`)),
    transaction.get(db.doc(`providers/${uid}`)),
  ]);
  if (!user.exists || !PROVIDER_ROLES.includes(user.data().role) || !provider.exists) {
    throw new VerificationError('failed-precondition', 'not_provider');
  }
  const category = provider.data().categoryName;
  return typeof category === 'string' && category ? category : null;
}

// A verified provider doesn't apply again. After a rejection, `reapplyAt` says
// when they can; without one (fraud, or a revoked badge) they can't.
async function assertCanApply(transaction, db, uid, now) {
  const decided = await transaction.get(applications(db).where('uid', '==', uid).where('status', 'in', ['approved', 'rejected', 'revoked']));
  const past = decided.docs.map(snapshot => snapshot.data());
  if (past.some(application => application.status === 'approved')) {
    throw new VerificationError('failed-precondition', 'already_verified');
  }
  if (past.some(application => !application.reapplyAt)) throw new VerificationError('failed-precondition', 'reapply_blocked');
  if (past.some(application => application.reapplyAt.toMillis() > now.getTime())) {
    throw new VerificationError('failed-precondition', 'reapply_too_soon');
  }
}

// Expiry of an untouched draft, unless a fee is already settled on it: money
// taken is never deleted automatically.
function draftExpiryFields(application, now) {
  if (application.fee) return { warnAt: FieldValue.delete(), warnedAt: FieldValue.delete(), expiresAt: FieldValue.delete() };
  return {
    warnAt: Timestamp.fromMillis(now.getTime() + DRAFT_WARNING_MS),
    warnedAt: FieldValue.delete(),
    expiresAt: Timestamp.fromMillis(now.getTime() + DRAFT_EXPIRY_MS),
  };
}

// Creates the provider's draft if they have no open application, or updates it.
// Saving a submission that waits for its fee takes it back to draft. While
// changes are requested, the status and its closing date stay. Each field is
// optional; `documents` replaces the whole list, and files dropped from it
// are deleted.
async function saveDraft(db, bucket, uid, input, now = new Date()) {
  const before = await getOpenApplication(db, uid);
  const parsed = parseDraftInput(input, now, before && before.data());
  const recorded = before ? before.data().documents : [];
  const described = parsed.documents
    ? await describeDocuments(bucket, uid, before && before.id, parsed.documents, recorded, now)
    : null;

  const result = await db.runTransaction(async transaction => {
    const current = await getOpenApplication(db, uid, transaction);
    if ((current && current.id) !== (before && before.id)) {
      throw new VerificationError('aborted', 'changed_concurrently');
    }

    if (!current) {
      const category = await assertProvider(transaction, db, uid);
      await assertCanApply(transaction, db, uid, now);
      if (described && described.length) throw new VerificationError('failed-precondition', 'document_not_uploaded');
      const ref = applications(db).doc();
      const application = {
        uid,
        status: 'draft',
        category,
        documents: [],
        callSlots: (parsed.callSlots || []).map(slot => Timestamp.fromDate(slot)),
        callWindowHours: callWindowHours(null),
        consentAt: parsed.consent ? Timestamp.fromDate(now) : null,
        createdAt: Timestamp.fromDate(now),
        updatedAt: Timestamp.fromDate(now),
      };
      application.missing = missingRequirements(application, now);
      const { warnAt, expiresAt } = draftExpiryFields(application, now); // no delete markers in create()
      transaction.create(ref, { ...application, warnAt, expiresAt });
      recordEvent(transaction, db, { applicationId: ref.id, uid, actorUid: uid, action: 'created', at: now });
      return { applicationId: ref.id, status: 'draft', missing: application.missing, removed: [] };
    }

    const application = current.data();
    if (!['draft', 'awaiting_fee', 'changes_requested'].includes(application.status)) {
      throw new VerificationError('failed-precondition', 'already_submitted');
    }
    const next = { ...application };
    if (described) next.documents = described;
    if (parsed.callSlots) next.callSlots = parsed.callSlots.map(slot => Timestamp.fromDate(slot));
    if (parsed.consent !== undefined) next.consentAt = parsed.consent ? (application.consentAt || Timestamp.fromDate(now)) : null;
    next.missing = missingRequirements(next, now);

    const keptIds = new Set(next.documents.map(document => document.id));
    const removed = (application.documents || []).filter(document => !keptIds.has(document.id)).map(document => document.id);

    const status = application.status === 'changes_requested' ? 'changes_requested' : 'draft';
    const update = {
      status,
      documents: next.documents,
      callSlots: next.callSlots || [],
      callWindowHours: callWindowHours(application),
      consentAt: next.consentAt || null,
      missing: next.missing,
      updatedAt: Timestamp.fromDate(now),
      ...(status === 'draft' ? draftExpiryFields(application, now) : {}),
    };
    if (application.status === 'awaiting_fee') {
      update.feeDueXof = FieldValue.delete();
      update.reviewHours = FieldValue.delete();
      update.submittedAt = FieldValue.delete();
      recordEvent(transaction, db, { applicationId: current.id, uid, actorUid: uid, action: 'reopened', at: now });
    }
    transaction.update(current.ref, update);
    return { applicationId: current.id, status, missing: next.missing, removed };
  });

  await Promise.all(result.removed.map(id => deleteDocumentFile(bucket, uid, result.applicationId, id)));
  return { applicationId: result.applicationId, status: result.status, missing: result.missing };
}

// Checks to redo after a change request: those behind each requested item, and
// any whose documents were added, removed or overwritten since the review.
function reopenedChecks(request, before, after) {
  const signature = (documents, kinds) => (documents || [])
    .filter(document => kinds.includes(document.kind))
    .map(document => `${document.id}:${document.generation || ''}`).sort().join();
  const reopened = new Set((request ? request.items : []).map(item => CHANGE_ITEMS[item].check));
  for (const [check, kinds] of Object.entries(CHECK_DOCUMENTS)) {
    if (signature(before, kinds) !== signature(after, kinds)) reopened.add(check);
  }
  return [...reopened];
}

// Submits the provider's draft, or their answer to a change request, which
// resumes the review with the time that was left. With no fee, or a fee already settled on the
// draft, it goes to review; otherwise it waits for the fee, and closes unpaid
// after UNPAID_EXPIRY_BUSINESS_DAYS.
async function submit(db, bucket, uid, feeXof, now = new Date(), language = null) {
  if (!Number.isInteger(feeXof) || feeXof < 0) throw new Error('feeXof must be a non-negative integer');

  const before = await getOpenApplication(db, uid);
  if (!before) throw new VerificationError('failed-precondition', 'no_application');
  // The provider may delete uploaded files; every recorded document must still exist.
  // Their details are read again: a file can be overwritten in place.
  const documents = await Promise.all((before.data().documents || []).map(async document => (
    { ...document, ...await describeFile(bucket, documentPath(uid, before.id, document.id)) })));

  return db.runTransaction(async transaction => {
    const current = await getOpenApplication(db, uid, transaction);
    if (!current || current.id !== before.id) throw new VerificationError('aborted', 'changed_concurrently');
    const application = current.data();
    const answersRequest = application.status === 'changes_requested';
    if (application.status !== 'draft' && !answersRequest) throw new VerificationError('failed-precondition', 'already_submitted');
    const listed = list => (list || []).map(document => document.id).join();
    if (listed(application.documents) !== listed(documents)) throw new VerificationError('aborted', 'changed_concurrently');
    const missing = missingRequirements(application, now);
    if (missing.length) throw new VerificationError('failed-precondition', 'incomplete', { missing });

    const base = {
      missing: [], documents, submittedAt: Timestamp.fromDate(now), updatedAt: Timestamp.fromDate(now),
      ...(['fr', 'en'].includes(language) ? { language } : {}), // for notifications
    };
    if (answersRequest) {
      const reviewRef = reviews(db).doc(current.id);
      // `alertedAt` is dropped so the reviewer is alerted again if time runs short.
      const { documents: reviewed, alertedAt, ...review } = (await transaction.get(reviewRef)).data() || {};
      const reopened = reopenedChecks(application.changeRequests.at(-1), reviewed, documents);
      const checks = Object.fromEntries(Object.entries(review.checks || {}).filter(([check]) => !reopened.includes(check)));
      transaction.update(current.ref, {
        ...base,
        ...reviewFields(now, Number.isFinite(application.reviewRemainingMs) ? application.reviewRemainingMs : reviewWindowMs()),
        reviewRemainingMs: FieldValue.delete(),
        callTimesNeeded: FieldValue.delete(),
      });
      transaction.set(reviewRef, { ...review, checks, unansweredCalls: 0 }); // replaces, so reopened checks go
      recordEvent(transaction, db, {
        applicationId: current.id, uid, actorUid: uid, action: 'resubmitted', details: { reopened }, at: now,
      });
      return { applicationId: current.id, status: 'in_review' };
    }
    let status;
    if (application.fee || feeXof === 0) {
      status = 'in_review';
      transaction.update(current.ref, { ...base, ...reviewFields(now) });
    } else {
      status = 'awaiting_fee';
      transaction.update(current.ref, {
        ...base,
        status,
        feeDueXof: feeXof,
        reviewHours: reviewWindowMs() / (60 * 60 * 1000), // shown before paying
        warnAt: Timestamp.fromDate(addBusinessDays(now, UNPAID_WARNING_BUSINESS_DAYS)),
        warnedAt: FieldValue.delete(),
        expiresAt: Timestamp.fromDate(addBusinessDays(now, UNPAID_EXPIRY_BUSINESS_DAYS)),
      });
    }
    recordEvent(transaction, db, {
      applicationId: current.id, uid, actorUid: uid, action: 'submitted', details: { status }, at: now,
    });
    return { applicationId: current.id, status };
  });
}

module.exports = { saveDraft, submit };
