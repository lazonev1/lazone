import { Suspense, lazy, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { hasHandoffCode, redeemHandoffCode } from './handoff';
import { useI18n, type MessageKey } from './i18n';
import { SignIn } from './SignIn';
import { PaymentHistory, PaymentStep } from './Payment';
import { PaymentConfirmation, useOpenConfirmation } from './PaymentConfirmation';
import { Terms, TERMS_PATH } from './Terms';
import { Verification } from './Verification';

// Staff only, so providers never download it.
const ReviewPages = lazy(() => import('./Review'));
const REVIEW_PATH = '/review';

type Profile = { firstName?: string; role?: string };
// `uid` ties the result to the account it was loaded for, so a previous
// account's state never shows, even for one render, after the user changes.
type Account =
  | { state: 'loading' }
  | { state: 'ready'; uid: string; profile: Profile }
  | { state: 'blocked'; uid: string; reason: MessageKey }
  | { state: 'error'; uid: string };

const PROVIDER_ROLES = new Set(['provider', 'both']);

export function App() {
  const { t, language, setLanguage } = useI18n();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [handoffPending, setHandoffPending] = useState(hasHandoffCode());
  const [signInBusy, setSignInBusy] = useState(false);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [account, setAccount] = useState<Account>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  useEffect(() => {
    if (!hasHandoffCode()) return;
    void redeemHandoffCode().then(signedIn => {
      if (!signedIn) setNotice('handoff.failed');
      setHandoffPending(false);
    });
  }, []);

  useEffect(() => {
    if (!user || signInBusy) return;
    let current = true;
    const { uid } = user;
    getDoc(doc(db, 'users', uid))
      .then(snapshot => {
        if (!current) return;
        if (!snapshot.exists()) setAccount({ state: 'blocked', uid, reason: 'account.incomplete' });
        else {
          const profile = snapshot.data() as Profile;
          setAccount(PROVIDER_ROLES.has(profile.role ?? '')
            ? { state: 'ready', uid, profile }
            : { state: 'blocked', uid, reason: 'account.notProvider' });
        }
      })
      .catch(() => current && setAccount({ state: 'error', uid }));
    return () => { current = false; };
  }, [user, signInBusy, attempt]);

  let content;
  if (window.location.pathname === TERMS_PATH) {
    content = <Terms />;
  } else if (user === undefined || handoffPending) {
    content = <p className="card muted" role="status">{t(handoffPending ? 'handoff.signingIn' : 'loading')}</p>;
  } else if (!user || signInBusy) {
    content = <SignIn notice={notice} onBusyChange={setSignInBusy} onNotice={setNotice} />;
  } else if (window.location.pathname === REVIEW_PATH) {
    content = (
      <Suspense fallback={<p className="card muted" role="status">{t('loading')}</p>}>
        <ReviewPages key={user.uid} user={user} />
        <div className="card review actions">
          <button type="button" className="secondary" onClick={() => void signOut(auth)}>{t('home.signOut')}</button>
        </div>
      </Suspense>
    );
  } else {
    const loaded: Account = account.state !== 'loading' && account.uid === user.uid ? account : { state: 'loading' };
    content = <SignedIn user={user} account={loaded} onRetry={() => { setAccount({ state: 'loading' }); setAttempt(value => value + 1); }} />;
  }

  return (
    <>
      <header className="topbar">
        <span className="brand">LaZone</span>
        <button
          type="button"
          className="link"
          lang={language === 'fr' ? 'en' : 'fr'}
          aria-label={t('language.switchLabel')}
          onClick={() => setLanguage(language === 'fr' ? 'en' : 'fr')}
        >
          {t('language.switch')}
        </button>
      </header>
      {content}
    </>
  );
}

function SignedIn({ user, account, onRetry }: { user: User; account: Account; onRetry: () => void }) {
  const { t } = useI18n();
  const confirmation = useOpenConfirmation();
  const accountLabel = user.email ?? user.phoneNumber ?? '';

  const actions = (
    <div className="actions">
      <button type="button" className="secondary" onClick={() => void signOut(auth)}>{t('home.signOut')}</button>
    </div>
  );

  if (account.state === 'loading') return <p className="card muted" role="status">{t('loading')}</p>;

  if (account.state === 'error') {
    return (
      <main className="card">
        <p className="alert" role="alert">{t('errors.network')}</p>
        <button type="button" className="primary" onClick={onRetry}>{t('errors.retry')}</button>
      </main>
    );
  }

  if (account.state === 'blocked') {
    return (
      <main className="card">
        <p>{t(account.reason)}</p>
        {accountLabel && <p className="muted">{t('home.signedInAs', { account: accountLabel })}</p>}
        {actions}
      </main>
    );
  }

  return (
    <>
    {confirmation.reference && (
      <PaymentConfirmation uid={user.uid} reference={confirmation.reference} onClose={() => confirmation.open(null)} />
    )}
    {/* Hidden, not removed, so a form being filled in keeps its state. */}
    <main className="card wide" hidden={confirmation.reference !== null}>
      <h1>{t('home.greeting', { name: account.profile.firstName ?? '' }).trim()}</h1>
      {accountLabel && <p className="muted">{t('home.signedInAs', { account: accountLabel })}</p>}
      <Verification uid={user.uid} feeStep={application => (
        <PaymentStep uid={user.uid} purpose={{ type: 'verification', id: application.id }}
          amountXof={application.feeDueXof} defaultPhone={user.phoneNumber} />
      )} />
      <PaymentHistory uid={user.uid} onOpen={confirmation.open} />
      {actions}
    </main>
    </>
  );
}
