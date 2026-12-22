# Provider verification — step 3: applications

Branch: `feature/verification-and-payment`. Design: [Provider verification](provider-verification.md).

Step 3 lets a provider build, save, resume and submit a verification application on the
web page, with no payment code. When a fee is configured, a submitted application waits
in `awaiting_fee` until something settles it; in step 3 that's a staff waiver.

**Done when:** a provider can save, leave and resume a complete application, and submit
it. A waiver or a zero fee moves it to review.

## Decisions taken for this step (2026-12-20)

- **Required:** an ID card (front and back) or a passport, a photo of the provider
  holding it, two or three call times, and consent.
- **Optional:** business registration (IFU, RCCM) and qualification documents. Informal
  providers can be verified; the badge lists only the checks that were done.
- **Untouched drafts** are deleted with their documents after 30 days, with a warning at
  25 days. A draft holding a settled fee is never deleted automatically.
- **Unpaid submissions** close after 7 business days (Monday to Friday, Benin time),
  with a warning after 5. Public holidays still count as business days; that's an open
  question.
- **A fee settled on a draft** (a payment arriving after an edit) is kept, and the next
  submission skips the fee.
- **Expiry of IDs and licences** isn't tracked.

## What changed

| Area | Change |
| --- | --- |
| Functions (`verification/`) | `saveVerificationDraft`, `submitVerificationApplication`, `reviewerAction` (only `waive_fee` for now; reviewers need the `reviewer` custom claim), `runVerificationSchedule` (hourly). Logic in `applications.js`, `fees.js` (`feeDue`, `settleFee`), `schedule.js`, `requirements.js` and `businessDays.js`; `functions.js` only wraps it. |
| Fee setting | `VERIFICATION_FEE_XOF`, a Functions parameter. `functions/.env` sets `0` (no fee). Set a project's fee in `functions/.env.<projectId>`. |
| Web | The signed-in page now shows the application: start, upload with progress, retry and cancel, replace and remove, call times (in Benin time, whatever the device's zone), consent, submit, with one save status for the whole draft (saving, saved at a time or on a date, or not saved with a retry) and call times saved automatically; then the fee-due, in-review and closed states. French and English. |
| Web config | `storageBucket` is `lazonev1-5da5a.firebasestorage.app`, the project's only bucket. The previous `lazonev1-5da5a.appspot.com` doesn't exist. |
| Rules | Unchanged. Storage already limits uploads to the owner's folder while the application is `draft` or `changes_requested`. |

The Functions callables set `invoker: 'public'` explicitly, so every deployment, not
only the first, makes them callable from the page.

Housekeeping queries use only `warnAt` and `expiresAt`, each with a single-field range,
so no composite index is needed. The schedule records a warning on the application
(`warnedAt`) and in the audit log, and the page shows it; push, SMS and email delivery
come with notifications (step 5).

## Deployment on `lazonev1-5da5a`

Deployed 2026-12-20, checked 2026-12-21:

- **Functions:** `saveVerificationDraft`, `submitVerificationApplication`,
  `reviewerAction` and `runVerificationSchedule` were deployed at 07:16 UTC, after the
  last backend change (`155aa14`). Cloud Scheduler runs `runVerificationSchedule` every
  60 minutes.
- **Fee:** `VERIFICATION_FEE_XOF=0` (no fee). Leave it at `0` until payments (step 4)
  ship. With a fee and no payments, only a waiver can move an application to review.
- **Hosting:** redeployed 2026-12-22 from `8e1c1c0` (the save status, automatic
  call-time saving, and call times in Benin time); the live JS and CSS asset hashes
  match that build.

To redeploy, from `apps/mobile`:
`pnpm dlx firebase-tools@15.5.1 deploy --project lazonev1-5da5a --only functions:saveVerificationDraft,functions:submitVerificationApplication,functions:reviewerAction,functions:runVerificationSchedule`.
For hosting, from `apps/web`: `pnpm build`, then `--only hosting`.

**Still to do:** give staff the `reviewer` custom claim (Admin SDK
`setCustomUserClaims(uid, { reviewer: true })`). Until the reviewer pages (step 5), a
waiver is a `reviewerAction` call with `{ action: 'waive_fee', applicationId }`.

## Tests

```sh
pnpm --filter ./apps/mobile test:verification            # no emulator
pnpm --filter ./apps/mobile test:verification:emulator   # Auth, Firestore, Functions, Storage
pnpm --filter ./apps/mobile test:boundaries
```

`test:verification:emulator` runs the end-to-end flow twice: on `demo-verification`
with no fee, and on `demo-verification-fee` with 5,000 FCFA (from
`functions/.env.demo-verification-fee`), which also covers reopening and the
reviewer-only waiver. Between them, `test-verification-schedule.js` drives `settleFee`
and the hourly schedule with chosen clock times.

The page itself was also exercised in headless Chrome against the emulators: sign-in,
start, a refused file type, uploads (photo and PDF), an optional document, call times,
consent, reload and resume, removal, submission, and French. That script isn't in the
repo.
