# Provider verification — step 6: badge and revocation

Branch: `feature/verification-and-payment`. Design: [Provider verification](provider-verification.md#the-badge).

Verified providers show "Verified by LaZone" in the app. Reviewers can withdraw it.

**Done when:** approval and revocation show up for another account in real time.

**Status:** merged (PR #150). Rules and functions deployed on `lazonev1-5da5a` and checked, 2026-12-28.

## What changed

| Area | Change |
| --- | --- |
| App | `ProfileName` shows a person's name with their badge: conversation list, chat header, booking cards and details, the Business tab, saved providers, reviews and the account tab. Profiles, the owner's preview, provider cards and the booking form place `VerifiedBadge` themselves. Tapping it shows "Verified by LaZone on" and the date. "Get verified" on the Business tab hides once verified. |
| Rules | Anyone can read one `verifiedProviders/{uid}`, signed in or not, like the profile it appears on. Nobody can list or write them. |
| Functions | `reviewerAction` handles `revoke`. New callable `getVerifiedProviders`: verified providers, latest first, 50 at a time. |
| Web | `/review`: "Show verified providers", and "Withdraw the verification" on an approved application. The provider's page shows the reason and LaZone's address. |

## Rules worth knowing

- **Live:** each badge listens to its provider's record, so it appears and disappears without a
  refresh. That costs one document read per provider shown. If the record can't be read, no badge shows.
- **Ranking:** search and its order don't use the badge.
- **New screens** that show someone's name should use `ProfileName`, so the badge comes with it.
- **What was checked** isn't shown in the app (decided 2026-12-27), but the checks and category are
  still in the public record. It holds no documents or numbers.
- **Revoking** needs a message to the provider. Any reviewer can do it, without a claim, except
  on their own application. The history keeps who did it; the provider isn't told.
- **After revoking**, the provider can apply again after 30 days, with a new fee (decided
  2026-12-27). Unlike a rejection, revoking has no fraud option that blocks it for good.
- Documents are still deleted 90 days after the approval, revoked or not.

## Owner actions

From `apps/mobile`, unless noted:

1. Deploy the rules: `--only firestore:rules`. Until then the app shows no badge.
2. Deploy the functions:
   `pnpm dlx firebase-tools@15.5.1 deploy --project <project> --only functions:saveVerificationDraft,functions:reviewerAction,functions:getVerifiedProviders`.
3. Deploy hosting from `apps/web`, after `pnpm build`.
4. Release an app build with the badge. On two phones, open a provider's profile on one while a
   reviewer approves, then withdraws, that provider's verification.

## Tests

`test:verification:emulator` watches the badge as someone not signed in while a provider is
approved and revoked, and checks who can revoke. `test:rules:emulator` covers who can read badges.
