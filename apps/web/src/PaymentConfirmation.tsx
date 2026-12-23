// The provider's proof of payment (payments): a printable page built from the
// ledger entry. It replaces FedaPay's receipt, whose link the API doesn't
// reliably return (docs/verification-payments.md).
import { useCallback, useEffect, useState } from 'react';
import logo from './assets/lazone-logo.png';
import { useI18n, type MessageKey } from './i18n';
import { localNumber, useFormat, usePayments } from './Payment';
import type { Payment } from './payments';

const CONTACT_EMAIL = 'lazonev22@gmail.com';
const PARAMETER = 'receipt';
const openReference = () => new URLSearchParams(window.location.search).get(PARAMETER);

function urlFor(reference: string | null) {
  const parameters = new URLSearchParams(window.location.search);
  if (reference) parameters.set(PARAMETER, reference);
  else parameters.delete(PARAMETER);
  const search = parameters.toString();
  return `${window.location.pathname}${search ? `?${search}` : ''}`;
}

// The open confirmation lives in the address, so reload and the browser's Back work.
export function useOpenConfirmation() {
  const [reference, setReference] = useState(openReference);
  useEffect(() => {
    const read = () => setReference(openReference());
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const open = useCallback((next: string | null) => {
    window.history.pushState(null, '', urlFor(next));
    setReference(next);
    window.scrollTo(0, 0);
  }, []);
  return { reference, open };
}

// "+2290197000001" -> "01 •• •• 00 01": enough to recognise one's own number.
function maskedNumber(phone: string | null) {
  const groups = localNumber(phone).split(' ').filter(Boolean);
  return groups.map((group, index) => (index === 0 || index >= groups.length - 2 ? group : '••')).join(' ');
}

export function PaymentConfirmation({ uid, reference, onClose }: {
  uid: string; reference: string; onClose: () => void;
}) {
  const { t } = useI18n();
  const { payments, failed } = usePayments(uid);
  const payment = payments?.find(item => item.reference === reference && item.status === 'approved');

  // Browsers suggest the page title as the PDF's file name.
  useEffect(() => {
    const previous = document.title;
    document.title = `LaZone - ${reference}`;
    return () => { document.title = previous; };
  }, [reference]);

  let content;
  if (failed) content = <p className="alert" role="alert">{t('errors.network')}</p>;
  else if (payments === null) content = <p className="muted" role="status">{t('loading')}</p>;
  else if (!payment) content = <p className="alert" role="alert">{t('payment.confirmation.notFound')}</p>;
  else content = <Confirmation payment={payment} />;

  return (
    <main className="card confirmation">
      <div className="confirmation-tools">
        <button type="button" className="link" onClick={onClose}>{t('payment.confirmation.back')}</button>
        {payment && (
          <button type="button" className="primary" onClick={() => window.print()}>{t('payment.confirmation.print')}</button>
        )}
      </div>
      {content}
    </main>
  );
}

function Confirmation({ payment }: { payment: Payment }) {
  const { t } = useI18n();
  const format = useFormat();
  const amount = t('payment.amount', { amount: format.amount(payment.amountXof) });
  const method = payment.carrier ? `${t(`payment.carriers.${payment.carrier}` as MessageKey)} Mobile Money` : 'Mobile Money';
  const number = maskedNumber(payment.phone);

  return (
    <article>
      <img className="confirmation-logo" src={logo} alt="LaZone" width="170" height="37" />
      {payment.test && <p className="notice">{t('payment.confirmation.test')}</p>}
      <header className="confirmation-head">
        <h1>{t('payment.confirmation.title')}</h1>
        <dl>
          <div><dt>{t('payment.confirmation.number')}</dt><dd>{payment.reference}</dd></div>
          {payment.transactionId !== null && (
            <div><dt>{t('payment.confirmation.transaction')}</dt><dd>{payment.transactionId}</dd></div>
          )}
          {payment.approvedAt && (
            <div>
              <dt>{t('payment.confirmation.date')}</dt>
              <dd>{t('payment.confirmation.beninTime', { date: format.date(payment.approvedAt) })}</dd>
            </div>
          )}
          <div><dt>{t('payment.confirmation.method')}</dt><dd>{number ? `${method} – ${number}` : method}</dd></div>
          {payment.payerName && <div><dt>{t('payment.confirmation.paidBy')}</dt><dd>{payment.payerName}</dd></div>}
        </dl>
      </header>

      <table>
        <thead>
          <tr>
            <th scope="col">{t('payment.confirmation.description')}</th>
            <th scope="col">{t('payment.confirmation.quantity')}</th>
            <th scope="col">{t('payment.confirmation.unitPrice')}</th>
            <th scope="col">{t('payment.confirmation.amount')}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{t(`payment.purposes.${payment.purpose.type}` as MessageKey)}</td>
            <td>1</td>
            <td>{amount}</td>
            <td>{amount}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr><th scope="row" colSpan={3}>{t('payment.confirmation.total')}</th><td>{amount}</td></tr>
        </tfoot>
      </table>
      <p className="hint">
        {t('payment.confirmation.help')}{' '}
        <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(payment.reference)}`}>{CONTACT_EMAIL}</a>
      </p>
    </article>
  );
}
