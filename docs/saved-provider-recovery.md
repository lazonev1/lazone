# Saved Providers recovery (U05 / E04)

Previously, a failed provider lookup was discarded as though the provider did not exist.
A failed remove also hid the card even though Firestore still held the bookmark.

```text
Before: private bookmarks → skip unsuccessful reads → apparently empty list
        Remove → hide card → rejected write leaves the list out of sync

After:  private bookmarks → load each profile → available / unavailable / failed
                           → keep known cards on refresh failure and show retry
        Remove → show pending → acknowledge Firestore → remove card
                              → if rejected, keep card and explain failure
```

The same `users/{uid}.bookmarked` field and atomic array operations are used for
requesters and providers. The screen does not change Firestore rules or public data.
Only a server-confirmed bookmark list can report empty or decide how to toggle; the
account-specific cache remains a display aid. A failed provider lookup stays removable
but is not described as a deleted profile unless the read actually reports absence.
In-flight responses from a previous account or pre-removal refresh cannot repopulate
the current list.

## Verification

`pnpm --filter ./apps/mobile test:saved-providers` covers missing vs. failed reads,
stale data retention, duplicate removal, write rejection, refresh ordering, and
account switching. It also checks English/French copy. The existing demo Firestore
suite covers requester-to-provider bookmark access. The branch loaded the guest home
on the existing iPhone 15 Plus build. No signed-in bookmark writes were made;
complete the signed-in simulator checks before marking this slice ready.

1. With a disposable requester, save two providers and open Account → Saved Providers.
   Confirm open-profile and remove are separate actions.
2. Restart and verify the list. Interrupt network during a refresh; confirm the last
   loaded cards remain and Retry is available. Verify a rejected removal keeps its card.
3. Switch to a different disposable account and confirm the first account's saved
   providers never appear. Repeat save/remove as a provider.

### Native verification — November 21, 2026

Passed on iPhone 15 Plus (iOS 17.5, existing SDK 57 client), testing feature source
at `164c3ae` with only PR #114's local-Firebase configuration temporarily overlaid
in a separate checkout. All accounts and writes used `demo-lazone-mobile` locally.

- Requester saved a provider through its profile, opened the saved card, restarted
  the app and found the bookmark persisted.
- A rejected removal displayed an error and retained the card. Rejected provider
  reads retained the known card with last-loaded copy and Retry; restoring the
  local rules and retrying recovered normally. Successful removal showed empty.
- Switching to the provider showed its own empty list, not the requester's saved
  provider. The provider then saved and removed a second local provider.

The original emulator rules were restored after each fault injection. Shared
Firebase and EAS builds were not changed. Android was not run in this check.

### Current-develop native verification — 2026-12-05

Resolved PR #112's conflicts while retaining develop's provider-card search
metadata and the bookmark pending/retry controls. Kept all CI gates from both
branches. Retested the actual app on iPhone 15 / iOS 17.5 with the existing
development build, at normal text size, against disposable `demo-lazone-mobile`
Auth/Firestore/Storage emulators.

- Requester saved two providers through their public profiles. Account → Saved
  Providers displayed both. Opening a card navigated to its profile without
  removing it; remove remained a separate named action.
- Intentionally rejected local writes: removal showed the expected error and kept
  both cards. Restored writes, then rejected only provider-document reads and
  reopened the saved screen: both known cards remained with Last Loaded Details,
  a refresh-failure message, and Try Again. Restored original local rules and
  retried: normal cards returned and stale/error copy cleared.
- Fully terminated/relaunched the app. Sign-in and both saved providers persisted.
  Successful removal then removed only the selected provider.
- Switched to the provider account: its own saved list was empty, never the
  requester's list. The provider saved the second provider through its profile,
  saw that saved card, and removed it successfully to the empty state.
- Independent database readback confirmed the requester still held its remaining
  bookmark while the provider held none. Test rules were restored, temporary
  adapters removed, and local services stopped; no live data/rules or EAS build
  were changed.

This verifies the current signed-in requester/provider acceptance flow. Actual
packet-loss/offline tests, Android, screen-reader, and broader U05 work remain
separate; the native faults above were deliberate local authorization failures,
not a claim to have disconnected the device's network. Missing-vs-failed records,
duplicate taps, and late-request ordering also retain automated regression coverage.
No rules deployment, data migration, or new build is required.
