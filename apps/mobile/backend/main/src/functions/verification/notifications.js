// Push notifications for verification, best effort: a failure is logged and
// never undoes the change it announces. The web page shows the same state.
// Push only: providers need the app (docs/provider-verification.md).
const logger = require('firebase-functions/logger');
const { VERIFICATION_REVIEWERS } = require('./collections');

const PROVIDER_MESSAGES = {
  changes_requested: {
    fr: ['Vérification : complément demandé', 'Le vérificateur a besoin d\'un complément. Répondez sous 14 jours.'],
    en: ['Verification: something is needed', 'The reviewer needs something from you. Reply within 14 days.'],
  },
  approved: {
    fr: ['Vous êtes vérifié par LaZone', 'Votre demande de vérification est acceptée.'],
    en: ['You\'re verified by LaZone', 'Your verification application is approved.'],
  },
  rejected: {
    fr: ['Vérification : décision rendue', 'Votre demande n\'a pas été acceptée. Consultez le motif.'],
    en: ['Verification: decision made', 'Your application wasn\'t approved. See the reason.'],
  },
  revoked: {
    fr: ['Votre vérification a été retirée', 'Votre profil n\'affiche plus le badge. Consultez le motif.'],
    en: ['Your verification was withdrawn', 'Your profile no longer shows the badge. See the reason.'],
  },
  closed: {
    fr: ['Demande de vérification clôturée', 'Votre demande a été clôturée et ses documents supprimés.'],
    en: ['Verification application closed', 'Your application was closed and its documents deleted.'],
  },
  expiry_warning: {
    fr: ['Votre demande de vérification expire bientôt', 'Ouvrez-la pour voir ce qu\'il reste à faire.'],
    en: ['Your verification application expires soon', 'Open it to see what\'s left to do.'],
  },
};
const REVIEWER_MESSAGES = {
  review_due_soon: 'bientôt à échéance',
  review_late: 'en retard',
};

async function push(db, messaging, uid, { title, body, data }) {
  try {
    const user = await db.doc(`users/${uid}`).get();
    const stored = user.exists ? user.data().notificationTokens : null;
    const tokens = [...new Set((Array.isArray(stored) ? stored : []).filter(token => typeof token === 'string' && token))];
    if (!tokens.length) return;
    const response = await messaging.sendEachForMulticast({
      tokens, notification: { title, body }, data,
      android: { priority: 'high' },
      apns: { payload: { aps: { sound: 'default' } }, headers: { 'apns-push-type': 'alert', 'apns-priority': '10' } },
    });
    if (response.failureCount) logger.warn('Some verification notifications failed.', { uid, failures: response.failureCount });
  } catch (error) {
    logger.error(`Verification notification failed: ${error && error.message}`, { uid });
  }
}

async function notifyProvider(db, messaging, { uid, kind, language }) {
  const [title, body] = PROVIDER_MESSAGES[kind][language === 'en' ? 'en' : 'fr'];
  await push(db, messaging, uid, { title, body, data: { type: 'verification_status', status: kind } });
}

// Alerts the reviewer who holds each application, or every known reviewer when
// nobody does. Reviewers are known once they've opened the queue; the claim is
// checked again here, since it may have been removed.
async function alertReviewers(db, auth, messaging, alerts) {
  const known = (await db.collection(VERIFICATION_REVIEWERS).get()).docs.map(item => item.id);
  const current = [];
  for (const uid of known) {
    const user = await auth.getUser(uid).catch(() => null);
    if (user && !user.disabled && user.customClaims && user.customClaims.reviewer === true) current.push(uid);
  }
  for (const uid of current) {
    const mine = alerts.filter(alert => alert.reviewerUid === uid || !current.includes(alert.reviewerUid));
    for (const kind of Object.keys(REVIEWER_MESSAGES)) {
      const count = mine.filter(alert => alert.kind === kind).length;
      if (count) {
        await push(db, messaging, uid, {
          title: 'Vérifications LaZone', body: `${count} demande(s) ${REVIEWER_MESSAGES[kind]}.`, data: { type: 'verification_review' },
        });
      }
    }
  }
}

module.exports = { alertReviewers, notifyProvider };
