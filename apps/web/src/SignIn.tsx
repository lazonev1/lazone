import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  getAdditionalUserInfo, RecaptchaVerifier, signInWithEmailAndPassword, signInWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import { auth } from './firebase';
import { authErrorKey, normalizePhone } from './authErrors';
import { useI18n, type MessageKey } from './i18n';

type Method = 'phone' | 'email';

type Props = {
  notice: MessageKey | null;
  // While a phone sign-in is being checked, the page keeps showing this form.
  onBusyChange: (busy: boolean) => void;
  onNotice: (notice: MessageKey | null) => void;
};

export function SignIn({ notice, onBusyChange, onNotice }: Props) {
  const { t } = useI18n();
  const [method, setMethod] = useState<Method>('phone');
  const [error, setError] = useState<MessageKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [smsCode, setSmsCode] = useState('');
  const confirmation = useRef<ConfirmationResult | null>(null);
  const recaptcha = useRef<RecaptchaVerifier | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => () => recaptcha.current?.clear(), []);

  function resetRecaptcha() {
    recaptcha.current?.clear();
    recaptcha.current = null;
  }

  async function run(action: () => Promise<void>) {
    setError(null);
    onNotice(null);
    setSubmitting(true);
    try {
      await action();
    } catch (caught) {
      setError(authErrorKey(caught));
    } finally {
      setSubmitting(false);
    }
  }

  function sendCode(event: FormEvent) {
    event.preventDefault();
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setError('errors.invalidPhone');
      return;
    }
    void run(async () => {
      recaptcha.current ??= new RecaptchaVerifier(auth, 'recaptcha-container', { size: 'invisible' });
      try {
        confirmation.current = await signInWithPhoneNumber(auth, normalized, recaptcha.current);
        setSentTo(normalized);
      } catch (caught) {
        resetRecaptcha();
        throw caught;
      }
    });
  }

  function verifyCode(event: FormEvent) {
    event.preventDefault();
    const pending = confirmation.current;
    if (!pending) return;
    void run(async () => {
      onBusyChange(true);
      try {
        const result = await pending.confirm(smsCode.trim());
        // Phone sign-in creates an account for unknown numbers. Accounts are
        // created in the app only, so undo it and say so.
        if (getAdditionalUserInfo(result)?.isNewUser) {
          await result.user.delete();
          setSentTo(null);
          setSmsCode('');
          onNotice('errors.noAccount');
        }
      } finally {
        onBusyChange(false);
      }
    });
  }

  function signInWithEmail(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    });
  }

  const message = error ?? notice;

  return (
    <main className="card">
      <h1>{t('signIn.title')}</h1>
      <p className="muted">{t('signIn.subtitle')}</p>

      {message && <p className="alert" role="alert">{t(message)}</p>}

      <div className="tabs" role="radiogroup" aria-label={t('signIn.methods')}>
        {(['phone', 'email'] as const).map(option => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={method === option}
            className={method === option ? 'tab active' : 'tab'}
            onClick={() => { setMethod(option); setError(null); }}
          >
            {t(option === 'phone' ? 'signIn.withPhone' : 'signIn.withEmail')}
          </button>
        ))}
      </div>

      {method === 'phone' && !sentTo && (
        <form onSubmit={sendCode}>
          <label htmlFor="phone">{t('signIn.phoneLabel')}</label>
          <input id="phone" type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={event => setPhone(event.target.value)} aria-describedby="phone-hint" />
          <p id="phone-hint" className="hint">{t('signIn.phoneHint')}</p>
          <button type="submit" className="primary" disabled={submitting}>{t('signIn.sendCode')}</button>
        </form>
      )}

      {method === 'phone' && sentTo && (
        <form onSubmit={verifyCode}>
          <p>{t('signIn.codeSentTo', { phone: sentTo })}</p>
          <label htmlFor="sms-code">{t('signIn.codeLabel')}</label>
          <input id="sms-code" inputMode="numeric" autoComplete="one-time-code" required value={smsCode} onChange={event => setSmsCode(event.target.value)} />
          <button type="submit" className="primary" disabled={submitting}>{t('signIn.verifyCode')}</button>
          <button type="button" className="link" onClick={() => { setSentTo(null); setSmsCode(''); resetRecaptcha(); }}>
            {t('signIn.changeNumber')}
          </button>
        </form>
      )}

      {method === 'email' && (
        <form onSubmit={signInWithEmail}>
          <label htmlFor="email">{t('signIn.emailLabel')}</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} />
          <label htmlFor="password">{t('signIn.passwordLabel')}</label>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} />
          <button type="submit" className="primary" disabled={submitting}>{t('signIn.submit')}</button>
        </form>
      )}

      <div id="recaptcha-container" />
    </main>
  );
}
