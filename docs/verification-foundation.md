# Provider verification — step 2: foundation

Branch: `feature/verification-foundation`, based on `develop` after PR #123 (step 1).
Design: [Provider verification](provider-verification.md), draft PR #120.

Step 2 delivers no payment or application yet. It sets up what steps 3 to 7 build on:
rules for the new collections, the FedaPay client, the web page with sign-in, and the
sign-in handoff from the app.

**Done when:** rules tests pass; providers can sign in on the web, and opening the page
from the app signs them in.

## What changed

This table describes step 2 as merged (PR #124). The layout has since changed; see
[Restructured after step 2](#restructured-after-step-2).

| Area | Change |
| --- | --- |
| Firestore rules | `verificationApplications` and `verificationPayments`: the owner reads them, and nobody writes. `verificationEvents`, `fedapayEvents`, `webSignInCodes` and `webSignInLimits`: no client access at all. |
| Storage rules | `verification/{uid}/{applicationId}/{documentId}`: the owner may create, overwrite or delete a file only while their application is `draft` or `changes_requested` (read from Firestore). JPEG, PNG, WebP or PDF, 10 MB at most. No client reads or listing. |
| Functions | `createWebSignInCode` and `redeemWebSignInCode` (`verification/webSignIn.js`). `verification/fedapayClient.js` declares the FedaPay secrets and provides a `fetch` request helper and the webhook signature check. No function uses the FedaPay client yet. |
| Web | New `apps/web`: Vite, React, TypeScript, Firebase Hosting. Sign-in by phone (SMS) or email, the handoff from the app, French first with English. Only providers get past sign-in; the page then says applications open soon. |
| App | `lazone://` URL scheme. A **Get verified** card on the business tab and an explanation screen (`/verification`) that open the web page in an in-app browser tab, signed in. Both stay hidden until `EXPO_PUBLIC_VERIFICATION_URL` is set. |

## Restructured after step 2

Verification and payments are independent features
([design](provider-verification.md#verification-and-payments-are-independent)), so step
2's code was split on `feature/verification-and-payment`:

| Before | After |
| --- | --- |
| `verification/webSignIn.js` | `webSignIn/webSignIn.js`, with its own `collections.js`. Shared by every web page. |
| `verification/fedapayClient.js` | `payments/fedapayClient.js` |
| `verification/collections.js` listed every collection | One `collections.js` per feature: verification, payments and web sign-in |
| `verificationPayments` collection | `payments`, with a `purpose` field instead of an `applicationId` |
| `testVerificationRules.mjs` covered all six collections | `testVerificationRules.mjs`, `testPaymentRules.mjs` and `testWebSignInRules.mjs`, sharing `rulesTestKit.mjs` |
| — | `test:boundaries` (`testFeatureBoundaries.mjs`), also in CI: neither feature may import the other or name its collections |

Function names and behaviour are unchanged, so the deployed functions keep working.
The Firestore rules changed (`verificationPayments` became `payments`) and need
deploying with `--only firestore:rules`. Both collections were empty on
`lazonev1-5da5a` when this changed (2026-12-20), so no data moves.

## Departures from the design

- **No `fedapay` SDK.** Its latest release (1.2.5) pins `axios ^0.28`, which has 12 high
  advisories, and the production audit blocks it. The functions call the FedaPay REST API
  with Node's built-in `fetch`. The webhook check follows FedaPay's scheme
  (`t=<unix>,s=<hex HMAC-SHA256 of "t.rawBody">`, 5-minute window) and also rejects
  timestamps from the future. The design's "`fedapay` Node SDK" line should change to match.
- **Ephemeral browser session on iOS.** `openAuthSessionAsync` runs with
  `preferEphemeralSession: true`. Without it, iOS asks "LaZone wants to use … to sign
  in" before opening the page. The handoff code signs the page in, so no shared cookies
  are needed.
- **Accounts are created in the app only.** Phone sign-in on the web creates an account
  for an unknown number. The page deletes that account at once and says so.
- **Web address:** the Firebase Hosting default domain for now
  (`https://lazonev1-5da5a.web.app`). Moving to a custom domain later means changing
  `EXPO_PUBLIC_VERIFICATION_URL` and the authorized domains. This answers the design's
  open question for step 2.

## Sign-in handoff

```text
App                         Functions                        Web page
 │ createWebSignInCode() ──▶ store sha256(code) → uid,
 │ ◀── code (256 bits)       expires in 60 s
 │ open https://…/#code=…  ────────────────────────────────▶ read fragment, clear it
 │                           redeemWebSignInCode(code) ◀──── │
 │                           delete it in a transaction,
 │                           check expiry and account ─────▶ custom token
 │                                                           signInWithCustomToken
```

- Codes are stored by hash, so even a reader of `webSignInCodes` can't use them.
- Used, expired, malformed and unknown codes, and codes for deleted or disabled
  accounts, all fail with the same `permission-denied` error. The page then shows the
  normal sign-in.
- Each user can create 10 codes per 10 minutes.
- Revoked sessions can't hand over. Callables check an ID token's signature and expiry,
  not revocation, so `createWebSignInCode` refuses tokens whose sign-in predates the
  account's last revocation (password change, sign-out everywhere), and redemption
  refuses codes created before one. Disabled and deleted accounts fail both.
- A tab opened from the app is marked in `sessionStorage` (`appTab.ts`) and starts auth
  with `browserSessionPersistence` only, including a sign-in by hand after a failed
  handoff. The session survives reloads, lasts only as long as the tab, and never
  reaches `localStorage`, which Android's in-app tabs share with Chrome. Auth must not
  list both storages: it would move the session into `localStorage`. If the handoff
  fails, any other saved session is signed out, so the page never shows a different
  account from the app's.
- If the app can't create a code (offline, rate-limited), it opens the page without
  one, and the provider signs in there.

## Tests

From the root, with Java 21 and the usual emulator ports free:

```sh
pnpm --filter ./apps/mobile test:rules:emulator     # verification, payment and web sign-in rules
pnpm --filter ./apps/mobile test:storage:emulator   # now also starts Firestore (port 8080)
pnpm --filter ./apps/mobile test:fedapay            # no emulator, no network
pnpm --filter ./apps/mobile test:boundaries         # verification and payments stay independent
pnpm --filter ./apps/web test                       # FR/EN keys and placeholders
pnpm --filter ./apps/web test:sign-in:emulator      # Auth + Firestore + Functions, demo-web-sign-in
pnpm --filter ./apps/web build
```

`test:sign-in:emulator` is the first suite to run the Functions emulator. It uses the
`demo-web-sign-in` project and never writes messages or bookings, so the notification
triggers never fire.

To try the page locally against emulators, put `VITE_USE_FIREBASE_EMULATORS=true` in
`apps/web/.env.local`, start the emulators with `--project demo-web-sign-in --only
auth,firestore,functions`, and run `pnpm --filter ./apps/web dev`.

## Owner actions before this works on `lazonev1-5da5a`

Each item below is a console or deployment action. Merging this PR does none of them.

**Status on `lazonev1-5da5a`, 2026-12-19:** all done except item 4 (TTL policies). The
deployed rules match the repo, and the handoff from the app is confirmed on a device.
Item 6 waits for step 4 of the plan.

1. **Blaze plan.** Upgrade the project in the Firebase console. Callable functions and
   outbound calls to FedaPay require it.
2. **Compute Engine API.** Enable it before the first functions deployment. 2nd gen
   functions build and run as the default compute service account, which only exists
   once this API is enabled. Without it, the build fails with "can not be accessed by
   IAM".
3. **Token Creator role.** Grant `roles/iam.serviceAccountTokenCreator` on the
   functions' runtime service account (the default compute service account for 2nd gen
   functions) to that same account, and enable the IAM Service Account Credentials API,
   so `createCustomToken` can sign tokens. Without them, redemption fails and providers
   fall back to signing in on the page.
4. **TTL policies.** In Firestore, add TTL policies on `expiresAt` for `webSignInCodes`
   and `webSignInLimits`. Redemption already rejects expired codes, so TTL only cleans up.
5. **Storage cross-service rules.** On the first deployment of `storage.rules`, accept
   the prompt that lets Storage rules read Firestore. Without it, every verification
   upload is denied.
6. **FedaPay secrets.** Not needed until step 4 of the plan. Sandbox keys go on the
   test project, live keys on production only:
   `pnpm dlx firebase-tools@15.5.1 functions:secrets:set FEDAPAY_SECRET_KEY --project PROJECT_ID`
   (and `FEDAPAY_WEBHOOK_SECRET`). The key's prefix (`sk_sandbox_` / `sk_live_`) selects
   the API.
7. **Deploy**, each as an explicit, reviewed target ([runbook](development.md#explicit-deployments-and-rollback)):
   - `firestore:rules` and `storage` from `apps/mobile`
   - `functions:createWebSignInCode,functions:redeemWebSignInCode` from `apps/mobile`.
     The CLI makes a callable public (`allUsers` as Cloud Run Invoker) only when it
     creates the function. If that first deployment fails, later ones don't add it, and
     Cloud Run rejects every call before the code runs. Check with
     `gcloud run services get-iam-policy createwebsignincode --region us-central1`.
   - Hosting from `apps/web`: `pnpm build`, then
     `pnpm dlx firebase-tools@15.5.1 deploy --project PROJECT_ID --only hosting`.
     Page routes are served `no-cache` and hashed assets as immutable, so a new release
     shows up on the next load.
8. **App build.** The URL scheme is a native change, so install a new development
   client. Set `EXPO_PUBLIC_VERIFICATION_URL=https://lazonev1-5da5a.web.app` only in
   builds meant to show the entry. Leave it unset in production until step 4 of the
   plan ships.

Both the app and the page hide handoff errors from the provider. To find why a handoff
failed, read Cloud Logging, which shows each function's errors (`firebase functions:log`
missed them):
`gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name=("createwebsignincode" OR "redeemwebsignincode")' --project PROJECT_ID --limit 50`.

## Acceptance check

On a development build with `EXPO_PUBLIC_VERIFICATION_URL` set, and a provider account:

1. Business tab → **Get verified** → **Continue on the web**. The page opens in an in-app
   tab, already signed in as the same account, with no `#code` left in the address.
2. Closing the tab (✕ or back) returns to the verification screen. The page has no
   link back to the app: it has nothing to report to it yet.
3. Open the page in a desktop browser and sign in by phone and by email with the same
   account: both work.
4. A requester account sees "Verification is for providers". An unknown phone number
   sees "No LaZone account uses this number", and no Auth user remains.
5. Reload a page opened from the app after more than 60 seconds: the session persists,
   and the spent code isn't reused.
