// Payment pages (payments): the payment step shown inside a purpose's flow, and
// the provider's payment history. They know a purpose
// only as { type, id }; the verification page never imports this file.
import { useEffect, useState } from 'react';
import { useI18n, type MessageKey } from './i18n';
import {
  CARRIERS, REQUEST_MIN_INTERVAL_MS, paymentFailure, startPayment, watchPayments,
  type Carrier, type Payment, type Purpose,
} from './payments';

const TIME_ZONE = 'Africa/Porto-Novo';
const ERROR_KEYS = new Set([
  'phone_invalid', 'carrier_invalid', 'terms_not_accepted', 'request_too_soon', 'too_many_requests',
  'payment_unavailable', 'payment_refused', 'nothing_due', 'network',
]);
const errorKey = (reason: string) => `payment.errors.${ERROR_KEYS.has(reason) ? reason : 'generic'}` as MessageKey;

export function useFormat() {
  const { language } = useI18n();
  const locale = language === 'fr' ? 'fr-BJ' : 'en-GB';
  return {
    amount: (xof: number) => new Intl.NumberFormat(locale).format(xof),
    date: (date: Date) => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE }).format(date),
  };
}

export function usePayments(uid: string) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => watchPayments(uid, next => { setFailed(false); setPayments(next); }, () => setFailed(true)), [uid]);
  return { payments, failed };
}

const samePurpose = (a: Purpose, b: Purpose) => a?.type === b.type && a?.id === b.id;

// Re-renders every second while `until` is in the future.
function useSecondsLeft(until: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null || until <= Date.now()) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

// "+22901970000 00" -> "01 97 00 00 00" for display and the input.
export function localNumber(phone: string | null) {
  if (!phone) return '';
  const digits = phone.replace(/^\+229/, '');
  return digits.replace(/(\d{2})(?=\d)/g, '$1 ');
}

export function PaymentStep({ uid, purpose, amountXof, defaultPhone }: {
  uid: string; purpose: Purpose; amountXof: number; defaultPhone?: string | null;
}) {
  const { t } = useI18n();
  const { payments, failed } = usePayments(uid);
  const [editing, setEditing] = useState(false);

  if (failed) return <p className="alert" role="alert">{t('errors.network')}</p>;
  if (payments === null) return <p className="muted" role="status">{t('loading')}</p>;

  const latest = payments.filter(item => samePurpose(item.purpose, purpose)).sort((a, b) => b.attempt - a.attempt)[0];
  if (latest?.status === 'approved') return <p className="ok" role="status">{t('payment.received')}</p>;
  if (latest?.status === 'pending' && latest.channel && !editing) {
    return <Waiting payment={latest} purpose={purpose} onChange={() => setEditing(true)} />;
  }
  return (
    <PaymentForm purpose={purpose} amountXof={amountXof} previous={latest ?? null}
      defaultPhone={latest?.phone ?? defaultPhone ?? null} onStarted={() => setEditing(false)} />
  );
}

function PaymentForm({ purpose, amountXof, previous, defaultPhone, onStarted }: {
  purpose: Purpose; amountXof: number; previous: Payment | null; defaultPhone: string | null; onStarted: () => void;
}) {
  const { t } = useI18n();
  const format = useFormat();
  const [carrier, setCarrier] = useState<Carrier>(previous?.carrier ?? 'mtn');
  const [phone, setPhone] = useState(localNumber(defaultPhone));
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(paymentFailure(caught));
    } finally {
      setBusy(false);
    }
  };

  const payByRequest = () => run(async () => {
    await startPayment({ purpose, channel: 'payment_request', carrier, phone, acceptNoRefund: true });
    onStarted();
  });
  const payOnFedaPay = () => run(async () => {
    const { url } = await startPayment({ purpose, channel: 'hosted_page', acceptNoRefund: true });
    if (url) window.location.assign(url);
  });

  const notice = previous?.status === 'expired' ? 'payment.expired'
    : previous && ['declined', 'canceled'].includes(previous.status) ? 'payment.declined' : null;

  return (
    <fieldset>
      <legend>{t('payment.title')}</legend>
      {notice && <p className="notice">{t(notice)}</p>}
      <p className="hint">{t('payment.lead')}</p>

      <div className="tabs" role="radiogroup" aria-label={t('payment.carrier')}>
        {CARRIERS.map(option => (
          <button key={option} type="button" role="radio" aria-checked={carrier === option}
            className={`tab${carrier === option ? ' active' : ''}`} onClick={() => setCarrier(option)}>
            {t(`payment.carriers.${option}` as MessageKey)}
          </button>
        ))}
      </div>
      <div className="field">
        <label htmlFor="momo-phone">{t('payment.phone')}</label>
        <input id="momo-phone" type="tel" inputMode="tel" autoComplete="tel-national" value={phone}
          onChange={event => setPhone(event.target.value)} aria-describedby="momo-phone-hint" />
        <p id="momo-phone-hint" className="hint">{t('payment.phoneHint')}</p>
      </div>

      <div className="check">
        <input id="no-refund" type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
        <label htmlFor="no-refund">{t('payment.noRefund', { amount: format.amount(amountXof) })}</label>
      </div>

      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      <button type="button" className="primary" onClick={() => void payByRequest()} disabled={busy || !accepted || !phone.trim()}>
        {t('payment.pay', { amount: format.amount(amountXof) })}
      </button>
      <button type="button" className="link" onClick={() => void payOnFedaPay()} disabled={busy || !accepted}>
        {t('payment.hostedPage')}
      </button>
    </fieldset>
  );
}

function Waiting({ payment, purpose, onChange }: { payment: Payment; purpose: Purpose; onChange: () => void }) {
  const { t } = useI18n();
  const format = useFormat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRequestAt = payment.lastRequestAt ? payment.lastRequestAt.getTime() + REQUEST_MIN_INTERVAL_MS : null;
  const secondsLeft = useSecondsLeft(nextRequestAt);

  const again = async () => {
    setBusy(true);
    setError(null);
    try {
      if (payment.channel === 'hosted_page') {
        const { url } = await startPayment({ purpose, channel: 'hosted_page', acceptNoRefund: true });
        if (url) window.location.assign(url);
      } else {
        await startPayment({
          purpose, channel: 'payment_request', carrier: payment.carrier ?? 'mtn', phone: payment.phone ?? '', acceptNoRefund: true,
        });
      }
    } catch (caught) {
      setError(paymentFailure(caught));
    } finally {
      setBusy(false);
    }
  };

  const byRequest = payment.channel === 'payment_request';
  return (
    <fieldset>
      <legend>{t('payment.title')}</legend>
      <p>
        {byRequest
          ? t('payment.waitingRequest', { amount: format.amount(payment.amountXof), phone: localNumber(payment.phone) })
          : t('payment.waitingHosted', { amount: format.amount(payment.amountXof) })}
      </p>
      <p className="muted" role="status">{t('payment.waiting')}</p>
      {error && <p className="alert" role="alert">{t(errorKey(error))}</p>}
      <div className="row">
        <button type="button" className="secondary" onClick={() => void again()} disabled={busy || (byRequest && secondsLeft > 0)}>
          {byRequest
            ? (secondsLeft > 0 ? t('payment.resendIn', { seconds: String(secondsLeft) }) : t('payment.resend'))
            : t('payment.reopenHosted')}
        </button>
        <button type="button" className="link" onClick={onChange} disabled={busy}>
          {t(byRequest ? 'payment.changeNumber' : 'payment.useRequest')}
        </button>
      </div>
    </fieldset>
  );
}

// Approved payments, each with its confirmation page. Nothing when there are none.
export function PaymentHistory({ uid, onOpen }: { uid: string; onOpen: (reference: string) => void }) {
  const { t } = useI18n();
  const format = useFormat();
  const { payments } = usePayments(uid);
  const paid = (payments ?? []).filter(item => item.status === 'approved');
  if (!paid.length) return null;
  return (
    <section aria-labelledby="payments-title">
      <h2 id="payments-title">{t('payment.historyTitle')}</h2>
      <ul className="payments">
        {paid.map(item => (
          <li key={item.reference}>
            <span>{t(`payment.purposes.${item.purpose.type}` as MessageKey)}</span>
            <span>{t('payment.amount', { amount: format.amount(item.amountXof) })}</span>
            {item.approvedAt && <span className="muted">{format.date(item.approvedAt)}</span>}
            <button type="button" className="link" onClick={() => onOpen(item.reference)}>{t('payment.receipt')}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
