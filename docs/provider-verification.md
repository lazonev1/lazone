# Provider verification

**Status:** Draft for review, 2026-11-28. Processor: FedaPay. Market: Benin, XOF. Readiness items: C01, C03, C04.

Providers can choose to pay a one-time fee for LaZone to check their identity, business registration and qualifications, including a phone call. Providers who pass get a verified badge. They apply and pay with Mobile Money on a LaZone web page, through FedaPay. Every app feature stays free.

**Replaces** the monthly LaZone Premium subscription plan. This design sold app features behind a paywall. It was dropped because Apple and Google require their own billing for app features, and neither supports Mobile Money. Nothing from it is planned: no subscriptions, plans or Premium entitlements.

## Decisions

| Topic | Decision |
| --- | --- |
| What is sold | A verification service performed by LaZone staff. The badge shows the result; paying alone doesn't earn it. |
| Fee | One-time, no refund. The fee pays for the review whatever the outcome, and this is stated before payment. |
| Where people pay | LaZone web page, through FedaPay. Mobile Money with MTN (`mtn_open`), Moov (`moov`) and Celtiis (`sbin`). No in-app purchase. |
| Who reviews | LaZone staff, at the latest 2 weeks (336 hours) after the application enters review (decided 2026-12-25). The window is one setting, `VERIFICATION_REVIEW_HOURS`. The clock pauses while we wait on the provider. |
| Providers without the app | Not supported: the app is required, so there's no SMS or email (decided 2026-12-26). |
| Regulated categories | None are supported on LaZone, so no licence is required (decided 2026-12-25). |
| Paywall | None. Nothing in the app is locked, and verification is optional. |
| Requester-to-provider payments | Out of scope. LaZone doesn't handle them as that'd cause a some legal headaches, which settles part of C01. |
| Verification and payments | Independent features. Verification works with payments removed; see the next section. |

## Verification and payments are independent

Verification is the service; payments is how its fee gets paid. They're separate features with separate code, collections, rules, tests and web pages, built on one branch only for convenience. Removing payments must leave verification working as usual.

- **Verification owns the fee.** It decides whether a fee applies (`VERIFICATION_FEE_XOF`, a Functions parameter; `0` means no fee) and when it's settled. An application waits in `awaiting_fee` until its fee is settled, or skips that state when no fee applies.
- **One entry point.** `verification/fees.js` exposes `feeDue(applicationId)` and `settleFee(applicationId, { source, reference, amountXof })`. `source` is `payment` or `waiver`; `reference` is opaque to verification. `settleFee` is idempotent and returns whether it applied. On an `awaiting_fee` application it records the fee and moves it to review. On a `draft` (the provider edited while a Mobile Money request was pending) it records the fee and leaves the draft as it is, so the next submission goes straight to review without asking for payment again. It refuses a fee already settled, and a closed, rejected or approved application.
- **Payments knows only a purpose.** A ledger entry records what it pays for as `purpose: { type: "verification", id }`. A small adapter in `payments/` maps that purpose to `verification/fees.js`. It's the only place payments imports verification, and verification never imports payments.
- **No shared collections.** Verification never reads or writes `payments` or `fedapayEvents`. Payments never reads or writes `verificationApplications` or `verificationEvents`. `pnpm test:boundaries` fails the build if either does.
- **In the provider's flow**, payment is part of submitting: when a fee is configured, submitting prompts the provider to pay right away, and the payment step appears inside the verification flow. Payments owns that step and all its errors; verification only waits for `settleFee`.
- **Without payments**, staff settle fees with a waiver from the reviewer tools, or the fee is set to `0`. Everything else (drafts, uploads, review, badge) is unchanged.
- **Shared by both:** the web app (`apps/web`) and the web sign-in handoff (`webSignIn/`), which opens any LaZone page signed in from the app.

## App store position

This design relies on the real-world service exception. Apple guideline 3.1.3(e) and Google Play's Payments policy require services performed outside the app to be paid for outside store billing, and allow linking to that payment. Verification is a document check and a phone call done by LaZone staff, so it qualifies. Paid badges sold as a digital perk, such as Meta Verified or X, use in-app purchase, so the design must not look like that.

The subscription design kept every price, button and link to payment out of the app. That rule applied because Premium unlocked app features, which must be sold through Apple's and Google's billing. Verification is a service done outside the app, so the app may show a **Get verified** button, say it's paid, and open the payment page.

- **Sell the check.** The price page and app copy describe the review (documents, call, review time). Getting the badge depends on passing.
- **Don't sell visibility.** The badge doesn't change search ranking (decided 2026-12-26), so paying for a check never buys visibility, and no copy suggests it does.
- **Explain it to reviewers.** The App Store and Play review notes describe the service, the human review and its time limit and the outcome rules, and include a test account.
- **Hide nothing.** Store reviewers see the same button and pages as providers. If a store rejects it, we change the copy or the flow and resubmit.
- **Accept the risk.** iOS rejection is still possible. Android is likely easier.

## What we check

| Check | Provider sends | Reviewer confirms |
| --- | --- | --- |
| Identity | Benin national ID or CIP (front and back), or passport, plus a selfie holding the document. | The document is readable and not expired. Name and photo match the selfie and the LaZone profile name. |
| Business registration (optional) | IFU certificate and/or RCCM extract, if the business is registered. Informal providers can be verified without. | The document is readable, the holder matches the provider or a business they represent, and the number has the expected format. It is checked where a public lookup exists. |
| Qualifications (optional) | For the provider's service category: diplomas, trade certificates (such as a CAP), professional licences or proof of experience. | The documents match the categories the provider offers. |
| Phone call | Picks up at the profile's phone number at a time they chose. | The person answers questions about their identity and work. The reviewer writes notes; the call isn't recorded. |

Identity and the phone call are always checked. Business registration and qualifications are checked only when the provider sends them (decided 2026-12-20). Every check that applies must pass for approval. A check that is only incomplete (blurry photo, missing page) leads to a request for changes, not a rejection.

## Provider journey

1. **In the app**, a provider taps **Get verified** on their profile or business tab. A screen explains the checks, the review and that it's a paid service, then opens the LaZone web page.
2. **Sign in.** Opened from the app, the web page signs the provider in automatically with the same LaZone account. Opened any other way, they sign in by email or phone (A04).
3. **Check eligibility.** Before taking any money, the page lists the documents needed for the provider's categories, and the provider confirms they have them.
4. **Upload** documents and pick two or three call times within the review window. The application is saved as a draft, and they can come back later. A draft untouched for 30 days is deleted with its documents, after a warning 5 days before.
5. **Submit.** The provider submits the application. If a fee applies, submitting is also the prompt to pay: a summary shows the fee in FCFA with the no-refund rule, which the provider accepts with a checkbox, and the page goes straight into payment. The application waits in `awaiting_fee` meanwhile.
6. **Pay** (payments). Payments runs the whole payment step inside the submission: carrier and number, the Mobile Money request to the provider's phone, the waiting screen, and every processing error (declined, expired, network, a wrong number) with its retry. When FedaPay confirms, payments settles the fee through verification's entry point. Staff can also waive it.
7. **Review.** Once the fee is settled, or right away when no fee applies, the application joins the queue and the review clock starts. The provider sees the status on the web page and in the app.
8. **Outcome.** The provider is approved (the badge appears), asked for changes, or rejected with a reason. They're notified by push, so they need the app installed.

```mermaid
sequenceDiagram
  autonumber
  participant P as Provider (web page)
  participant V as Verification functions
  participant Pay as Payment functions
  participant DB as Firestore + Storage
  participant FP as FedaPay
  participant R as LaZone reviewer
  P->>DB: upload documents (private, own folder)
  P->>V: submitVerificationApplication()
  V->>DB: application: awaiting_fee (in_review if no fee)
  P->>Pay: startPayment(purpose: verification/id, carrier, number)
  Pay->>V: feeDue(id)
  Pay->>FP: POST /transactions (merchant_reference = ledger ID)
  Pay->>FP: Mobile Money request to phone
  FP->>Pay: webhook transaction.approved (signed)
  Pay->>FP: GET /transactions/{id} (verify)
  Pay->>DB: ledger approved
  Pay->>V: settleFee(id, source: payment, reference)
  V->>DB: application in_review, reviewDueAt = now + review window
  R->>V: claim, check documents, call provider
  R->>V: approve
  V->>DB: application approved, badge on public profile
  DB-->>P: Verified
```

## Application lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> awaiting_fee: provider submits, fee applies
  draft --> in_review: provider submits, no fee
  awaiting_fee --> draft: provider edits
  awaiting_fee --> in_review: fee settled (payment or waiver)
  awaiting_fee --> closed: unpaid after 7 business days
  in_review --> changes_requested: something missing or unreadable
  changes_requested --> in_review: provider resubmits
  changes_requested --> closed: no reply in 14 days
  in_review --> approved: all checks pass
  in_review --> rejected: a check fails
  approved --> revoked: fraud or complaint
```

| Status | Badge | Meaning |
| --- | --- | --- |
| `draft` | No | Documents being added. Usually no fee settled; if a payment arrived after an edit, the fee is recorded and the next submission skips `awaiting_fee`. |
| `awaiting_fee` | No | Submitted, waiting for the fee to be settled. Skipped when no fee applies or the fee is already settled. Verification doesn't know or care how the fee gets paid. Closes after 7 business days unpaid. |
| `in_review` | No | Fee settled, or none applies. A reviewer has the review window, 2 weeks at the latest. |
| `changes_requested` | No | The reviewer needs a new document or a call. The clock is paused. |
| `approved` | Yes | All checks passed. |
| `rejected` | No | A check failed. The reason is shown. Reapplying needs a new fee. |
| `closed` | No | The requested changes never arrived (no refund), or the fee wasn't settled within 7 business days. Its documents are deleted. |
| `revoked` | Removed | Verification withdrawn later, with a reason. |

- One open application per provider at a time.
- **Untouched drafts** are deleted with their documents after 30 days, with a warning after 25. A draft with a settled fee is never deleted automatically.
- **Unpaid submissions** close after 7 business days in `awaiting_fee` (Monday to Friday). The provider is warned 2 business days before, and the application's documents are deleted when it closes. They can start a new application at once.
- Up to two change requests per application. A third problem is a rejection.
- After a rejection, a provider can reapply after 30 days, with a new fee.
- Fraud (forged documents, someone else's ID) is rejected, may lead to account suspension, and blocks reapplying.

## Payment

Payments is its own feature (`payments/`). It charges for a purpose and tells that purpose's owner when the money arrived. Today the only purpose is a verification fee. The rules below are about payments; verification sees only `feeDue` and `settleFee`.

FedaPay has no saved payment methods or idempotency keys, and its webhooks can repeat. Since there is also no refund API, preventing a double charge matters more than anything else in this flow.

- **Amount from the purpose.** `startPayment` asks the purpose's adapter what's due (`feeDue`). It refuses to charge if nothing is due, for example when the fee was waived or the application is no longer waiting for it.
- **Carrier and number.** The provider picks their carrier (MTN, Moov or Celtiis) and enters their Mobile Money number. We don't guess the carrier from the number, because Benin numbers are 10 digits and people can keep their number when they change carrier. The server checks the number format for Benin (`+229`, 10 digits).
- **One transaction per purpose.** The ledger document ID is the FedaPay `merchant_reference`: `ver_{applicationId}_{attempt}` for a verification fee. FedaPay refuses a duplicate reference.
- **Same transaction for every retry.** A declined or canceled transaction is paid again. A new attempt is created only after the previous one expired (24 hours).
- **Approve, then fulfil.** Approval and fulfilment are two steps, because payments can't write verification data. First the ledger entry becomes `approved`, once, in a Firestore transaction. Then payments calls `settleFee` and records the result on the entry (`fulfilment: applied | refused`). An approved entry with no fulfilment is retried by the hourly reconciliation, and `settleFee` is idempotent, so a crash between the two steps costs only a delay.
- **Never trust the incoming status.** The webhook checks the signature, then fetches the transaction from FedaPay. An hourly job asks FedaPay about anything still pending, because expired payments send no webhook.
- **If `settleFee` refuses** (the fee was already settled or waived, or the application was closed, rejected or approved), the money was still taken. The entry is flagged for staff to handle manually. FedaPay refunds can only be done by hand, for MTN only.
- **The amount is copied into the ledger entry** when it is created, so a later price change doesn't affect a payment in progress.

## Review operations

- **Queue:** applications in review, sorted by `reviewDueAt`. A reviewer claims one, so two people don't work on the same application.
- **Checklist:** one result per check (pass, fail, needs changes), saved as it's chosen, with an optional note. The identity document and the photo holding it are separate checks. A change request asks for exactly what is marked as needing changes. Approval requires a pass on every check that applies.
- **Call:** the reviewer calls at one of the chosen times. After two unanswered tries, they request a new time (changes requested).
- **Deadline:** `VERIFICATION_REVIEW_HOURS` (336, calendar time) from entering review, paused while changes are requested, resumed from where it stopped when the provider resubmits.
- **Alerts:** reviewers are warned when a quarter of the window is left. Missed deadlines are counted and shown to the team.
- **Audit:** every action is recorded with who did it and when, and the record can't be edited.
- **Reviewers:** LaZone staff with a `reviewer` custom claim. Only Cloud Functions can change a verification outcome.

## The badge

- **Name:** "Verified by LaZone" (« Vérifié par LaZone »). It describes the checks without promising quality of work, which the checks can't prove (C04).
- **Where it shows:** wherever the person's profile appears (decided 2026-12-27): profile, search results, saved providers, booking screens, the Business tab, reviews, the conversation list, chat headers and their own account tab.
- **Tapping it** shows "Verified by LaZone on" and the approval date, not what was checked (decided 2026-12-27).
- **Search:** the badge shows in results but doesn't change their order (decided 2026-12-26).
- **Category changes:** a badge stays when the provider changes category, and doesn't say which one was checked. The record keeps it.
- **Revocation:** the badge is removed for fraud or serious complaints. The provider is told why and can contact support. They can apply again after 30 days, with a new fee (decided 2026-12-27).
- **Expiry:** licence and ID expiry aren't tracked for now (decided 2026-12-20). A document must be valid when reviewed; a badge doesn't lapse when a document later expires.

## Data model

Clients can't write any of these collections. The only client writes are their own draft documents in Storage. The existing `verified` field on users is already protected from self-assignment by Firestore rules (S02) and becomes the server-written result.

```text
verificationApplications/{applicationId}
  uid, status, category                   // the provider's categoryName when created
  documents: [{ id, kind: "id_front" | "id_back" | "passport" | "selfie"
                       | "ifu" | "rccm" | "qualification" | "other",
                contentType, size, uploadedAt }]  // file: verification/{uid}/{id}/{documentId}
  callSlots: Timestamp[], callWindowHours, consentAt, language?
  missing: ("identity" | "selfie" | "call_slots" | "consent")[]  // server-computed
  feeDueXof?, reviewHours?                // while awaiting_fee
  warnAt?, warnedAt?, expiresAt?          // housekeeping: draft deletion, unpaid closure
  closedReason?, closedAt?
  fee?: { amountXof, settledAt,           // absent when no fee applied
          source: "payment" | "waiver",
          reference }                     // opaque: ledger ID or waiver note
  submittedAt?
  reviewDueAt?                            // only while in review
  reviewRemainingMs?, callTimesNeeded?    // only while changes are requested
  changeRequests: [{ at, items[], message, documentIds }]
  decision?: { result, message?, checks?, at }
  reapplyAt?                              // rejected; null blocks reapplying
  documentsDeleteAt?                      // 90 days after a decision
  createdAt, updatedAt

verificationReviews/{applicationId}       // server-only: never shown to the provider
  reviewerUid, claimedAt, unansweredCalls, documents?
  checks: { identity, selfie, business, qualifications, call:
            { result: "pass" | "fail" | "changes", note, at, by } }
  alertedAt?, deadlineMissedAt?, decidedBy?, decidedAt?, fraud?

verificationReviewers/{uid}               // server-only: whom to alert
  lastSeenAt

verifiedProviders/{uid}                   // the badge, written on approval
  applicationId, checks[], categories[], verifiedAt

verificationEvents/{eventId}              // append-only audit log
  applicationId, actorUid, action, details, at

users/{uid}            verified: boolean, verifiedAt?, verifiedCategories?
```

Payments has its own collections, which verification never reads:

```text
payments/{merchantReference}              // "ver_{applicationId}_{attempt}"
  uid, purpose: { type: "verification", id }
  attempt, amountXof
  carrier?: "mtn" | "moov" | "celtiis"   // payment requests only
  fedapayMode?: "mtn_open" | "moov" | "sbin"
  phone?: "+229…"                        // readable by the owner only
  status: "pending" | "approved" | "declined" | "canceled" | "expired"
  fedapayTransactionId, fedapayStatus, fees?, receiptUrl?, lastErrorCode?
  noRefundAcceptedAt                     // the payer ticked the no-refund rule
  lastRequestAt?, requestWindowStart?, requestCount?  // Mobile Money request limits
  fulfilment?: "applied" | "refused", fulfilmentReason?, fulfilledAt?
  needsAttention?                        // money taken but not applied: staff decide
  createdAt, updatedAt, approvedAt?

fedapayEvents/{sha256 of the raw body}   // webhook deliveries already handled
  name, transactionId, reference, result, receivedAt, expireAt  // TTL: 30 days
```

The web sign-in handoff keeps `webSignInCodes` and `webSignInLimits`, both server-only.

Storage path: `verification/{uid}/{applicationId}/{documentId}`. Providers can create files there only while their application is a draft or has changes requested. Only images and PDFs up to 10 MB are allowed. Reviewers view files through short-lived signed URLs created by a function.

## Backend

Functions live in `apps/mobile/backend/main/src/functions`, next to the existing notification triggers, using `firebase-functions` v2. Each feature has its own folder: `verification/`, `payments/` and the shared `webSignIn/`.

**Verification** (`verification/`):

| Function | Type | Does |
| --- | --- | --- |
| `saveVerificationDraft` | Callable | Creates or updates the provider's draft: categories, document list, call times. |
| `submitVerificationApplication` | Callable | Checks that all required documents exist in Storage, then moves the draft to `awaiting_fee`, or straight to `in_review` when no fee applies or after a change request. |
| `reviewerAction` | Callable, reviewers only | Claim, record a check, waive the fee, request changes, approve, reject, revoke. Writes the audit log; approval also updates `users.verified` and `verifiedProviders`. Revoking deletes `verifiedProviders`. |
| `getVerificationQueue`, `getVerificationReview` | Callable, reviewers only | The queue, and one application with its checklist and history. |
| `getVerificationDocumentUrl` | Callable, reviewers only | Returns a 5-minute signed URL for one document and logs the access. |
| `runVerificationSchedule` | Scheduled, hourly | Deadline alerts, warning and then closing unpaid submissions (7 business days in `awaiting_fee`), closing applications after 14 days without changes, deleting documents past retention. |

`verification/fees.js` isn't a deployed function. It's the entry point payments calls: `feeDue` and `settleFee`, described above. Parameter: `VERIFICATION_FEE_XOF`.

**Payments** (`payments/`). They call the FedaPay REST API with Node's built-in `fetch` and check webhook signatures themselves (`t=<unix>,s=<HMAC-SHA256 of "t.rawBody">`, 5-minute window). The `fedapay` Node SDK isn't used: its latest release pins axios 0.28, which has unpatched high advisories and fails the production audit.

| Function | Type | Does |
| --- | --- | --- |
| `startPayment` | Callable | Takes a purpose, asks its adapter what's due, checks the carrier and the Benin number format, reuses or creates the FedaPay transaction, then sends the Mobile Money request. Rate-limited per user. |
| `fedapayWebhook` | HTTPS | Checks the signature on the raw body, skips repeats, fetches the transaction, approves the ledger entry, then fulfils it through the purpose's adapter. |
| `reconcilePendingPayments` | Scheduled, hourly | Asks FedaPay about entries pending for more than 15 minutes, and retries approved entries not yet fulfilled. Uses the same apply step as the webhook. |

Secrets: `FEDAPAY_SECRET_KEY` and `FEDAPAY_WEBHOOK_SECRET` through `defineSecret`, separate for sandbox and live.

**Web sign-in** (`webSignIn/`, shared):

| Function | Type | Does |
| --- | --- | --- |
| `createWebSignInCode` | Callable, signed-in users | Stores a random single-use code for the caller, valid 60 seconds, and returns it. Rate-limited per user. |
| `redeemWebSignInCode` | Callable, no sign-in | Deletes the code in a Firestore transaction and returns a custom token for its uid. Fails for used, expired or unknown codes. |

The Firebase Blaze plan is required.

## Web page and app

**Web (`apps/web`, Firebase Hosting)**

- **Verification pages:** sign-in, eligibility, upload with progress and retry, call times, submission, and the application's status.
- **Payment pages** (payments): carrier and number, a live waiting screen, a link to the terms (`/terms`), and payment history with a printable confirmation. Verification links to them only while an application is `awaiting_fee`; without payments, that link is simply absent.
- **Reviewer pages:** queue with time left, document viewer, checklist, call notes, decision buttons, audit history. Reviewers only.
- French first, English second.

**Mobile app**

- **Get verified:** an entry on the provider's profile and business tab, with an explanation screen that opens the web page.
- **Status:** the application's progress (under review, changes needed, verified, rejected), with a link to continue on the web.
- **Badge:** shown wherever a provider appears, with the approval date on tap.
- **Remove:** the mock wallet, its Payment Methods menu entries, security popup, Payment Confirmations setting, `PaymentCard`, the `PaymentMethod` type and the unused `Booking.paymentId`. Remove subscription and premium surfaces too (C03).
- Rename the business dashboard's "Earnings" to a label that doesn't imply payment.

**How the app opens the web page**

The app opens the web page in an in-app browser tab with `expo-web-browser`: Chrome Custom Tabs on Android, `SFSafariViewController` on iOS. The page runs in the system browser engine over the app, and the provider is back in the app when they close it.

| Option | Decision | Why |
| --- | --- | --- |
| In-app browser tab | Chosen | Google sign-in works, uploads use the native camera and file picker, the real address and padlock show, and the provider returns to the app. |
| Embedded WebView | Rejected | Google blocks its sign-in in embedded WebViews. Camera and file uploads are unreliable on Android, and a page with no address bar asks providers to trust a payment page they can't check. |
| Separate browser app | Fallback only | Works, but providers must find their way back to the app. Used only if the device has no browser that supports in-app tabs. |

- **Sign-in:** the tab doesn't share the app's session, so the app hands it over with a one-time code:
  1. The app calls `createWebSignInCode`. The function stores a random single-use code for the caller's uid that expires after 60 seconds.
  2. The app opens the page with the code in the URL fragment (`#code=…`), which browsers don't send to servers or put in referrers.
  3. The page calls `redeemWebSignInCode`, which deletes the code and returns a Firebase custom token for that uid. The page signs in with it and removes the fragment from the address.
  4. A used, expired or unknown code fails. The page then shows the normal sign-in.

  The custom token never appears in a URL. The code alone is worth one sign-in within 60 seconds. The session lasts as long as the tab, survives reloads, and stays out of the browser's shared storage.
- **Return to the app:** the provider closes the tab. The page has no link back while it has nothing to report to the app. The tab opens with `openAuthSessionAsync` and the app's `lazone://verification` scheme, which step 2 adds, so a later step can send the provider back after an action such as payment.
- **Store rules:** Apple and Google treat an in-app browser tab like the browser. Opening the payment page this way is allowed for a real-world service (Apple 3.1.3(e)).

## Privacy and security

- **Legal check:** ID documents and selfies are sensitive personal data. Before launch, check obligations under Benin's Code du numérique and with the APDP (the data protection authority), including whether this processing must be declared.
- **Consent:** the provider agrees to the checks, the call and the retention period before uploading.
- **Access:** providers can upload but can't list other folders. Reviewers see documents only through logged, short-lived URLs. Nothing sensitive is in Firestore documents that clients can read.
- **Retention:** documents are deleted 90 days after the decision (proposed). The checklist, decision and audit log are kept while the badge is active.
- **Account deletion** deletes the documents and the badge.
- **Sign-in handoff:** codes are random (at least 128 bits), single-use, valid 60 seconds and readable only by Cloud Functions. Creating custom tokens needs the Token Creator role on the functions' service account.
- **Payments:** the FedaPay secret key stays in Cloud Functions. Statuses from the browser, the callback URL or the webhook body are never trusted.
- **Mobile Money numbers** are personal data: readable only by their owner, and deleted with the account.
- **Logs:** phone numbers and document numbers are masked.

## Testing

- **Rules:** separate suites for verification, payments and web sign-in. No client writes to applications, payments, events or `verified`. Storage uploads are limited to the owner's draft folder, size and type.
- **Independence:** `pnpm test:boundaries` checks that neither feature imports the other or names its collections. Verification's emulator tests run end to end with no payment code: a waiver and a zero fee both reach review.
- **Emulator:** duplicate and out-of-order webhooks, a payment racing an expiry, two payment channels on one application, `settleFee` called twice, after a waiver, on a draft (the next submission skips the fee) and after the application closed, an unpaid submission closing after 7 business days across a weekend, a crash between approval and fulfilment, the deadline pausing and resuming, two reviewers claiming at once, approval writing the badge record.
- **Sandbox:** `momo_test` success and failure numbers.
- **Live, before launch:** one small real payment per carrier, and one full application from upload to approval with a staff test account.
- **App review dry run:** check the copy against Apple 3.1.3(e) and Google Play's Payments policy.

## Delivery plan

Steps 1 and 2 shipped on their own branches. Steps 3 to 7 are built on `feature/verification-and-payment`, which branches from `develop` after step 2 and carries their PRs, in this order.

| Step | Delivers | Done when | Status |
| --- | --- | --- | --- |
| 1 | Remove the mock wallet, premium and payment promises from the app. | No payment method, payment confirmation or subscription UI remains; "Earnings" renamed. | Merged (PR #123). |
| 2 | Foundation: Blaze plan, secrets, FedaPay client (`fetch`), collections, Firestore and Storage rules, `apps/web` with sign-in, the sign-in handoff from the app, the app's `lazone://` URL scheme. | Rules tests pass; providers can sign in on the web, and opening it from the app signs them in. | Merged (PR #124). Deployed on `lazonev1-5da5a`, handoff confirmed on a device, 2026-12-19. Left: Firestore TTL policies. |
| 3 | Verification: application drafts, document uploads, submission, and the fee seam (`awaiting_fee`, `verification/fees.js`, `VERIFICATION_FEE_XOF`, a staff waiver). No payment code. | A provider can save, leave and resume a complete application, and submit it. A waiver or a zero fee moves it to review. | Merged (PRs #125, #126); see [verification-applications.md](verification-applications.md). Deployed on `lazonev1-5da5a` (functions and hosting), 2026-12-20, with no fee. Left: the `reviewer` claim for staff. |
| 4 | Payments: the `payments` ledger keyed by purpose, the verification adapter, Mobile Money requests, webhook, reconciliation, payment pages. | A sandbox payment settles a verification fee exactly once. With payments removed, step 3's tests still pass. | Merged (PR #127). Tested on the emulators against a fake FedaPay; step 3's tests pass with payments removed. See [verification-payments.md](verification-payments.md). Deployed on `lazonev1-5da5a` with sandbox keys and a 5,000 FCFA fee; sandbox payments settled their fee exactly once, including one retried after a decline, 2026-12-23. |
| 5 | Reviewer pages, checklist, fee waiver, decisions, audit log, deadlines. | A staff member can approve, reject and request changes end to end. | Merged (PR #149). Deployed; notifications, review results and change requests confirmed on the deployed version, 2026-12-26. See [verification-reviews.md](verification-reviews.md), including the defaults taken for open questions. |
| 6 | Badge in the app with its approval date, revocation. No search boost. | Approval and revocation show up for another account in real time. | Merged (PR #150). Rules and functions deployed on `lazonev1-5da5a` and checked, 2026-12-28. See [verification-badge.md](verification-badge.md). |
| 7 | Close-out. Live carrier tests, the privacy check and store submission are no longer part of it (decided 2026-12-28). | Steps 1 to 6 are merged, deployed and checked. | Done, 2026-12-28. |

**Tracked separately, still needed before launch:** live payments, the privacy and legal work, and store submission. They are in [release-readiness.md](release-readiness.md#c05--provider-verification-and-its-fee).

Step 2's runbook, deployment status and traps are in [verification-foundation.md](verification-foundation.md).

## Open questions

| Question | Owner | Needed by |
| --- | --- | --- |
| Is the review window calendar time (as built) or working hours? Weekend coverage. Do Benin public holidays count as business days (also for closing unpaid submissions)? | Operations | Step 5 |
| Document retention after a decision (90 days proposed) and APDP obligations. Drafts: 30 days untouched (decided). | Product, legal | Step 5 |
| Web page address and domain. | Product | Step 2 |
| Terms of service for verification: no refund, reapply rules, revocation. The page exists (`/terms`) with placeholder text. | Product, legal | Before real payments |
| FedaPay: fees, limits, webhook IPs. Celtiis requests use mode `sbin` (payment-methods page); to confirm live. | Engineering, with FedaPay | As we go |
| The number format FedaPay expects for live Mobile Money requests: we send the 10-digit local number (`01…`) with country `BJ`. | Engineering, with FedaPay | Live payments |
| Free verification: the fee waiver records it (`fee.source: waiver`) with a reason. Who qualifies for one? | Product | Step 5 |
| Missed calls: two unanswered calls create a change request, and a third change request means rejection. Should rescheduling a call count toward that limit? | Operations | Step 5 |

## FedaPay facts this design depends on

Checked against docs.fedapay.com on 2026-11-28.

- Mobile Money has no saved methods, recurring billing or automatic debit. Every payment is a one-off transaction the payer approves.
- Two ways to collect: a hosted page (`POST /transactions/{id}/token`) and a direct request to the phone (`POST /transactions/{mode}`).
- `merchant_reference` must be unique, and transactions can be looked up by it (`GET /transactions/merchant/{reference}`).
- Statuses: `pending`, `approved`, `declined`, `canceled`, `refunded`, `transferred`, `expired`. Declined and canceled transactions can be paid again. A pending transaction expires after 24 hours.
- Webhooks are signed (`X-FEDAPAY-SIGNATURE`), retried up to 9 times and can repeat. There are no webhooks for expired or refunded transactions.
- The status sent to the callback URL must not be trusted; always fetch the transaction.
- There's no refund API. Refunds are done by hand in the dashboard, for MTN only.
- Sandbox has one fake Mobile Money mode, `momo_test`, where numbers `64000001` and `66000001` succeed.
- Live modes for Benin without redirection: MTN `mtn_open`, Moov `moov`, Celtiis `sbin` (checked 2026-12-21).
- A Mobile Money request is `POST /v1/{mode}` with `{ token, phone_number: { number, country } }`, the token coming from `POST /transactions/{id}/token`. Single resources come back wrapped by class, `{ "v1/transaction": { … } }`, and webhook bodies are `{ name, entity }`: both from FedaPay's own Node SDK and its tests, since the docs don't show raw responses. To confirm in the sandbox.
