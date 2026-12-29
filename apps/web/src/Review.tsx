// Reviewer pages, at /review: the queue, and one application with its
// documents, checklist, decision and history. Loaded only at that address.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { useFormat } from './format';
import { useI18n, type MessageKey } from './i18n';
import {
  CHECK_DOCUMENTS, act, changeItem, loadQueue, loadReview, loadVerified, openDocument,
  type Action, type Check, type CheckResult, type Queue, type QueueItem, type Review, type ReviewDocument, type VerifiedItem,
} from './review';
import { failureReason } from './verification';

const ERROR_KEYS = new Set([
  'not_reviewer', 'own_application', 'not_in_review', 'not_claimed', 'claimed_by_other', 'change_limit', 'checks_incomplete',
  'no_failed_check', 'no_change_marked', 'note_required', 'message_required', 'already_settled', 'not_open', 'not_found',
  'not_provider', 'not_approved', 'changed_concurrently', 'network',
]);
const errorKey = (reason: string) => `review.errors.${ERROR_KEYS.has(reason) ? reason : 'generic'}` as MessageKey;
const RESULTS: CheckResult[] = ['pass', 'changes', 'fail'];
const REFRESH_MS = 60 * 1000;

// The open application is in the address, so a reload or a shared link keeps it.
function useSelected() {
  const read = () => new URLSearchParams(window.location.search).get('application');
  const [selected, setSelected] = useState(read);
  useEffect(() => {
    const sync = () => setSelected(read());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const select = useCallback((id: string | null) => {
    window.history.pushState(null, '', id ? `?application=${encodeURIComponent(id)}` : window.location.pathname);
    setSelected(id);
    window.scrollTo(0, 0);
  }, []);
  return { selected, select };
}

export default function ReviewPages({ user }: { user: User }) {
  const { t } = useI18n();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const { selected, select } = useSelected();

  // Refreshed once: the claim may have been given since the last sign-in. The
  // server checks it on every call.
  useEffect(() => {
    let current = true;
    user.getIdTokenResult(true)
      .then(token => { if (current) setAllowed(token.claims.reviewer === true); }, () => { if (current) setAllowed(false); });
    return () => { current = false; };
  }, [user]);

  if (allowed === null) return <p className="card muted" role="status">{t('loading')}</p>;
  if (!allowed) return <main className="card"><p className="alert">{t('review.errors.not_reviewer')}</p></main>;
  return (
    <main className="card review">
      {selected
        ? <Details key={selected} id={selected} onBack={() => select(null)} />
        : <QueuePage onOpen={select} />}
    </main>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

// "7 h 20 min" or, from two days, "6 d 23 h".
function TimeLeft({ dueAt, soonAt }: { dueAt: number; soonAt: number | null }) {
  const { t } = useI18n();
  const now = useNow();
  const minutes = Math.round(Math.abs(dueAt - now) / 60000);
  const hours = Math.floor(minutes / 60);
  const span = hours >= 48
    ? t('review.spanDays', { days: String(Math.floor(hours / 24)), hours: String(hours % 24) })
    : t('review.spanHours', { hours: String(hours), minutes: String(minutes % 60) });
  if (dueAt <= now) return <strong className="late">{t('review.late', { span })}</strong>;
  return <span className={soonAt !== null && now >= soonAt ? 'soon' : undefined}>{t('review.timeLeft', { span })}</span>;
}

function useCategory() {
  const { t } = useI18n();
  const known = ['beauty', 'home', 'tech', 'health', 'education', 'events', 'automotive', 'legal', 'creative', 'fitness'];
  return (id: string | null) => (id && known.includes(id) ? t(`review.categories.${id}` as MessageKey) : id ?? t('review.none'));
}

function QueuePage({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const format = useFormat();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setQueue(await loadQueue());
      setError(null);
    } catch (caught) {
      setError(failureReason(caught));
    }
  }, []);
  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  const late = queue ? queue.inReview.filter(item => (item.reviewDueAt ?? Infinity) <= Date.now()).length : 0;
  const expiry = (item: QueueItem) => item.expiresAt && t('review.closesOn', { date: format.shortDate(new Date(item.expiresAt)) });

  return (
    <>
      <div className="review-head">
        <h1>{t('review.title')}</h1>
        <button type="button" className="link" onClick={() => void refresh()}>{t('review.refresh')}</button>
      </div>
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      {!queue ? !error && <p className="muted" role="status">{t('loading')}</p> : (
        <>
          <p className={late || queue.missedLast30Days ? 'notice' : 'hint'}>
            {t('review.lateCount', { late: String(late), missed: String(queue.missedLast30Days) })}
          </p>
          <Section title={t('review.sections.inReview')} items={queue.inReview} onOpen={onOpen}
            detail={item => item.reviewDueAt && <TimeLeft dueAt={item.reviewDueAt} soonAt={item.dueSoonAt} />} />
          <Section title={t('review.sections.changesRequested')} items={queue.changesRequested} onOpen={onOpen} detail={expiry} />
          <Section title={t('review.sections.awaitingFee')} items={queue.awaitingFee} onOpen={onOpen} detail={expiry} />
          <Verified onOpen={onOpen} />
        </>
      )}
    </>
  );
}

// Loaded only when asked for: it's needed to revoke a badge, not to review.
function Verified({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useI18n();
  const format = useFormat();
  const [items, setItems] = useState<VerifiedItem[] | null>(null);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      const page = await loadVerified(items?.length ? { before: items[items.length - 1].verifiedAt } : {});
      setItems([...(items ?? []), ...page.items]);
      setMore(page.more);
    } catch (caught) {
      setError(failureReason(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {items && <Section title={t('review.sections.verified')} items={items} partial={more} onOpen={onOpen}
        detail={item => t('review.verified.on', { date: format.shortDate(new Date(item.verifiedAt)) })} />}
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      {more && (
        <button type="button" className="link" disabled={busy} onClick={() => void load()}>
          {t(items ? 'review.verified.more' : 'review.verified.show')}
        </button>
      )}
    </>
  );
}

function Section<Item extends Pick<QueueItem, 'id' | 'status' | 'name' | 'category' | 'reviewer' | 'own'>>({ title, items, partial, detail, onOpen }: {
  title: string; items: Item[]; partial?: boolean; detail: (item: Item) => ReactNode; onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const category = useCategory();
  return (
    <section>
      <h2>{title} ({items.length}{partial && '+'})</h2>
      {!items.length ? <p className="muted">{t('review.empty')}</p> : (
        <ul className="queue">
          {items.map(item => (
            <li key={item.id}>
              <button type="button" onClick={() => onOpen(item.id)} disabled={item.own}>
                <strong>{item.name || t('review.noName')}</strong>
                <span className="muted">{category(item.category)}</span>
                <span>{detail(item)}</span>
                <span className="muted">
                  {item.own ? t('review.own') : !item.reviewer ? item.status === 'in_review' && t('review.unclaimed')
                    : item.reviewer.mine ? t('review.mine') : t('review.heldBy', { name: item.reviewer.name })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Run = (action: Action, quiet?: boolean) => Promise<boolean>;

function Details({ id, onBack }: { id: string; onBack: () => void }) {
  const { t } = useI18n();
  const format = useFormat();
  const category = useCategory();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setReview(await loadReview({ applicationId: id }));
      return true;
    } catch (caught) {
      setError(failureReason(caught));
      return false;
    }
  }, [id]);
  useEffect(() => { void refresh(); }, [refresh]);

  // One action at a time, in order; the page then shows what the server holds.
  // A quiet one (saving notes as the reviewer clicks elsewhere) doesn't disable
  // the buttons, or that very click would be lost.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const run: Run = (action, quiet = false) => {
    if (!quiet) setBusy(true);
    const task = queue.current.then(async () => {
      setError(null);
      try {
        await act({ ...action, applicationId: id });
        await refresh();
        return true;
      } catch (caught) {
        await refresh();
        setError(failureReason(caught));
        return false;
      } finally {
        if (!quiet) setBusy(false);
      }
    });
    queue.current = task;
    return task;
  };

  const back = <button type="button" className="link" onClick={onBack}>← {t('review.back')}</button>;
  const alert = error && <p className="alert" role="alert">{t(errorKey(error))}</p>;
  if (!review) return <>{back}{alert || <p className="muted" role="status">{t('loading')}</p>}</>;

  const { provider } = review;
  const editable = review.status === 'in_review' && review.reviewer?.mine === true;
  return (
    <>
      {back}
      <div className="review-head">
        <h1>{provider.name || t('review.noName')}</h1>
        {review.reviewDueAt && <TimeLeft dueAt={review.reviewDueAt} soonAt={review.dueSoonAt} />}
      </div>
      <p className="muted">{t(`review.statuses.${review.status}` as MessageKey)}</p>
      {alert}
      <Claim review={review} busy={busy} run={run} />

      <dl className="facts">
        <Fact label="review.facts.business">{provider.businessName ?? t('review.none')}</Fact>
        <Fact label="review.facts.category">{category(review.category)}</Fact>
        <Fact label="review.facts.profession">{provider.profession ?? t('review.none')}</Fact>
        <Fact label="review.facts.services">{provider.services.join(', ') || t('review.none')}</Fact>
        <Fact label="review.facts.dob">{provider.dob ? format.day(new Date(provider.dob)) : t('review.none')}</Fact>
        <Fact label="review.facts.phone">
          {provider.phone ? <a href={`tel:${provider.phone}`}>{provider.phone}</a> : t('review.none')}
          {provider.phone && !provider.phoneConfirmed && <> ({t('review.phoneUnconfirmed')})</>}
        </Fact>
        <Fact label="review.facts.callSlots">
          {review.callSlots.length
            ? review.callSlots.map(slot => <span key={slot} className={slot < Date.now() ? 'past' : undefined}>{format.date(new Date(slot))}<br /></span>)
            : t('review.none')}
        </Fact>
        <Fact label="review.facts.fee">
          {review.fee
            ? t(review.fee.source === 'waiver' ? 'review.feeWaived' : 'review.feePaid', { amount: format.amount(review.fee.amountXof) })
            : review.feeDueXof ? t('review.feeDue', { amount: format.amount(review.feeDueXof) }) : t('review.noFee')}
        </Fact>
      </dl>

      {review.status === 'awaiting_fee' && (
        <TextAction title="review.waive.title" hint="review.waive.hint" label="review.waive.reason" button="review.waive.button" empty="review.errors.note_required"
          busy={busy} onSubmit={note => run({ action: 'waive_fee', note })} />
      )}

      {review.changeRequests.map(request => (
        <div key={request.at} className="notice">
          <p><strong>{t('review.requested', { date: format.shortDate(new Date(request.at)) })}</strong>{' '}
            {request.items.map(item => t(`review.items.${item}` as MessageKey)).join(', ')}</p>
          <p>{request.message}</p>
        </div>
      ))}
      {review.decision && (
        <div className="notice">
          <p><strong>{t(`review.statuses.${review.decision.result}` as MessageKey)}</strong> · {format.shortDate(new Date(review.decision.at))}</p>
          {review.decision.message && <p>{review.decision.message}</p>}
          {review.decision.fraud && <p>{t('review.reject.fraud')}</p>}
        </div>
      )}

      {review.status !== 'awaiting_fee' && review.applicableChecks.map(check => (
        <CheckPanel key={`${check}-${review.status}`} check={check} review={review} editable={editable} busy={busy} run={run} onOpened={() => void refresh()} />
      ))}
      {editable && <Decision review={review} busy={busy} run={run} />}
      {review.status === 'approved' && (
        <TextAction title="review.revoke.title" hint="review.revoke.hint" label="review.message" button="review.revoke.button" danger
          busy={busy} empty="review.errors.message_required"
          onSubmit={async message => window.confirm(t('review.revoke.confirm')) && run({ action: 'revoke', message })} />
      )}

      <h2>{t('review.historyTitle')}</h2>
      <ol className="history">
        {review.history.map((entry, index) => (
          <li key={index}>
            <span className="muted">{format.shortDate(new Date(entry.at))}</span>{' '}
            <strong>{t(`review.history.${entry.action}` as MessageKey)}</strong>
            {entry.subject && <> · {t(`review.subjects.${entry.subject}` as MessageKey)}</>}
            {entry.result && <> · {t(`review.results.${entry.result}` as MessageKey)}</>}
            {' '}<span className="muted">({entry.actor === 'system' ? t('review.system') : entry.name || t(`review.actors.${entry.actor}` as MessageKey)})</span>
            {entry.note && <p>{entry.note}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}

function Fact({ label, children }: { label: MessageKey; children: ReactNode }) {
  const { t } = useI18n();
  return <div><dt>{t(label)}</dt><dd>{children}</dd></div>;
}

function Claim({ review, busy, run }: { review: Review; busy: boolean; run: Run }) {
  const { t } = useI18n();
  if (review.status !== 'in_review') return null;
  if (review.reviewer?.mine) {
    return <button type="button" className="secondary" disabled={busy} onClick={() => void run({ action: 'release' })}>{t('review.release')}</button>;
  }
  if (!review.reviewer) {
    return <button type="button" className="primary" disabled={busy} onClick={() => void run({ action: 'claim' })}>{t('review.claim')}</button>;
  }
  const { name } = review.reviewer;
  return (
    <div className="notice">
      <p>{t('review.heldBy', { name })}</p>
      <button type="button" className="secondary" disabled={busy} onClick={() => {
        if (window.confirm(t('review.takeOverConfirm', { name }))) void run({ action: 'claim', takeOver: true });
      }}>{t('review.takeOver')}</button>
    </div>
  );
}

// One text box and one button.
function TextAction({ title, hint, label, button, busy, onSubmit, danger, blocked, empty, children }: {
  title: MessageKey; hint: MessageKey; label: MessageKey; button: MessageKey; busy: boolean; danger?: boolean;
  blocked?: MessageKey | false; empty: MessageKey;
  onSubmit: (text: string) => Promise<boolean>; children?: ReactNode;
}) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const id = `text-${title}`;
  // Why the button is off, said next to it.
  const reason = blocked || (!text.trim() && empty);
  return (
    <fieldset>
      <legend>{t(title)}</legend>
      <p className="hint">{t(hint)}</p>
      {children}
      <label htmlFor={id}>{t(label)}</label>
      <textarea id={id} rows={3} maxLength={1000} value={text} onChange={event => setText(event.target.value)} />
      <div className="row">
        <button type="button" className={danger ? 'danger' : 'accent'} disabled={busy || Boolean(reason)} aria-describedby={`${id}-reason`}
          onClick={() => void onSubmit(text.trim()).then(done => { if (done) setText(''); })}>{t(button)}</button>
        <span id={`${id}-reason`} className="muted">{reason && t(reason)}</span>
      </div>
    </fieldset>
  );
}

function DocumentView({ applicationId, item, enabled, onOpened }: {
  applicationId: string; item: ReviewDocument; enabled: boolean; onOpened: () => void;
}) {
  const { t } = useI18n();
  const format = useFormat();
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = t(`review.subjects.${item.kind}` as MessageKey);
  const pdf = item.contentType === 'application/pdf';

  const open = async () => {
    // A PDF opens in its own tab, created now so the browser doesn't block it.
    const tab = pdf ? window.open('', '_blank') : null;
    setBusy(true);
    setError(null);
    try {
      const { url } = await openDocument({ applicationId, documentId: item.id });
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else if (pdf) {
        window.location.href = url;
      } else {
        setImage(url);
      }
      onOpened(); // logged by the server: shows here and in the history
    } catch (caught) {
      tab?.close();
      setError(failureReason(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="document">
      <p><strong>{label}</strong> <span className="muted">{pdf ? 'PDF' : t('verification.documents.photo')}, {format.size(item.size)}</span></p>
      {enabled && item.opened && <p className="ok">{t('review.openedDocument')}</p>}
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      {enabled && (image
        ? (
          <>
            {/* The link lasts 5 minutes; the image stays once loaded. */}
            <img src={image} alt={label} onError={() => { setImage(null); setError('generic'); }} />
            <button type="button" className="link" onClick={() => setImage(null)}>{t('review.hideDocument')}</button>
          </>
        )
        : (
          <button type="button" className={item.opened ? 'secondary' : 'accent'} disabled={busy} onClick={() => void open()}>
            {t(item.opened ? 'review.reopenDocument' : 'review.openDocument')}
          </button>
        ))}
    </div>
  );
}

function CheckPanel({ check, review, editable, busy, run, onOpened }: {
  check: Check; review: Review; editable: boolean; busy: boolean; run: Run; onOpened: () => void;
}) {
  const { t } = useI18n();
  const saved = review.checks[check];
  const [note, setNote] = useState(saved?.note ?? '');
  const record = (result: CheckResult, quiet = false) => void run({ action: 'record_check', check, result, note: note.trim() }, quiet);

  return (
    <fieldset>
      <legend>{t(`review.subjects.${check}` as MessageKey)}{saved && ` · ${t(`review.results.${saved.result}` as MessageKey)}`}</legend>
      <p className="hint">{t(`review.guides.${check}` as MessageKey)}</p>
      {review.documents.filter(item => CHECK_DOCUMENTS[check].includes(item.kind)).map(item => (
        <DocumentView key={item.id} applicationId={review.id} item={item} enabled={editable} onOpened={onOpened} />
      ))}
      {check === 'call' && review.unansweredCalls > 0 && (
        <p className="notice">{t(review.unansweredCalls >= 2 ? 'review.call.askNewTime' : 'review.call.unanswered', { count: String(review.unansweredCalls) })}</p>
      )}
      {!editable && saved?.note && <p>{saved.note}</p>}
      {editable && (
        <>
          {check === 'call' && (
            <button type="button" className="secondary" disabled={busy} onClick={() => void run({ action: 'record_missed_call' })}>{t('review.call.missed')}</button>
          )}
          <div className="tabs" role="radiogroup" aria-label={t(`review.subjects.${check}` as MessageKey)}>
            {RESULTS.map(option => (
              <button key={option} type="button" role="radio" aria-checked={saved?.result === option} disabled={busy}
                className={`tab${saved?.result === option ? ' active' : ''}`}
                onClick={() => { if (saved?.result !== option) record(option); }}>{t(`review.results.${option}` as MessageKey)}</button>
            ))}
          </div>
          <label htmlFor={`note-${check}`}>{t('review.note')}</label>
          <textarea id={`note-${check}`} rows={2} maxLength={2000} value={note} onChange={event => setNote(event.target.value)}
            onBlur={() => { if (saved && note.trim() !== saved.note) record(saved.result, true); }} />
        </>
      )}
    </fieldset>
  );
}

function Decision({ review, busy, run }: { review: Review; busy: boolean; run: Run }) {
  const { t } = useI18n();
  const [fraud, setFraud] = useState(false);
  const open = review.applicableChecks.filter(check => review.checks[check]?.result !== 'pass');
  const marked = (result: CheckResult) => review.applicableChecks.filter(check => review.checks[check]?.result === result);
  const changes = marked('changes');
  const failed = marked('fail');

  return (
    <>
      <h2>{t('review.decisionTitle')}</h2>
      <fieldset>
        <legend>{t('review.approve.title')}</legend>
        <p className="hint">
          {open.length
            ? t('review.approve.open', { checks: open.map(check => t(`review.subjects.${check}` as MessageKey)).join(', ') })
            : t('review.approve.hint')}
        </p>
        <button type="button" className="primary" disabled={busy || open.length > 0} onClick={() => {
          if (window.confirm(t('review.approve.confirm'))) void run({ action: 'approve' });
        }}>{t('review.approve.button')}</button>
      </fieldset>

      {review.changeRequestsLeft > 0 ? (
        <TextAction title="review.changes.title" hint="review.changes.hint" label="review.message" button="review.changes.button"
          busy={busy} blocked={!changes.length && 'review.errors.no_change_marked'} empty="review.errors.message_required"
          onSubmit={message => run({ action: 'request_changes', message })}>
          {changes.length > 0 && (
            <>
              <p>{t('review.changes.asks')}</p>
              <ul>{changes.map(check => <li key={check}>{t(`review.items.${changeItem(check)}` as MessageKey)}</li>)}</ul>
            </>
          )}
          <p className="hint">{t('review.changes.left', { count: String(review.changeRequestsLeft) })}</p>
        </TextAction>
      ) : <p className="notice">{t('review.errors.change_limit')}</p>}

      <TextAction title="review.reject.title" hint="review.reject.hint" label="review.message"
        button="review.reject.button" danger busy={busy}
        blocked={!failed.length && 'review.errors.no_failed_check'} empty="review.errors.message_required"
        onSubmit={async message => window.confirm(t('review.reject.confirm')) && run({ action: 'reject', message, fraud })}>
        {failed.length > 0 && (
          <p>{t('review.reject.failed', { checks: failed.map(check => t(`review.subjects.${check}` as MessageKey)).join(', ') })}</p>
        )}
        <div className="check">
          <input id="fraud" type="checkbox" checked={fraud} onChange={event => setFraud(event.target.checked)} />
          <label htmlFor="fraud">{t('review.reject.fraud')}</label>
        </div>
      </TextAction>
    </>
  );
}
