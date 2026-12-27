# Provider verification — step 5: reviews

Branch: `feature/verification-and-payment`. Design: [Provider verification](provider-verification.md#review-operations).

Step 5 gives LaZone staff the reviewer pages at `/review`: the queue, documents, checklist,
fee waiver, change requests, decisions and history.

**Done when:** a staff member can approve, reject and request changes end to end.

**Status:** deployed; notifications, review results and change requests confirmed, 2026-12-26.

## What changed

| Area | Change |
| --- | --- |
| Functions (`verification/`) | `reviewerAction` handles `waive_fee`, `claim`, `release`, `record_check`, `record_missed_call`, `request_changes`, `approve` and `reject`. New callables: `getVerificationQueue`, `getVerificationReview`, `getVerificationDocumentUrl`. Logic in `reviews.js`; push messages in `notifications.js`. |
| Provider's side | `saveVerificationDraft` and `submitVerificationApplication` accept an answer to a change request. The page shows only what was asked for, plus call times if the call hasn't passed. |
| Schedule | Alerts reviewers when a quarter of the window is left, records missed deadlines, closes change requests unanswered for 14 days (warning at 11), and deletes documents 90 days after a decision. |
| Web | `Review.tsx` and `review.ts`, loaded only at `/review`. The hosting CSP allows images from `storage.googleapis.com`, for signed document links. |
| App | Tapping a verification notification opens the verification screen. |
| Rules | Explicit denials for the three new server-only collections. |

## How it differs from the design's first version

- **Reviewer data is in `verificationReviews`**, not on the application, because providers
  can read their application. They see the status, change requests and the decision's
  message; never notes, check results or who reviewed.
- **The badge record is `verifiedProviders/{uid}`**, not a field on the public profile.
  Owners write `publicProfiles` and `providers`, and their rules reject unknown fields, so a
  badge field there would block every later profile edit. Step 6 opened it for reading ([verification-badge.md](verification-badge.md)).
- **`reviewDueAt` exists only while in review.** `reviewRemainingMs` holds the time left
  while the clock is stopped.

## Rules worth knowing

- Checks, calls, documents and decisions need the claim on the application. Another reviewer
  can take it over; the history shows it. Nobody handles their own application.
- A change request reopens the checks it concerns, and any check whose files changed or were
  overwritten meanwhile.
- A change request covers the checks marked "Needs changes"; the reviewer only adds a message.
- A rejection needs a check marked "Fail" and a message to the provider. Marking it as fraud blocks
  reapplying; the provider is told they can't reapply, not that it was marked as fraud.
- A waiver needs a reason, kept in the history.
- Alerts go to the reviewer holding the application, or else to every reviewer who has opened
  the queue. They need the app installed. They're also logged as warnings.

## Changing the review window

Set `VERIFICATION_REVIEW_HOURS` in `functions/.env` (336, 2 weeks at the latest; it has no default in the code), then redeploy the
functions listed below. The deadline, the reviewers' alert, the latest call time and the time stated on the web page
all follow. The app states no number, so it needs no new build. Reviews already started keep
their deadline. A project's own `.env.<project>` can override it, like the fee.

## Defaults taken where a question is still open

| Question | Built as |
| --- | --- |
| Review window | Calendar time, weekends and holidays included. |
| Retention | 90 days, as the consent text says. |
| Rescheduled calls | Count as a change request. |
| Free verification | Any reviewer, with a reason. |

**Call times** must fall within the review window, counted from when they're chosen. In answer
to a change request, the limit is the review time left, or 24 hours if less is left. Both are
checked again on submission. **To settle:** when the fee is paid days after submitting, the
chosen times may have passed, and the reviewer has to call at another time or spend a change
request.

## Owner actions

From `apps/mobile`, unless noted:

1. Deploy the rules: `--only firestore:rules`.
2. Deploy the functions:
   `pnpm dlx firebase-tools@15.5.1 deploy --project <project> --only functions:saveVerificationDraft,functions:submitVerificationApplication,functions:reviewerAction,functions:getVerificationQueue,functions:getVerificationReview,functions:getVerificationDocumentUrl,functions:runVerificationSchedule,functions:startPayment,functions:fedapayWebhook,functions:reconcilePendingPayments`.
   The payment functions are included because they load `verification/fees.js`.
3. Deploy hosting from `apps/web`, after `pnpm build`.
4. Sign scripts in once: `gcloud auth application-default login`, then
   `gcloud auth application-default set-quota-project <project>`. Then give staff the claim, from `backend/main/src/functions`:
   `node scripts/set-reviewer.js --project=<project> --uid=<uid>`, then again with `--apply`.
   `--remove` takes it away.
5. Open a photo and a PDF from `/review`. The emulator can't sign links, so signed URLs and
   the CSP are only tested once deployed.

## Tests

`test:verification` covers the rules without Firebase. `test:verification:emulator` runs the
whole flow with and without a fee, and `test-verification-reviews.js` checks the clock,
alerts, closures, reapplying and retention at chosen times.

The pages were also exercised in headless Chrome against the emulators: claim, open a photo,
request changes, answer as the provider, approve. That script isn't in the repo.
