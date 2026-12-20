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
| Who reviews | LaZone staff, within 48 hours of payment. The clock pauses while we wait on the provider. |
| Paywall | None. Nothing in the app is locked, and verification is optional. |
| Requester-to-provider payments | Out of scope. LaZone doesn't handle them as that'd cause a some legal headaches, which settles part of C01. |

## App store position

This design relies on the real-world service exception. Apple guideline 3.1.3(e) and Google Play's Payments policy require services performed outside the app to be paid for outside store billing, and allow linking to that payment. Verification is a document check and a phone call done by LaZone staff, so it qualifies. Paid badges sold as a digital perk, such as Meta Verified or X, use in-app purchase, so the design must not look like that.

The subscription design kept every price, button and link to payment out of the app. That rule applied because Premium unlocked app features, which must be sold through Apple's and Google's billing. Verification is a service done outside the app, so the app may show a **Get verified** button, say it's paid, and open the payment page.

- **Sell the check.** The price page and app copy describe the review (documents, call, 48 hours). Getting the badge depends on passing.
- **Don't sell visibility.** Search ranks every verified provider higher as a trust signal, including any verified for free by an admin. No copy anywhere says "pay for visibility" or "boost".
- **Explain it to reviewers.** The App Store and Play review notes describe the service, the 48-hour human review and the outcome rules, and include a test account.
- **Hide nothing.** Store reviewers see the same button and pages as providers. If a store rejects it, we change the copy or the flow and resubmit.
- **Accept the risk.** iOS rejection is still possible. Android is likely easier.

## What we check

| Check | Provider sends | Reviewer confirms |
| --- | --- | --- |
| Identity | Benin national ID or CIP (front and back), or passport, plus a selfie holding the document. | The document is readable and not expired. Name and photo match the selfie and the LaZone profile name. |
| Business registration | IFU certificate and/or RCCM extract. | The document is readable, the holder matches the provider or a business they represent, and the number has the expected format. It is checked where a public lookup exists. |
| Qualifications | For each service category: diplomas, trade certificates (such as a CAP), professional licences or proof of experience. | The documents match the categories the provider offers. Regulated categories require the licence (C04). |
| Phone call | Picks up at the profile's phone number at a time they chose. | The person answers questions about their identity and work. The reviewer writes notes; the call isn't recorded. |

Every check must pass for approval. A check that is only incomplete (blurry photo, missing page) leads to a request for changes, not a rejection.

## Provider journey

1. **In the app**, a provider taps **Get verified** on their profile or business tab. A screen explains the checks, the 48-hour review and that it's a paid service, then opens the LaZone web page.
2. **Sign in.** Opened from the app, the web page signs the provider in automatically with the same LaZone account. Opened any other way, they sign in by email or phone (A04).
3. **Check eligibility.** Before taking any money, the page lists the documents needed for the provider's categories, and the provider confirms they have them.
4. **Upload** documents and pick two or three call times. The application is saved as a draft, and they can come back later.
5. **Pay.** A summary shows the fee in FCFA and the no-refund rule, which the provider accepts with a checkbox. They pay through a Mobile Money request to their phone, or through the FedaPay hosted page.
6. **Review.** Once FedaPay confirms the payment, the application joins the queue and the 48-hour clock starts. The provider sees the status on the web page and in the app.
7. **Outcome.** The provider is approved (the badge appears), asked for changes, or rejected with a reason. They're notified by push, SMS or email.

```mermaid
sequenceDiagram
  autonumber
  participant P as Provider (web page)
  participant F as Cloud Functions
  participant DB as Firestore + Storage
  participant FP as FedaPay
  participant R as LaZone reviewer
  P->>DB: upload documents (private, own folder)
  P->>F: submitApplication()
  F->>DB: application: awaiting_payment
  P->>F: startVerificationPayment(carrier, number)
  F->>FP: POST /transactions (merchant_reference = ledger ID)
  F->>FP: Mobile Money request to phone
  FP->>F: webhook transaction.approved (signed)
  F->>FP: GET /transactions/{id} (verify)
  F->>DB: ledger approved, application in_review, reviewDueAt = now + 48h
  R->>F: claim, check documents, call provider
  R->>F: approve
  F->>DB: application approved, badge on public profile
  DB-->>P: Verified
```

## Application lifecycle

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> awaiting_payment: provider submits
  awaiting_payment --> draft: provider edits
  awaiting_payment --> in_review: payment approved
  in_review --> changes_requested: something missing or unreadable
  changes_requested --> in_review: provider resubmits
  changes_requested --> closed: no reply in 14 days
  in_review --> approved: all checks pass
  in_review --> rejected: a check fails
  approved --> revoked: fraud, complaint or expired licence
```

| Status | Badge | Meaning |
| --- | --- | --- |
| `draft` | No | Documents being added. Nothing paid. |
| `awaiting_payment` | No | Submitted, waiting for the FedaPay payment. |
| `in_review` | No | Paid. A reviewer has 48 hours. |
| `changes_requested` | No | The reviewer needs a new document or a call. The clock is paused. |
| `approved` | Yes | All checks passed. |
| `rejected` | No | A check failed. The reason is shown. Reapplying needs a new fee. |
| `closed` | No | The requested changes never arrived. No refund. |
| `revoked` | Removed | Verification withdrawn later, with a reason. |

- One open application per provider at a time.
- Up to two change requests per application. A third problem is a rejection.
- After a rejection, a provider can reapply after 30 days, with a new fee.
- Fraud (forged documents, someone else's ID) is rejected, may lead to account suspension, and blocks reapplying.

## Payment

FedaPay has no saved payment methods or idempotency keys, and its webhooks can repeat. Since there is also no refund API, preventing a double charge matters more than anything else in this flow.

- **Carrier and number.** The provider picks their carrier (MTN, Moov or Celtiis) and enters their Mobile Money number. We don't guess the carrier from the number, because Benin numbers are 10 digits and people can keep their number when they change carrier. The server checks the number format for Benin (`+229`, 10 digits).
- **One transaction per application.** The ledger document ID is the FedaPay `merchant_reference`: `ver_{applicationId}_{attempt}`. FedaPay refuses a duplicate reference.
- **Same transaction for every retry.** A declined or canceled transaction is paid again. The hosted-page fallback generates a token for that same transaction. A new attempt is created only after the previous one expired (24 hours).
- **One approval moves the application.** In a single Firestore transaction, the ledger entry becomes approved and the application moves to `in_review`, only if it was `awaiting_payment`.
- **Never trust the incoming status.** The webhook checks the signature, then fetches the transaction from FedaPay. An hourly job asks FedaPay about anything still pending, because expired payments send no webhook.
- **If a second payment gets through anyway** (for example after an expiry race), it is flagged for staff to handle manually. FedaPay refunds can only be done by hand, for MTN only.
- **The fee is copied into the ledger entry** when it is created, so a later price change doesn't affect a payment in progress.

## Review operations

- **Queue:** paid applications sorted by `reviewDueAt`. A reviewer claims one, so two people don't work on the same application.
- **Checklist:** one result per check (pass, fail, needs changes) with a note. Approval requires a pass on all four.
- **Call:** the reviewer calls at one of the chosen times. After two unanswered tries, they request a new time (changes requested).
- **Deadline:** 48 hours from payment, paused while changes are requested, resumed from where it stopped when the provider resubmits.
- **Alerts:** reviewers are warned at 36 hours. Missed deadlines are counted and shown to the team.
- **Audit:** every action is recorded with who did it and when, and the record can't be edited.
- **Reviewers:** LaZone staff with a `reviewer` custom claim. Only Cloud Functions can change a verification outcome.

## The badge

- **Name:** "Verified by LaZone" (« Vérifié par LaZone »). It describes the checks without promising quality of work, which the checks can't prove (C04).
- **Where it shows:** provider profile, search results, booking screens and chat headers.
- **Tapping it** shows what was checked and the approval date: identity, business registration, qualifications for the listed categories, phone call. No documents or numbers are shown.
- **Search:** verified providers get a ranking boost as a trust signal, the same for every verified provider.
- **Category changes:** adding a category after approval doesn't extend the badge to it. The badge details list only the categories that were checked.
- **Revocation:** the badge is removed for fraud, serious complaints, or an expired licence in a regulated category. The provider is told why and can contact support.

## Data model

Clients can't write any of these collections. The only client writes are their own draft documents in Storage. The existing `verified` field on users is already protected from self-assignment by Firestore rules (S02) and becomes the server-written result.

```text
verificationApplications/{applicationId}
  uid, status, categories: string[]       // categories the review covers
  documents: [{ id, kind: "id_front" | "id_back" | "selfie" | "ifu" | "rccm"
                       | "qualification" | "other",
                category?, storagePath, uploadedAt }]
  callSlots: Timestamp[], callAttempts: number
  feeXof, paymentRef?                     // approved ledger entry
  paidAt?, reviewDueAt?, pausedAt?, pausedTotalMs
  changeRequests: [{ at, reason, items[] }]
  reviewerUid?, checks: { identity, business, qualifications, call:
                          { result: "pass" | "fail" | "changes", note } }
  decision?: { result, reason, at, by }
  createdAt, updatedAt

verificationPayments/{merchantReference}  // "ver_{applicationId}_{attempt}"
  uid, applicationId, attempt, amountXof
  channel: "payment_request" | "hosted_page"
  carrier?: "mtn" | "moov" | "celtiis"   // payment requests only
  fedapayMode?: "mtn_open" | "moov" | "sbin"
  phone?: "+229…"                        // readable by the owner only
  status: "pending" | "approved" | "declined" | "canceled" | "expired"
  fedapayTransactionId, fedapayStatus, fees?, receiptUrl?
  createdAt, updatedAt, approvedAt?

verificationEvents/{eventId}              // append-only audit log
  applicationId, actorUid, action, details, at

fedapayEvents/{eventId}                   // webhook deliveries already handled

users/{uid}            verified: boolean, verifiedAt?, verifiedCategories?
public profile         verified badge, copied by Cloud Functions
```

Storage path: `verification/{uid}/{applicationId}/{documentId}`. Providers can create files there only while their application is a draft or has changes requested. Only images and PDFs up to 10 MB are allowed. Reviewers view files through short-lived signed URLs created by a function.

## Backend

New functions in `apps/mobile/backend/main/src/functions`, next to the existing notification triggers, using `firebase-functions` v2. They call the FedaPay REST API with Node's built-in `fetch` and check webhook signatures themselves (`t=<unix>,s=<HMAC-SHA256 of "t.rawBody">`, 5-minute window). The `fedapay` Node SDK isn't used: its latest release pins axios 0.28, which has unpatched high advisories and fails the production audit.

| Function | Type | Does |
| --- | --- | --- |
| `saveVerificationDraft` | Callable | Creates or updates the provider's draft: categories, document list, call times. |
| `submitVerificationApplication` | Callable | Checks that all required documents exist in Storage, then moves the draft to `awaiting_payment`, or back to `in_review` after a change request. |
| `startVerificationPayment` | Callable | Checks the carrier and the Benin number format. Reuses or creates the FedaPay transaction, then sends the Mobile Money request or returns the hosted page URL. Rate-limited per user. |
| `fedapayWebhook` | HTTPS | Checks the signature on the raw body, skips repeats, fetches the transaction, and applies it to the ledger and application. |
| `reconcilePendingPayments` | Scheduled, hourly | Asks FedaPay about ledger entries pending for more than 15 minutes. Uses the same apply step as the webhook. |
| `reviewerAction` | Callable, reviewers only | Claim, record a check, request changes, approve, reject, revoke. Writes the audit log, and updates `users.verified` and the public profile together. |
| `getVerificationDocumentUrl` | Callable, reviewers only | Returns a 5-minute signed URL for one document and logs the access. |
| `createWebSignInCode` | Callable, signed-in users | Stores a random single-use code for the caller, valid 60 seconds, and returns it. Rate-limited per user. |
| `redeemWebSignInCode` | Callable, no sign-in | Deletes the code in a Firestore transaction and returns a custom token for its uid. Fails for used, expired or unknown codes. |
| `runVerificationSchedule` | Scheduled, hourly | Deadline alerts, closing applications after 14 days without changes, deleting documents past retention. |

Secrets: `FEDAPAY_SECRET_KEY` and `FEDAPAY_WEBHOOK_SECRET` through `defineSecret`, separate for sandbox and live. The Firebase Blaze plan is required.

## Web page and app

**Web (`apps/web`, Firebase Hosting)**

- **Provider pages:** sign-in, eligibility, upload with progress and retry, call times, payment with a live waiting screen, status and history with the FedaPay receipt.
- **Reviewer pages:** queue with time left, document viewer, checklist, call notes, decision buttons, audit history. Reviewers only.
- French first, English second.

**Mobile app**

- **Get verified:** an entry on the provider's profile and business tab, with an explanation screen that opens the web page.
- **Status:** the application's progress (under review, changes needed, verified, rejected), with a link to continue on the web.
- **Badge:** shown wherever a provider appears, with the details sheet.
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

- **Rules:** no client writes to applications, payments, events or `verified`. Storage uploads are limited to the owner's draft folder, size and type.
- **Emulator:** duplicate and out-of-order webhooks, a payment racing an expiry, two payment channels on one application, the deadline pausing and resuming, two reviewers claiming at once, approval updating the public profile.
- **Sandbox:** `momo_test` success and failure numbers, the hosted page fallback.
- **Live, before launch:** one small real payment per carrier, and one full application from upload to approval with a staff test account.
- **App review dry run:** check the copy against Apple 3.1.3(e) and Google Play's Payments policy.

## Delivery plan

Steps 1 and 2 shipped on their own branches. Steps 3 to 7 are built on `feature/verification-and-payment`, which branches from `develop` after step 2 and carries their PRs, in this order.

| Step | Delivers | Done when | Status |
| --- | --- | --- | --- |
| 1 | Remove the mock wallet, premium and payment promises from the app. | No payment method, payment confirmation or subscription UI remains; "Earnings" renamed. | Merged (PR #123). |
| 2 | Foundation: Blaze plan, secrets, FedaPay client (`fetch`), collections, Firestore and Storage rules, `apps/web` with sign-in, the sign-in handoff from the app, the app's `lazone://` URL scheme. | Rules tests pass; providers can sign in on the web, and opening it from the app signs them in. | Merged (PR #124). Deployed on `lazonev1-5da5a`, handoff confirmed on a device, 2026-12-19. Left: Firestore TTL policies. |
| 3 | Application drafts and document uploads. | A provider can save, leave and resume a complete application. | Next. |
| 4 | Payment: ledger, Mobile Money requests, hosted fallback, webhook, reconciliation. | A sandbox payment moves the application to review exactly once. | Not started. Needs the FedaPay secrets. |
| 5 | Reviewer pages, checklist, decisions, audit log, deadlines. | A staff member can approve, reject and request changes end to end. | Not started. |
| 6 | Badge in the app, details sheet, search ranking, revocation. | Approval and revocation show up for another account in real time. | Not started. |
| 7 | Live carrier tests, privacy check, store submission. | All three carriers pass; review notes submitted. | Not started. |

Step 2's runbook, deployment status and traps are in [verification-foundation.md](verification-foundation.md).

## Open questions

| Question | Owner | Needed by |
| --- | --- | --- |
| Fee in FCFA. | Product | Step 4 |
| Providers working informally, without IFU or RCCM: excluded, or a different badge? | Product | Step 3 |
| Which qualification documents count for each category, and which categories are regulated. | Product, operations | Step 3 |
| Is the 48 hours calendar time or working hours? Weekend coverage. | Operations | Step 5 |
| When an ID or licence expires: keep the badge, or require a re-check (paid or free)? | Product | Step 6 |
| Document retention period (90 days proposed) and APDP obligations. | Product, legal | Step 3 |
| SMS provider for notifying phone-only providers. | Product, engineering | Step 5 |
| Web page address and domain. | Product | Step 2 |
| Terms of service for verification: no refund, reapply rules, revocation. | Product, legal | Step 4 |
| FedaPay: Celtiis Mobile Money requests, fees, limits, webhook IPs. | Engineering, with FedaPay | As we go |
| Payment arriving after an edit: a provider edits while a Mobile Money request is pending, then approves it on their phone. The money is taken, but the application is back in `draft` and doesn't move. Block edits while a payment is pending, or let an approved payment move a draft to review? | Product, engineering | Step 4 |
| Free verification by an admin: the App Store section relies on it to show the search boost isn't bought, but no flow defines it. Define it (who qualifies, how it's recorded), or drop the argument? | Product | Step 5 |
| Search boost: "Don't sell visibility" sits next to a ranking boost for verified providers. Keep the boost and accept the store review risk, or make the badge display-only? | Product | Step 6 |
| Licence expiry: revoking for an expired licence needs its expiry date, but documents have no expiry field and are deleted after 90 days. Record expiry dates during review? | Product, engineering | Step 3 |
| Unpaid submissions: `awaiting_payment` never times out, and it blocks a new application. Close it after how long? | Product | Step 4 |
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
