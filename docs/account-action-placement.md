# Account action placement

Branch: `fix/account-action-placement`. Scope: Account discoverability and logout UI.

## Before → after

```text
Before: Account → scroll past Settings and Support → Become a Provider
        Account → profile information → Log out

After:  Account → profile header → Become a Provider → existing registration
        Account → Settings → Support → Log out → confirm → signed-out Home
```

- Show the provider card only to requesters, immediately below their profile. Opening
  registration does not promote the account; the existing enrollment flow is unchanged.
- Use short EN/FR supporting copy, the existing typography, a full-card touch target,
  and explicit accessibility labels. No new tab, promotional modal, or role switch.
- Put one neutral-styled logout action at the bottom of Account. Remove the duplicate
  action and obsolete logout styles from Account Information. Keep logout available
  when the account profile fails to load.
- `LogoutButton` owns confirmation, cancellation, duplicate-tap protection, accessible
  pending state, awaited sign-out, failure/retry, and navigation only after success.
  It continues to use the existing authentication and notification-cleanup service.
- Apply padding to scroll content, rather than the viewport, so footer spacing scrolls
  with the content. Do not change the application's font size or provider capabilities.

## Verification

Passed:

- `pnpm --filter ./apps/mobile typecheck`
- Focused ESLint on both screens, the logout component, and the new test script.
- `pnpm --filter ./apps/mobile test:account-actions` (also added to CI): requester,
  provider/both, guest, loading and missing-profile rendering; card ordering and route;
  one logout location; cancel/dismiss; duplicate taps; pending accessibility;
  failed sign-out/retry; successful sign-out navigation.
- Existing localization contract (788 keys per language) and shared-button regressions.
- Actual iPhone 15 / iOS 17.5 walkthrough against isolated local Auth/Firestore:
  requester sign-in; provider card visible on the initial Account viewport; open
  registration and return without promotion; cancel logout and stay signed in;
  confirm logout and reach Home/guest Account; provider sign-in and onboarding card
  absent; no duplicate logout in Account Information; French logout label and
  confirmation; English restored; provider logout and guest Account confirmed.

Native logout activation used accessibility targets. Manual swipe-to-footer behavior,
VoiceOver speech, Android and extreme Dynamic Type have not been signed off by this
walkthrough. Pending/failure paths are automated checks, not native network-fault tests.

Temporary emulator wiring and seed files were removed after the walkthrough. Shared
Firebase data, rules and backend services were not changed. The earlier temporary
selfie-picker/Vite edits are saved separately in the named local stash
`temporary-local-verification-payment-test`; they are not part of this branch's diff.

No rules deployment, migration or EAS rebuild is required. This completes only this
Account UI slice, not the wider A01/A02/U02/U05 release-readiness items.
