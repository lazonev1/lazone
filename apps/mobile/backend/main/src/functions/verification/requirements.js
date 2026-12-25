// What a verification application may hold and what makes it complete
// (docs/provider-verification.md, "What we check"). Pure: no Firebase calls.
const {
  CALL_SLOT_MAX_AHEAD_MS, CALL_SLOT_MIN_LEAD_MS, MAX_CALL_SLOTS, MIN_CALL_SLOTS,
} = require('./config');

// Document kinds and how many of each an application may hold. Identity is an ID
// card (front and back) or a passport. Business registration (IFU, RCCM) and
// qualifications are optional: informal providers can be verified too.
const DOCUMENT_LIMITS = {
  id_front: 1,
  id_back: 1,
  passport: 1,
  selfie: 1,
  ifu: 1,
  rccm: 1,
  qualification: 5,
  other: 5,
};
const DOCUMENT_KINDS = Object.keys(DOCUMENT_LIMITS);
const DOCUMENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const DOCUMENT_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // same limit as storage.rules

class InvalidInput extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

// Validates the document list a client sends: [{ id, kind }]. Returns a clean copy.
function parseDocumentList(value) {
  if (!Array.isArray(value)) throw new InvalidInput('documents_invalid');
  const counts = {};
  const ids = new Set();
  const documents = value.map(item => {
    if (!item || typeof item !== 'object') throw new InvalidInput('documents_invalid');
    const { id, kind } = item;
    if (typeof id !== 'string' || !DOCUMENT_ID_PATTERN.test(id) || ids.has(id)) throw new InvalidInput('documents_invalid');
    if (!DOCUMENT_KINDS.includes(kind)) throw new InvalidInput('documents_invalid');
    ids.add(id);
    counts[kind] = (counts[kind] || 0) + 1;
    if (counts[kind] > DOCUMENT_LIMITS[kind]) throw new InvalidInput('too_many_documents');
    return { id, kind };
  });
  return documents;
}

// Validates call times sent as epoch milliseconds. Returns sorted Dates.
function parseCallSlots(value, now) {
  if (!Array.isArray(value) || value.length > MAX_CALL_SLOTS) throw new InvalidInput('call_slots_invalid');
  const slots = value.map(item => {
    if (!Number.isFinite(item)) throw new InvalidInput('call_slots_invalid');
    const at = new Date(item);
    const lead = at.getTime() - now.getTime();
    if (lead < CALL_SLOT_MIN_LEAD_MS || lead > CALL_SLOT_MAX_AHEAD_MS) throw new InvalidInput('call_slots_invalid');
    return at;
  });
  if (new Set(slots.map(slot => slot.getTime())).size !== slots.length) throw new InvalidInput('call_slots_invalid');
  return slots.sort((a, b) => a - b);
}

function toDate(value) {
  return value && typeof value.toDate === 'function' ? value.toDate() : value;
}

// Requirements the application doesn't meet yet, in display order. An empty
// list means it can be submitted.
function missingRequirements(application, now) {
  const kinds = new Set((application.documents || []).map(document => document.kind));
  const missing = [];
  const hasIdCard = kinds.has('id_front') && kinds.has('id_back');
  if (!hasIdCard && !kinds.has('passport')) missing.push('identity');
  if (!kinds.has('selfie')) missing.push('selfie');
  const futureSlots = (application.callSlots || [])
    .map(toDate)
    .filter(slot => slot instanceof Date && slot.getTime() - now.getTime() >= CALL_SLOT_MIN_LEAD_MS);
  if (futureSlots.length < MIN_CALL_SLOTS) missing.push('call_slots');
  if (!application.consentAt) missing.push('consent');
  return missing;
}

module.exports = {
  DOCUMENT_CONTENT_TYPES,
  DOCUMENT_KINDS,
  DOCUMENT_LIMITS,
  InvalidInput,
  MAX_DOCUMENT_BYTES,
  missingRequirements,
  parseCallSlots,
  parseDocumentList,
};
