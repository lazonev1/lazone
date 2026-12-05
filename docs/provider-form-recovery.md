# Provider form session recovery — P03 slice

## What was wrong

Service/portfolio/certification drafts lived in the second-step component. Going Back unmounted that component, and saving also replaced the form with a spinner. Returning forward or recovering from a failed save could therefore lose those edits. Edit failures could fall through to a blank-looking new form, and owner-only editing was not clearly guarded at the route.

```text
Before: service edits → child state → Back / save spinner → unmount → draft lost
After:  service edits → publish to account-scoped route draft
                       → Back / failed save → remount from the same draft

Edit route → owner check → load + hydrate saved profile → show prefilled form
                         → unavailable → Retry / Back (never blank replacement)
```

The second step publishes its session draft upward without mirroring parent arrays back over current typing. Initial empty service rows reserve one stable ID lazily. The route retains the final submitted data before showing saving UI, blocks duplicate in-flight saves, and ignores late completion/error UX after unmount. Changing account remounts the form with a fresh draft. Signed-out and other-owner edit routes do not expose an editable form. Existing staged provider publication, final role promotion, and repository validation remain unchanged.

Native testing exposed an integration defect in existing service authorization: `updateProvider` lists the owner's authoritative services before synchronization, but the rules required per-document membership in the parent's embedded array, which Firestore cannot prove for that query. Owners can now get/list their own service catalogue, including private drafts. Public readers retain the existing published-service checks; no other account gains draft access. Security regression cases cover owner draft/published list access, draft reads, non-owner/anonymous draft denial, and unchanged anonymous published-service reads.

## Verification

`test:provider-recovery` exercises the actual route/step with mocked hooks/native primitives: draft publication and remount, stable service IDs, Back/forward, failed saves, duplicate submission, stale sessions, account-key reset, signed-out access, owner guard, and failed-load Retry. It runs in CI. TypeScript and focused lint pass.

November 21 regression rerun: explicitly pin the fixture compiler's CommonJS import
behavior so TypeScript 5 and 6 interpret default-export stubs consistently. The
route/step checks pass with TypeScript 6.0.3. This is test-harness compatibility,
not completion of the native walkthrough below.

The full Auth/Firestore provider-capability, authorization, and migration regression suite passes, as do iOS/Android production JavaScript exports. Those checks do not replace native form/keyboard verification.

### Native iOS walkthrough — 2026-12-04

Passed in the existing development build on iPhone 15 / iOS 17.5, at normal text size:

- Signed into a disposable requester, selected Become a Provider, entered business name/category/city/description/remote-service choice, and entered service name/description/3,500 CFA price using the native fields.
- Went Back from services to business information and forward again: all fields remained intact.
- Intentionally denied writes in the isolated emulator while preserving existing read restrictions. Complete Registration showed the expected failure; the service draft remained intact. Restored local rules and retried successfully without re-entering data. Profile preview displayed the service; database readback verified publication version 1, matching authoritative service, and account role `both`.
- Opened Edit Profile: saved business and service data were prefilled. Changed price to 4,200 CFA, went Back/forward, and verified the edit remained. This uncovered the service-list authorization defect above. With its owner-only fix, Save Changes succeeded and the preview/database both showed 4,200 CFA.
- Intentionally denied provider-document reads in the emulator: editing showed an explicit load-failure message with Retry/Back, not a blank replacement form. Restored local rules and pressed Retry: the saved, prefilled form returned.
- The full journey used disposable `demo-lazone-mobile` Auth/Firestore/Storage emulators, with remote notifications disabled. Faults were injected only into emulator rules; no live data/rules were changed. Temporary adapters were removed. Automated draft-remount coverage also includes portfolio/certification arrays; real media upload persistence was not tested or fixed here.

This is session recovery, not disk persistence: reload/restart recovery, discard confirmation, enrollment idempotency, and broader keyboard/screen-reader/Android coverage remain P03/U02/U03 work. Media persistence remains P01/S07.

**Rollout:** Deploy the updated `apps/mobile/firestore.rules` to the intended Firebase project after merge, alongside this app code; otherwise owner edits can still fail at the service-list query. No schema migration, native dependency change, or EAS rebuild is required. Local emulator deployment is verified; live deployment has not been performed as part of this PR test.
