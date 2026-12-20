// Collections owned by the web sign-in handoff, which opens any LaZone web page
// signed in from the app. Server-only: firestore.rules denies every client.
module.exports = {
  WEB_SIGN_IN_CODES: 'webSignInCodes',
  WEB_SIGN_IN_LIMITS: 'webSignInLimits',
};
