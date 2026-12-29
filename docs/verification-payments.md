# Provider verification — step 4: payments

Branch: `feature/verification-and-payment`. Design: [Provider verification](provider-verification.md#payment).

Step 4 lets a provider pay the verification fee with Mobile Money through FedaPay, on the
web page, while their application waits in `awaiting_fee`. Payments is its own feature:
it charges for a purpose (`{ type: "verification", id }`) and tells verification through
`settleFee` when the money arrived.

**Done when:** a sandbox payment settles a verification fee exactly once. With payments
removed, step 3's tests still pass.

**Status (2026-12-23):** deployed on `lazonev1-5da5a` (the test project) with sandbox keys
and a 5,000 FCFA fee. A sandbox payment on 2026-12-23 settled its fee exactly once, through
the webhook. Another the same day, without the hosted page or a return URL, was declined
first (wrong number); the retry paid the same transaction and settled the fee once.
Payments-removed check done.

## What changed

| Area | Change |
| --- | --- |
| Functions (`payments/`) | `startPayment` (callable), `fedapayWebhook` (HTTPS) and `reconcilePendingPayments` (hourly). Logic in `start.js`, `webhook.js`, `reconcile.js` and `ledger.js`; FedaPay endpoints in `fedapay.js`; `functions.js` only wraps them. |
| Purposes | `purposes.js` lists what a payment can pay for. `verificationPurpose.js` is the only file in payments that imports verification, and only `verification/fees.js`. |
| Ledger | `payments/{merchantReference}`, `ver_{applicationId}_{attempt}`. Approved once in a transaction, then fulfilled through `settleFee`. A refusal (application closed, fee already settled, amount mismatch) sets `needsAttention` for staff. |
| Web | `Payment.tsx` and `payments.ts`: the payment step (network, number, no-refund rule, waiting screen with a resend countdown, a link to the terms) and the payment history. `PaymentConfirmation.tsx`: a printable confirmation per approved payment (`?receipt=<reference>`), in place of FedaPay's receipt. `App.tsx` plugs the step into the verification page through its `feeStep` slot; without it, the page says the fee is waiting to be settled. |
| Terms | `Terms.tsx`, at `/terms`, no sign-in needed. **Placeholder text**: refunds, applying again and losing the badge must be written and approved before real payments. |
| Boundaries | `pnpm test:boundaries` now also checks the web files: `Verification.tsx` / `verification.ts` and `Payment.tsx` / `payments.ts` don't import each other or name each other's collections. |
| Rules | Unchanged: the owner reads their `payments` entries, nobody writes; `fedapayEvents` is server-only. |

## How a payment goes

1. The provider picks MTN, Moov or Celtiis, enters their number and ticks the no-refund
   rule (`acceptNoRefund`, recorded as `noRefundAcceptedAt`).
2. `startPayment` first refreshes the provider's latest entry from FedaPay, so a payment
   that went through without its webhook is never charged again. Then it asks
   verification what's due (`feeDue`), and reuses the entry's transaction or creates
   one. A new attempt (`_2`, `_3`…) is created only after the previous transaction
   expired (24 hours) or if the amount due changed.
3. It sends the Mobile Money request (`POST /v1/{mode}` with a payment token).
   At most five requests an hour per entry, and none within 20
   seconds of one still waiting on the phone; after a decline the payer can retry at once.
4. FedaPay's webhook, or the hourly reconciliation for entries pending 15 minutes, fetches
   the transaction from FedaPay and applies it. An approved entry never goes back.
5. The payment history opens LaZone's own confirmation page, built from the ledger entry.
   FedaPay's `receipt_url` was missing 45 minutes after a sandbox payment whose receipt
   nobody had opened in the FedaPay dashboard. The hourly reconciliation still saves the
   link in the ledger if it appears within 24 hours of approval (`RECEIPT_LOOKUP_MS`).
   "Paid by" is the name of the transaction's FedaPay customer (`GET /customers/{id}`, saved
   as `payerName`), never the LaZone profile's. The webhook reads it once; without a name,
   the line is left out. FedaPay's "Unknown Unknown" (always, in the sandbox so far) counts
   as no name. We send FedaPay no customer name, so live payments may have none either.

**FedaPay's fees.** LaZone pays them, so the payer is charged exactly the price shown. This
is a FedaPay dashboard setting, separate for sandbox and live: Preferences > Frais, with
every payment method unticked. When ticked, FedaPay adds its fee to the payer's charge: the
first sandbox payment took 5,208 FCFA for a 5,000 FCFA fee.

**Modes.** Live: MTN `mtn_open`, Moov `moov`, Celtiis `sbin` (FedaPay's payment-methods
page). Sandbox: `momo_test` for every carrier; numbers `64000001` and `66000001` succeed,
any other is declined. Sandbox keys also accept those 8-digit test numbers; live keys
accept only 10-digit Benin numbers (`01…`).

## Owner actions

1. **FedaPay sandbox account and keys.** In the FedaPay dashboard (sandbox), create an
   API key and a webhook pointing at
   `https://us-central1-<project>.cloudfunctions.net/fedapayWebhook` with the
   `transaction.*` events. Then, from `apps/mobile`:
   `pnpm dlx firebase-tools@15.5.1 functions:secrets:set FEDAPAY_SECRET_KEY --project <project>`
   and the same for `FEDAPAY_WEBHOOK_SECRET`. Both are set on
   `lazonev1-5da5a` (sandbox). Sandbox keys go on a test project,
   live keys on production only.
2. **Deploy** from `apps/mobile`:
   `pnpm dlx firebase-tools@15.5.1 deploy --project <project> --only functions:startPayment,functions:fedapayWebhook,functions:reconcilePendingPayments`.
   Deploying fails until both secrets exist. Then hosting from `apps/web`.
3. **Fee.** Set `VERIFICATION_FEE_XOF` in `functions/.env.<project>` and redeploy
   `submitVerificationApplication`. The fee is 5,000 FCFA (decided
   2026-12-23): set it on the live project too, where the default is `0`.
4. **TTL policy** on `fedapayEvents.expireAt` (handled webhook deliveries are kept 30 days).
   Created on `lazonev1-5da5a`, 2026-12-23; the live project needs its own.
5. **Sandbox run (the step's "done when").** Submit an application with a fee, pay with
   `64000001`, and check: the entry is `approved` with `fulfilment: applied`, the
   application is `in_review` with `fee.source: payment`, and `verificationEvents` has
   exactly one `fee_settled`. Done on `lazonev1-5da5a`, 2026-12-23.

## Confirmed in the sandbox

The FedaPay docs disagree or are silent on these; the sandbox payments of 2026-12-23
confirmed what the code does.

- Single transactions come wrapped as `{ "v1/transaction": { … } }`.
- The Mobile Money request path is `POST /v1/{mode}`, not `/v1/transactions/{mode}`.
- The webhook body carries `name` and `entity.id`. FedaPay sends `transaction.created`,
  `transaction.declined` and `transaction.approved`.
- `callback_url` is optional: we send none.

Still to check with each carrier in the live payment tests: the live phone number format. We send the
10-digit local number (`0197…`) with country `BJ`.

## Tests

```sh
pnpm --filter ./apps/mobile test:payments             # no emulator, no network
pnpm --filter ./apps/mobile test:payments:emulator    # Auth, Firestore, Functions + fake FedaPay
pnpm --filter ./apps/mobile test:boundaries
pnpm --filter ./apps/mobile test:fedapay
```

`test:payments:emulator` runs on `demo-payments` (fee 5,000 FCFA in
`functions/.env.demo-payments`). `scripts/withFedapayTestSecrets.mjs` writes fake secrets
to `functions/.secret.local` for the run and removes them afterwards, even when stopped.
The flow covers: refusals before any money moves; a declined request and a retry on the
same transaction; the 20-second gap; forged, repeated, re-signed and out-of-order
webhooks; the fee settled exactly once; the reconciliation; a receipt
link added after approval; a crash between approval and fulfilment; a payment arriving on a draft or after the application
closed; an amount mismatch; expiry and a second attempt; two starts at once; foreign
webhooks.

Step 3's `test:verification:emulator` was also run with `payments/` removed and its
exports taken out of `index.js`: it passed.

The page was exercised in headless Chrome against the emulators and a fake FedaPay: the
step appears with the amount, Pay waits for the no-refund box, a request shows the waiting
screen and countdown, a decline brings the form back, approval moves the application to
review and lists the payment with its receipt, and French. That script isn't in the repo.
