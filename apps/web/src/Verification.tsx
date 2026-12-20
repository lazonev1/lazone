import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { UploadTask } from 'firebase/storage';
import { useI18n, type MessageKey } from './i18n';
import {
  ACCEPTED_TYPES, DOCUMENT_LIMITS, MAX_CALL_SLOTS, MIN_CALL_SLOTS, checkFile, failureReason, newDocumentId, saveDraft,
  submitApplication, uploadDocument, watchApplication,
  type Application, type DocumentKind, type StoredDocument,
} from './verification';

const TIME_ZONE = 'Africa/Porto-Novo';
const ERROR_KEYS = new Set([
  'not_provider', 'already_submitted', 'document_not_uploaded', 'document_invalid', 'too_many_documents',
  'call_slots_invalid', 'incomplete', 'changed_concurrently', 'file_type', 'file_size', 'network',
]);
const errorKey = (reason: string) => `verification.errors.${ERROR_KEYS.has(reason) ? reason : 'generic'}` as MessageKey;

function useFormat() {
  const { language } = useI18n();
  const locale = language === 'fr' ? 'fr-BJ' : 'en-GB';
  return {
    date: (date: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short', timeZone: TIME_ZONE }).format(date),
    amount: (xof: number) => new Intl.NumberFormat(locale).format(xof),
    // "850 KB", "2.4 MB": the unit follows the size.
    size: (bytes: number) => new Intl.NumberFormat(locale, {
      style: 'unit', unit: bytes < 1024 * 1024 ? 'kilobyte' : 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1,
    }).format(bytes < 1024 * 1024 ? Math.max(bytes / 1024, 0.1) : bytes / (1024 * 1024)),
  };
}

export function Verification({ uid }: { uid: string }) {
  const { t } = useI18n();
  const [application, setApplication] = useState<Application | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => watchApplication(uid, next => { setFailed(false); setApplication(next); }, () => setFailed(true)), [uid]);

  if (failed) return <p className="alert" role="alert">{t('errors.network')}</p>;
  if (application === undefined) return <p className="muted" role="status">{t('loading')}</p>;
  if (!application || ['closed', 'rejected', 'revoked'].includes(application.status)) {
    return <Intro previous={application} />;
  }
  if (application.status === 'draft') return <DraftForm uid={uid} application={application} />;
  if (application.status === 'awaiting_fee') return <AwaitingFee application={application} />;
  return <Submitted application={application} />;
}

function Intro({ previous }: { previous: Application | null }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveDraft({});
    } catch (caught) {
      setError(failureReason(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="verification-title">
      {previous?.status === 'closed' && (
        <p className="notice">{t(previous.closedReason === 'unpaid' ? 'verification.closed.unpaid' : 'verification.closed.other')}</p>
      )}
      <h2 id="verification-title">{t('verification.intro.title')}</h2>
      <p>{t('verification.intro.lead')}</p>
      <h3>{t('verification.intro.needTitle')}</h3>
      <ul>
        <li>{t('verification.intro.needIdentity')}</li>
        <li>{t('verification.intro.needSelfie')}</li>
        <li>{t('verification.intro.needCall')}</li>
      </ul>
      <h3>{t('verification.intro.optionalTitle')}</h3>
      <ul>
        <li>{t('verification.intro.optionalBusiness')}</li>
        <li>{t('verification.intro.optionalQualifications')}</li>
      </ul>
      <p className="hint">{t('verification.intro.privacy')}</p>
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      <button type="button" className="primary" onClick={() => void start()} disabled={busy}>
        {t(previous ? 'verification.intro.startNew' : 'verification.intro.start')}
      </button>
    </section>
  );
}

type Commit = (change: (documents: { id: string; kind: DocumentKind }[]) => { id: string; kind: DocumentKind }[]) => Promise<void>;

function DraftForm({ uid, application }: { uid: string; application: Application }) {
  const { t } = useI18n();
  const format = useFormat();
  const [identity, setIdentity] = useState<'id_card' | 'passport'>(
    application.documents.some(item => item.kind === 'passport') ? 'passport' : 'id_card',
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Saves run one after another, each from the list the previous one saved, so
  // two uploads finishing together don't overwrite each other. With no save in
  // flight, the live application is the source of truth.
  const known = useRef(application.documents.map(({ id, kind }) => ({ id, kind })));
  const inFlight = useRef(0);
  if (inFlight.current === 0) known.current = application.documents.map(({ id, kind }) => ({ id, kind }));
  const queue = useRef<Promise<void>>(Promise.resolve());
  const commit: Commit = change => {
    inFlight.current += 1;
    const run = queue.current.then(async () => {
      const next = change(known.current);
      await saveDraft({ documents: next });
      known.current = next;
    }).finally(() => { inFlight.current -= 1; });
    queue.current = run.catch(() => undefined);
    return run;
  };

  const byKind = (kind: DocumentKind) => application.documents.filter(item => item.kind === kind);
  const slot = (kind: DocumentKind, label: MessageKey, capture?: 'user') => (
    <DocumentSlot uid={uid} applicationId={application.id} kind={kind} label={label} capture={capture}
      existing={byKind(kind)[0]} commit={commit} />
  );

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await submitApplication();
    } catch (caught) {
      setError(failureReason(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="draft-title">
      <h2 id="draft-title">{t('verification.draft.title')}</h2>
      <p className="hint">
        {application.warnedAt && application.expiresAt
          ? t('verification.draft.warned', { date: format.date(application.expiresAt) })
          : t('verification.draft.expiry')}
      </p>

      <fieldset>
        <legend>{t('verification.documents.identityTitle')}</legend>
        <p className="hint">{t('verification.documents.identityHint')}</p>
        <div className="tabs" role="radiogroup" aria-label={t('verification.documents.identityTitle')}>
          {(['id_card', 'passport'] as const).map(choice => (
            <button key={choice} type="button" role="radio" aria-checked={identity === choice}
              className={`tab${identity === choice ? ' active' : ''}`} onClick={() => setIdentity(choice)}>
              {t(choice === 'id_card' ? 'verification.documents.choiceIdCard' : 'verification.documents.choicePassport')}
            </button>
          ))}
        </div>
        {identity === 'id_card'
          ? <>{slot('id_front', 'verification.documents.idFront')}{slot('id_back', 'verification.documents.idBack')}</>
          : slot('passport', 'verification.documents.passport')}
      </fieldset>

      <fieldset>
        <legend>{t('verification.documents.selfie')}</legend>
        <p className="hint">{t('verification.documents.selfieHint')}</p>
        {slot('selfie', 'verification.documents.selfie', 'user')}
      </fieldset>

      <fieldset>
        <legend>{t('verification.documents.businessTitle')}</legend>
        <p className="hint">{t('verification.documents.businessHint')}</p>
        {slot('ifu', 'verification.documents.ifu')}
        {slot('rccm', 'verification.documents.rccm')}
      </fieldset>

      <fieldset>
        <legend>{t('verification.documents.qualificationsTitle')}</legend>
        <p className="hint">{t('verification.documents.qualificationsHint')}</p>
        {byKind('qualification').map(item => (
          <DocumentSlot key={item.id} uid={uid} applicationId={application.id} kind="qualification"
            label="verification.documents.qualification" existing={item} commit={commit} />
        ))}
        {byKind('qualification').length < DOCUMENT_LIMITS.qualification && (
          <DocumentSlot key={`add-${byKind('qualification').length}`} uid={uid} applicationId={application.id} kind="qualification"
            label="verification.documents.addQualification" commit={commit} adds />
        )}
      </fieldset>

      <CallTimes application={application} />
      <Consent application={application} />

      {application.missing.length > 0 && (
        <div className="notice">
          <p>{t('verification.submit.missingTitle')}</p>
          <ul>{application.missing.map(item => <li key={item}>{t(`verification.submit.missing.${item}` as MessageKey)}</li>)}</ul>
        </div>
      )}
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      <p className="hint">{t('verification.submit.hint')}</p>
      <button type="button" className="primary" onClick={() => void submit()}
        disabled={submitting || application.missing.length > 0}>
        {t('verification.submit.button')}
      </button>
    </section>
  );
}

type UploadState =
  | { state: 'idle' }
  | { state: 'uploading'; percent: number; task: UploadTask }
  | { state: 'failed'; reason: string; file: File | null };

function DocumentSlot({ uid, applicationId, kind, label, existing, commit, capture, adds = false }: {
  uid: string; applicationId: string; kind: DocumentKind; label: MessageKey; existing?: StoredDocument;
  commit: Commit; capture?: 'user'; adds?: boolean;
}) {
  const { t } = useI18n();
  const format = useFormat();
  const [upload, setUpload] = useState<UploadState>({ state: 'idle' });
  const [removing, setRemoving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inputId = `file-${kind}-${existing?.id ?? 'new'}`;

  const start = (file: File) => {
    const problem = checkFile(file);
    if (problem) {
      setUpload({ state: 'failed', reason: problem, file: null });
      return;
    }
    const documentId = newDocumentId();
    const task = uploadDocument(uid, applicationId, documentId, file);
    setUpload({ state: 'uploading', percent: 0, task });
    task.on('state_changed', snapshot => {
      setUpload({ state: 'uploading', percent: Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100), task });
    }, caught => {
      setUpload({ state: 'failed', reason: failureReason(caught), file });
    }, () => {
      // Recorded only once stored; a replacement takes the old file's place.
      commit(documents => [...documents.filter(item => item.id !== existing?.id), { id: documentId, kind }])
        .then(() => setUpload({ state: 'idle' }), caught => setUpload({ state: 'failed', reason: failureReason(caught), file }));
    });
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) start(file);
  };

  const remove = async () => {
    if (!existing) return;
    setRemoving(true);
    try {
      await commit(documents => documents.filter(item => item.id !== existing.id));
    } catch (caught) {
      setUpload({ state: 'failed', reason: failureReason(caught), file: null });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="slot">
      <label htmlFor={inputId}>{t(label)}</label>
      <input ref={input} id={inputId} type="file" className="visually-hidden" onChange={onPick}
        accept={capture ? 'image/*' : ACCEPTED_TYPES.join(',')} capture={capture} />
      {existing && upload.state !== 'uploading' && (
        <p className="ok">{t('verification.documents.uploaded', {
          type: existing.contentType === 'application/pdf' ? 'PDF' : t('verification.documents.photo'),
          size: format.size(existing.size),
        })}</p>
      )}
      {upload.state === 'uploading' && (
        <div role="status">
          <progress max={100} value={upload.percent} aria-label={t(label)} />
          <span className="muted"> {t('verification.documents.uploading', { percent: String(upload.percent) })}</span>
          <button type="button" className="link" onClick={() => upload.task.cancel()}>{t('verification.documents.cancel')}</button>
        </div>
      )}
      {upload.state === 'failed' && upload.reason !== 'canceled' && (
        <p className="alert" role="alert">{t(errorKey(upload.reason))}</p>
      )}
      {upload.state !== 'uploading' && (
        <div className="row">
          {upload.state === 'failed' && upload.file && (
            <button type="button" className="accent" onClick={() => start(upload.file as File)}>{t('errors.retry')}</button>
          )}
          {/* Orange to add a file, neutral to replace one: the main action stands out. */}
          <button type="button" className={existing ? 'secondary' : 'accent'} onClick={() => input.current?.click()} disabled={removing}>
            {t(existing ? 'verification.documents.replace' : adds ? 'verification.documents.addFile' : 'verification.documents.upload')}
          </button>
          {existing && (
            <button type="button" className="danger" onClick={() => void remove()} disabled={removing}>
              {t('verification.documents.remove')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// datetime-local works in the browser's time zone.
function toInputValue(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function CallTimes({ application }: { application: Application }) {
  const { t } = useI18n();
  const [values, setValues] = useState<string[]>(() =>
    Array.from({ length: MAX_CALL_SLOTS }, (_, index) => (application.callSlots[index] ? toInputValue(application.callSlots[index]) : '')));
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const min = toInputValue(new Date(Date.now() + 60 * 60 * 1000));
  const max = toInputValue(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));

  const save = async () => {
    const slots = values.filter(Boolean).map(value => new Date(value).getTime());
    if (slots.length < MIN_CALL_SLOTS) {
      setError('call_slots_count');
      return;
    }
    setState('saving');
    setError(null);
    try {
      await saveDraft({ callSlots: slots });
      setState('saved');
    } catch (caught) {
      setError(failureReason(caught));
      setState('idle');
    }
  };

  return (
    <fieldset>
      <legend>{t('verification.call.title')}</legend>
      <p className="hint">{t('verification.call.hint')}</p>
      {values.map((value, index) => (
        <div key={index} className="field">
          <label htmlFor={`slot-${index}`}>{t('verification.call.slot', { number: String(index + 1) })}</label>
          <input id={`slot-${index}`} type="datetime-local" value={value} min={min} max={max}
            onChange={event => { const next = [...values]; next[index] = event.target.value; setValues(next); setState('idle'); }} />
        </div>
      ))}
      {error && (
        <p className="alert" role="alert">
          {t(error === 'call_slots_count' ? 'verification.call.needTwo' : errorKey(error))}
        </p>
      )}
      {state === 'saved' && <p className="ok" role="status">{t('verification.call.saved')}</p>}
      <button type="button" className="secondary" onClick={() => void save()} disabled={state === 'saving'}>
        {t('verification.call.save')}
      </button>
    </fieldset>
  );
}

function Consent({ application }: { application: Application }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (consent: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await saveDraft({ consent });
    } catch (caught) {
      setError(failureReason(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset>
      <legend>{t('verification.consent.title')}</legend>
      <div className="check">
        <input id="consent" type="checkbox" checked={application.consented} disabled={busy}
          onChange={event => void change(event.target.checked)} />
        <label htmlFor="consent">{t('verification.consent.label')}</label>
      </div>
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
    </fieldset>
  );
}

function AwaitingFee({ application }: { application: Application }) {
  const { t } = useI18n();
  const format = useFormat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveDraft({});
    } catch (caught) {
      setError(failureReason(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="fee-title">
      <h2 id="fee-title">{t('verification.fee.title')}</h2>
      {application.feeDueXof !== null && <p className="fee">{t('verification.fee.amount', { amount: format.amount(application.feeDueXof) })}</p>}
      <p>{t('verification.fee.soon')}</p>
      {application.expiresAt && (
        <p className={application.warnedAt ? 'notice' : 'hint'}>
          {t('verification.fee.closesOn', { date: format.date(application.expiresAt) })}
        </p>
      )}
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      <button type="button" className="secondary" onClick={() => void edit()} disabled={busy}>{t('verification.fee.edit')}</button>
    </section>
  );
}

function Submitted({ application }: { application: Application }) {
  const { t } = useI18n();
  const format = useFormat();
  const key = `verification.status.${application.status}` as MessageKey;
  return (
    <section aria-labelledby="status-title">
      <h2 id="status-title">{t(key)}</h2>
      {application.status === 'in_review' && application.reviewDueAt && (
        <p>{t('verification.status.reviewBy', { date: format.date(application.reviewDueAt) })}</p>
      )}
    </section>
  );
}
