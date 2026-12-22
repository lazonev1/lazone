// Provider-side application flow: save a draft, submit it
// (docs/provider-verification.md). Callable wrappers are in functions.js.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { addBusinessDays } = require('./businessDays');
const {
  DRAFT_EXPIRY_MS, DRAFT_WARNING_MS, UNPAID_EXPIRY_BUSINESS_DAYS, UNPAID_WARNING_BUSINESS_DAYS,
} = require('./config');
const {
  DOCUMENT_CONTENT_TYPES, InvalidInput, MAX_DOCUMENT_BYTES, missingRequirements, parseCallSlots, parseDocumentList,
} = require('./requirements');
const {
  VerificationError, applications, deleteDocumentFile, documentPath, getOpenApplication, recordEvent, reviewFields,
} = require('./store');

const PROVIDER_ROLES = ['provider', 'both'];

function parseDraftInput(input, now) {
  const data = input && typeof input === 'object' ? input : {};
  const parsed = {};
  try {
    if (data.documents !== undefined) parsed.documents = parseDocumentList(data.documents);
    if (data.callSlots !== undefined) parsed.callSlots = parseCallSlots(data.callSlots, now);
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

// Reads what Storage holds for each listed document. Documents already recorded
// keep their stored details; new ones must exist and be an allowed file.
async function describeDocuments(bucket, uid, applicationId, listed, recorded, now) {
  const known = new Map((recorded || []).map(document => [document.id, document]));
  return Promise.all(listed.map(async ({ id, kind }) => {
    const previous = known.get(id);
    if (previous && previous.kind === kind) return previous;
    if (!applicationId) throw new VerificationError('failed-precondition', 'document_not_uploaded');
    let metadata;
    try {
      [metadata] = await bucket.file(documentPath(uid, applicationId, id)).getMetadata();
    } catch (error) {
      if (error && error.code === 404) throw new VerificationError('failed-precondition', 'document_not_uploaded');
      throw error;
    }
    const size = Number(metadata.size);
    if (!DOCUMENT_CONTENT_TYPES.includes(metadata.contentType) || !(size > 0 && size <= MAX_DOCUMENT_BYTES)) {
      throw new VerificationError('invalid-argument', 'document_invalid');
    }
    return { id, kind, contentType: metadata.contentType, size, uploadedAt: Timestamp.fromDate(now) };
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
// Saving a submission that waits for its fee takes it back to draft. Each field
// is optional; `documents` replaces the whole list, and files dropped from it
// are deleted.
async function saveDraft(db, bucket, uid, input, now = new Date()) {
  const parsed = parseDraftInput(input, now);

  const before = await getOpenApplication(db, uid);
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
      if (described && described.length) throw new VerificationError('failed-precondition', 'document_not_uploaded');
      const ref = applications(db).doc();
      const application = {
        uid,
        status: 'draft',
        category,
        documents: [],
        callSlots: (parsed.callSlots || []).map(slot => Timestamp.fromDate(slot)),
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
    if (!['draft', 'awaiting_fee'].includes(application.status)) {
      throw new VerificationError('failed-precondition', 'already_submitted');
    }
    const next = { ...application };
    if (described) next.documents = described;
    if (parsed.callSlots) next.callSlots = parsed.callSlots.map(slot => Timestamp.fromDate(slot));
    if (parsed.consent !== undefined) next.consentAt = parsed.consent ? (application.consentAt || Timestamp.fromDate(now)) : null;
    next.missing = missingRequirements(next, now);

    const keptIds = new Set(next.documents.map(document => document.id));
    const removed = (application.documents || []).filter(document => !keptIds.has(document.id)).map(document => document.id);

    const update = {
      status: 'draft',
      documents: next.documents,
      callSlots: next.callSlots || [],
      consentAt: next.consentAt || null,
      missing: next.missing,
      updatedAt: Timestamp.fromDate(now),
      ...draftExpiryFields(application, now),
    };
    if (application.status === 'awaiting_fee') {
      update.feeDueXof = FieldValue.delete();
      update.submittedAt = FieldValue.delete();
      recordEvent(transaction, db, { applicationId: current.id, uid, actorUid: uid, action: 'reopened', at: now });
    }
    transaction.update(current.ref, update);
    return { applicationId: current.id, status: 'draft', missing: next.missing, removed };
  });

  await Promise.all(result.removed.map(id => deleteDocumentFile(bucket, uid, result.applicationId, id)));
  return { applicationId: result.applicationId, status: result.status, missing: result.missing };
}

// Submits the provider's draft. With no fee, or a fee already settled on the
// draft, it goes to review; otherwise it waits for the fee, and closes unpaid
// after UNPAID_EXPIRY_BUSINESS_DAYS.
async function submit(db, bucket, uid, feeXof, now = new Date()) {
  if (!Number.isInteger(feeXof) || feeXof < 0) throw new Error('feeXof must be a non-negative integer');

  const before = await getOpenApplication(db, uid);
  if (!before) throw new VerificationError('failed-precondition', 'no_application');
  // The provider may delete uploaded files; every recorded document must still exist.
  const present = await Promise.all((before.data().documents || []).map(async document => {
    const [exists] = await bucket.file(documentPath(uid, before.id, document.id)).exists();
    return exists;
  }));
  if (present.includes(false)) throw new VerificationError('failed-precondition', 'document_not_uploaded');

  return db.runTransaction(async transaction => {
    const current = await getOpenApplication(db, uid, transaction);
    if (!current || current.id !== before.id) throw new VerificationError('aborted', 'changed_concurrently');
    const application = current.data();
    if (application.status !== 'draft') throw new VerificationError('failed-precondition', 'already_submitted');
    const missing = missingRequirements(application, now);
    if (missing.length) throw new VerificationError('failed-precondition', 'incomplete', { missing });

    const base = { missing: [], submittedAt: Timestamp.fromDate(now), updatedAt: Timestamp.fromDate(now) };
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
