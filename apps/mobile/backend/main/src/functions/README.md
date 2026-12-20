# LaZone notification Functions

`index.js` contains `sendNewMessageNotification` and `sendBookingStatusNotification`.
They read participants and user notification tokens, send FCM notifications, and remove
invalid tokens. Source code is not deployment/delivery evidence; see N01/N02 in the backlog.

Provider verification and payments are independent features, in separate folders. Neither
imports the other or names the other's collections; `pnpm test:boundaries` checks this. See
[provider verification](../../../../../../docs/provider-verification.md).

- `verification/`: provider verification. Its collections are `verificationApplications` and
  `verificationEvents`. Functions: `saveVerificationDraft`, `submitVerificationApplication`,
  `reviewerAction` and the hourly `runVerificationSchedule`. `fees.js` is the only entry point
  for settling a fee. See [applications](../../../../../../docs/verification-applications.md).
- `payments/`: the `fetch`-based FedaPay client. Its collections are `payments` (the ledger)
  and `fedapayEvents`. Payments will settle a verification fee only through verification's
  fee entry point.
- `webSignIn/`: the sign-in handoff that opens any LaZone web page from the app
  (`createWebSignInCode`, `redeemWebSignInCode`). See
  [verification foundation](../../../../../../docs/verification-foundation.md).

Install workspace dependencies from the root with `pnpm install --frozen-lockfile`.
For setup, testing, deployments, and rollback, use the
[development runbook](../../../../../../docs/development.md).

The standard `serve` and `test:rules:emulator` commands start only demo Auth/Firestore.
They do not test notification delivery. A Functions emulator can still call external FCM
APIs; redirecting Firestore alone does not isolate native Auth or messaging. Use disposable
accounts/tokens in an explicitly selected test environment for notification testing.

Before an authorized Functions deployment, verify the project, dependency/runtime
compatibility, recipient preferences, retry behavior, and real-device delivery matrix.
Firestore rule deployments do not deploy these functions.
