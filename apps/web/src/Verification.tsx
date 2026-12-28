import { createContext, useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import type { UploadTask } from 'firebase/storage';
import { CONTACT_EMAIL } from './contact';
import { useFormat } from './format';
import { useI18n, type MessageKey } from './i18n';
import {
  ACCEPTED_TYPES, DOCUMENT_LIMITS, MAX_CALL_SLOTS, checkCallSlots, checkFile, failureReason, newDocumentId, saveDraft,
  submitApplication, uploadDocument, watchApplication,
  type Application, type ChangeItem, type DocumentKind, type StoredDocument,
} from './verification';

const ERROR_KEYS = new Set([
  'not_provider', 'already_submitted', 'document_not_uploaded', 'document_invalid', 'too_many_documents',
  'call_slots_invalid', 'incomplete', 'changed_concurrently', 'already_verified', 'reapply_too_soon', 'reapply_blocked', 'file_type', 'file_size', 'network',
]);
const errorKey = (reason: string) => `verification.errors.${ERROR_KEYS.has(reason) ? reason : 'generic'}` as MessageKey;

// What pays the fee is supplied by the page (payments); without it, the fee
// waits for a waiver. Verification never imports payments.
export type FeeStep = (application: { id: string; feeDueXof: number }) => ReactNode;

export function Verification({ uid, feeStep }: { uid: string; feeStep?: FeeStep }) {
  const { t } = useI18n();
  const [application, setApplication] = useState<Application | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => watchApplication(uid, next => { setFailed(false); setApplication(next); }, () => setFailed(true)), [uid]);

  if (failed) return <p className="alert" role="alert">{t('errors.network')}</p>;
  if (application === undefined) return <p className="muted" role="status">{t('loading')}</p>;
  if (!application || ['closed', 'rejected', 'revoked'].includes(application.status)) {
    return <Intro previous={application} />;
  }
  if (application.status === 'draft' || application.status === 'changes_requested') return <DraftForm uid={uid} application={application} />;
  if (application.status === 'awaiting_fee') return <AwaitingFee application={application} feeStep={feeStep} />;
  return <Submitted application={application} />;
}

function Intro({ previous }: { previous: Application | null }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const format = useFormat();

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

  const cannotReapply = (previous?.status === 'rejected' || previous?.status === 'revoked') && (!previous.reapplyAt || previous.reapplyAt.getTime() > Date.now());

  return (
    <section aria-labelledby="verification-title">
      {previous?.status === 'closed' && (
        <p className="notice">{t(previous.closedReason === 'unpaid' ? 'verification.closed.unpaid'
          : previous.closedReason === 'no_reply' ? 'verification.closed.noReply' : 'verification.closed.other')}</p>
      )}
      {previous?.status === 'rejected' && (
        <div className="notice">
          <p><strong>{t('verification.status.rejected')}</strong></p>
          {previous.decisionMessage && <p>{previous.decisionMessage}</p>}
          <p>{previous.reapplyAt
            ? t('verification.rejected.reapply', { date: format.date(previous.reapplyAt) })
            : t('verification.errors.reapply_blocked')}</p>
        </div>
      )}
      {previous?.status === 'revoked' && (
        <div className="notice">
          <p><strong>{t('verification.status.revoked')}</strong></p>
          {previous.decisionMessage && <p>{previous.decisionMessage}</p>}
          {previous.reapplyAt && <p>{t('verification.rejected.reapply', { date: format.date(previous.reapplyAt) })}</p>}
          <p>{t('verification.revoked.contact')} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
        </div>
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
      <button type="button" className="primary" onClick={() => void start()} disabled={busy || cannotReapply}>
        {t(previous ? 'verification.intro.startNew' : 'verification.intro.start')}
      </button>
    </section>
  );
}

// Every save on the draft goes through this, so the page shows one status for
// all of them. A failure is kept under its key until that part saves again or
// is forgotten; a failure with no task (an invalid entry) can't be retried.
type Saves = {
  run: (key: string, task: () => Promise<unknown>) => Promise<void>;
  hold: () => () => void;
  block: (key: string) => void;
  forget: (key: string) => void;
};
const SavesContext = createContext<Saves | null>(null);
const useSaves = () => useContext(SavesContext) as Saves;

function useSaveTracker() {
  const [pending, setPending] = useState(0);
  const failures = useRef(new Map<string, (() => Promise<unknown>) | null>());
  const [failed, setFailed] = useState({ count: 0, retryable: 0 });
  const saves = useMemo<Saves>(() => {
    const sync = () => {
      const tasks = [...failures.current.values()];
      setFailed({ count: tasks.length, retryable: tasks.filter(Boolean).length });
    };
    const hold = () => {
      setPending(count => count + 1);
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        setPending(count => count - 1);
      };
    };
    return {
      hold,
      run: async (key, task) => {
        const release = hold();
        try {
          await task();
          failures.current.delete(key);
        } catch (caught) {
          failures.current.set(key, task);
          throw caught;
        } finally {
          sync();
          release();
        }
      },
      block: key => { failures.current.set(key, null); sync(); },
      forget: key => { if (failures.current.delete(key)) sync(); },
    };
  }, []);
  const retry = () => {
    for (const [key, task] of [...failures.current]) {
      if (task) void saves.run(key, task).catch(() => undefined);
    }
  };
  return { saves, pending, failed, retry };
}

function SaveStatus({ pending, failed, retry, savedAt }: {
  pending: number; failed: { count: number; retryable: number }; retry: () => void; savedAt: Date | null;
}) {
  const { t } = useI18n();
  const format = useFormat();
  let body;
  if (pending > 0) {
    body = <span className="muted">{t('verification.save.saving')}</span>;
  } else if (failed.count > 0) {
    body = (
      <>
        <span className="save-failed">{t('verification.save.failed')}</span>
        {failed.retryable > 0 && <> <button type="button" className="link" onClick={retry}>{t('errors.retry')}</button></>}
      </>
    );
  } else if (savedAt) {
    body = (
      <span className="save-ok">
        {format.isToday(savedAt)
          ? t('verification.save.savedAt', { time: format.time(savedAt) })
          : t('verification.save.savedOn', { date: format.date(savedAt) })}
      </span>
    );
  } else {
    return null;
  }
  return <div className="save-status" role="status">{body}</div>;
}

type Commit = (change: (documents: { id: string; kind: DocumentKind }[]) => { id: string; kind: DocumentKind }[]) => Promise<void>;

function DraftForm({ uid, application }: { uid: string; application: Application }) {
  const { t, language } = useI18n();
  const format = useFormat();
  // Answering a change request shows only what was asked for.
  const request = application.changeRequest;
  const asks = (item: ChangeItem) => !request || request.items.includes(item);
  const [identity, setIdentity] = useState<'id_card' | 'passport'>(
    application.documents.some(item => item.kind === 'passport') ? 'passport' : 'id_card',
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { saves, pending, failed, retry } = useSaveTracker();

  // Leaving while something is saving, or didn't save, loses it: ask first.
  const unsaved = pending > 0 || failed.count > 0;
  useEffect(() => {
    if (!unsaved) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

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
      await submitApplication(language);
    } catch (caught) {
      setError(failureReason(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SavesContext.Provider value={saves}>
      <section aria-labelledby="draft-title">
        <h2 id="draft-title">{t(request ? 'verification.status.changes_requested' : 'verification.draft.title')}</h2>
        {request && (
          <div className="notice">
            <p>{request.message}</p>
            <ul>{request.items.map(item => <li key={item}>{t(`verification.submit.missing.${item}`)}</li>)}</ul>
          </div>
        )}
        <SaveStatus pending={pending} failed={failed} retry={retry} savedAt={application.updatedAt} />
        <p className="hint">
          {request ? application.expiresAt && t('verification.changes.closesOn', { date: format.date(application.expiresAt) })
            : application.warnedAt && application.expiresAt
            ? t('verification.draft.warned', { date: format.date(application.expiresAt) })
            : t('verification.draft.expiry')}
        </p>

        {asks('identity') && <fieldset>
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
        </fieldset>}

        {asks('selfie') && <fieldset>
          <legend>{t('verification.documents.selfie')}</legend>
          <p className="hint">{t('verification.documents.selfieHint')}</p>
          {slot('selfie', 'verification.documents.selfie', 'user')}
        </fieldset>}

        {asks('business') && <fieldset>
          <legend>{t('verification.documents.businessTitle')}</legend>
          <p className="hint">{t('verification.documents.businessHint')}</p>
          {slot('ifu', 'verification.documents.ifu')}
          {slot('rccm', 'verification.documents.rccm')}
        </fieldset>}

        {asks('qualifications') && <fieldset>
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
        </fieldset>}

        {application.callTimesNeeded && <CallTimes application={application} />}
        {!request && <Consent application={application} />}

        {application.missing.length > 0 && (
          <div className="notice">
            <p>{t('verification.submit.missingTitle')}</p>
            <ul>{application.missing.map(item => <li key={item}>{t(`verification.submit.missing.${item}` as MessageKey)}</li>)}</ul>
          </div>
        )}
        {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
        <p className="hint">{t(request ? 'verification.changes.hint' : 'verification.submit.hint')}</p>
        <button type="button" className="primary" onClick={() => void submit()}
          disabled={submitting || unsaved || application.missing.length > 0}>
          {t(request ? 'verification.changes.button' : 'verification.submit.button')}
        </button>
      </section>
    </SavesContext.Provider>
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
  const saves = useSaves();
  const [saveKey] = useState(() => `document-${newDocumentId()}`);
  useEffect(() => () => saves.forget(saveKey), [saves, saveKey]);
  const [upload, setUpload] = useState<UploadState>({ state: 'idle' });
  const [removing, setRemoving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inputId = `file-${kind}-${existing?.id ?? 'new'}`;

  const start = (file: File) => {
    saves.forget(saveKey);
    const problem = checkFile(file);
    if (problem) {
      setUpload({ state: 'failed', reason: problem, file: null });
      return;
    }
    const documentId = newDocumentId();
    const task = uploadDocument(uid, applicationId, documentId, file);
    const release = saves.hold();
    setUpload({ state: 'uploading', percent: 0, task });
    task.on('state_changed', snapshot => {
      setUpload({ state: 'uploading', percent: Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100), task });
    }, caught => {
      setUpload({ state: 'failed', reason: failureReason(caught), file });
      release();
    }, () => {
      // Recorded only once stored; a replacement takes the old file's place.
      // A failed save is retried from the status bar without uploading again.
      void saves.run(saveKey, () => commit(documents => [...documents.filter(item => item.id !== existing?.id), { id: documentId, kind }])
        .then(() => setUpload({ state: 'idle' }), caught => {
          setUpload({ state: 'failed', reason: failureReason(caught), file });
          throw caught;
        })).catch(() => undefined);
      release();
    });
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) start(file);
  };

  const remove = () => {
    if (!existing) return;
    saves.forget(saveKey);
    void saves.run(saveKey, async () => {
      setRemoving(true);
      try {
        await commit(documents => documents.filter(item => item.id !== existing.id));
        setUpload({ state: 'idle' });
      } catch (caught) {
        setUpload({ state: 'failed', reason: failureReason(caught), file: null });
        throw caught;
      } finally {
        setRemoving(false);
      }
    }).catch(() => undefined);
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
            <button type="button" className="danger" onClick={remove} disabled={removing}>
              {t('verification.documents.remove')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Call times are read and written in Benin time, like every date on the page,
// whatever zone the device is set to. datetime-local values carry no zone, so
// they're converted here. Benin is UTC+1 all year (no daylight saving).
const BENIN_OFFSET_MS = 60 * 60 * 1000;
function toInputValue(date: Date) {
  return new Date(date.getTime() + BENIN_OFFSET_MS).toISOString().slice(0, 16);
}
function fromInputValue(value: string) {
  return new Date(`${value}:00+01:00`).getTime();
}

// Call times save a moment after the last change, like the rest of the draft.
const CALL_SAVE_DELAY_MS = 800;

function CallTimes({ application }: { application: Application }) {
  const { t } = useI18n();
  const format = useFormat();
  const saves = useSaves();
  const [values, setValues] = useState<string[]>(() =>
    Array.from({ length: MAX_CALL_SLOTS }, (_, index) => (application.callSlots[index] ? toInputValue(application.callSlots[index]) : '')));
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<{ id: number; release: () => void } | null>(null);
  const min = toInputValue(new Date(Date.now() + 60 * 60 * 1000));
  const max = toInputValue(new Date(Date.now() + application.callWindowHours * 60 * 60 * 1000));

  const cancelPending = () => {
    if (!timer.current) return;
    window.clearTimeout(timer.current.id);
    timer.current.release();
    timer.current = null;
  };
  useEffect(() => cancelPending, []);

  const save = (times: number[]) => saves.run('call-times', async () => {
    setError(null);
    try {
      await saveDraft({ callSlots: times });
    } catch (caught) {
      setError(failureReason(caught));
      throw caught;
    }
  });

  const change = (index: number, value: string) => {
    const next = [...values];
    next[index] = value;
    setValues(next);
    cancelPending();
    saves.forget('call-times');
    const release = saves.hold();
    const id = window.setTimeout(() => {
      timer.current = null;
      const times = next.filter(Boolean).map(fromInputValue);
      const problem = checkCallSlots(times, application.callWindowHours);
      setError(problem);
      if (problem) saves.block('call-times');
      else void save(times).catch(() => undefined);
      release();
    }, CALL_SAVE_DELAY_MS);
    timer.current = { id, release };
  };

  return (
    <fieldset>
      <legend>{t('verification.call.title')}</legend>
      <p className="hint">{t('verification.call.hint', { duration: format.duration(application.callWindowHours) })}</p>
      {values.map((value, index) => (
        <div key={index} className="field">
          <label htmlFor={`slot-${index}`}>{t('verification.call.slot', { number: String(index + 1) })}</label>
          <input id={`slot-${index}`} type="datetime-local" value={value} min={min} max={max}
            onChange={event => change(index, event.target.value)} />
        </div>
      ))}
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
    </fieldset>
  );
}

function Consent({ application }: { application: Application }) {
  const { t } = useI18n();
  const saves = useSaves();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (consent: boolean) => void saves.run('consent', async () => {
    setBusy(true);
    setError(null);
    try {
      await saveDraft({ consent });
    } catch (caught) {
      setError(failureReason(caught));
      throw caught;
    } finally {
      setBusy(false);
    }
  }).catch(() => undefined);

  return (
    <fieldset>
      <legend>{t('verification.consent.title')}</legend>
      <div className="check">
        <input id="consent" type="checkbox" checked={application.consented} disabled={busy}
          onChange={event => change(event.target.checked)} />
        <label htmlFor="consent">{t('verification.consent.label')}</label>
      </div>
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
    </fieldset>
  );
}

function AwaitingFee({ application, feeStep }: { application: Application; feeStep?: FeeStep }) {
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
      {feeStep && application.feeDueXof !== null
        ? feeStep({ id: application.id, feeDueXof: application.feeDueXof })
        : <p>{t('verification.fee.soon')}</p>}
      {application.reviewHours !== null && <p>{t('verification.fee.reviewWithin', { duration: format.duration(application.reviewHours) })}</p>}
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
      {application.status === 'approved' && application.decidedAt && (
        <p>{t('verification.status.approvedOn', { date: format.day(application.decidedAt) })}</p>
      )}
    </section>
  );
}
