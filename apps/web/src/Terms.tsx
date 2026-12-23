// Terms of the verification service: refunds, applying again, losing the badge.
// Placeholder: the texts (`terms` in the locale files) must be written and
// approved before real payments (docs/verification-payments.md).
import { useI18n } from './i18n';

export const TERMS_PATH = '/terms';

export function Terms() {
  const { t } = useI18n();
  return (
    <main className="card wide">
      <h1>{t('terms.title')}</h1>
      <p className="notice">{t('terms.draft')}</p>
      {(['refunds', 'reapplying', 'revocation'] as const).map(section => (
        <section key={section}>
          <h2>{t(`terms.${section}`)}</h2>
          <p className="muted">{t('terms.toFill')}</p>
        </section>
      ))}
    </main>
  );
}
