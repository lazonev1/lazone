# Role-aware booking transition policy — E01 slice

## Why

The transaction service previously checked a general status sequence, then only some role restrictions. It could try requester acceptance/start or provider cancellation of accepted work even though Firestore correctly rejected those writes. Unknown stored statuses could also cause an incidental array-access error rather than a deliberate rejection.

`utils/bookingLifecycle.ts` now owns a pure role/status policy. `bookingService.ts` checks it inside the transaction against the current record, before staging the status and linked audit-event writes. The module is client-side validation, **not** a trusted backend or replacement for Firestore authorization.

```text
Screen command
  → transaction reads latest booking
  → resolve participant role + validate exact transition
  → status update + matching new audit event
  → Firestore independently authorizes the entire write
```

| Current status | Requester can move to | Provider can move to |
| --- | --- | --- |
| Pending | Cancelled | Accepted, Cancelled |
| Accepted (`confirmed` in storage) | Cancelled | In progress |
| In progress | — | Awaiting confirmation |
| Awaiting confirmation | Completed, In progress (changes requested) | — |
| Completed / Cancelled | — | — |

Outsiders, signed-out users, malformed/shared participant identities, and unknown statuses are rejected. No new status, cancellation right, automatic completion, or permission is introduced. The existing change-request details and timeline payload remain unchanged.

## Evidence

- `test:booking-lifecycle` checks the complete role/status matrix, malformed statuses/identities, and the actual service with transaction doubles. Valid writes include their actor and linked audit event; invalid writes stage nothing.
- The Auth/Firestore emulator suite seeds isolated booking fixtures and tests all **108** combinations of six current statuses × six target statuses × requester/provider/outsider. Each actual rules outcome must match the production client policy. The complete pre-existing authorization and migration suites also pass.
- TypeScript and focused ESLint pass. CI runs the domain test and rules matrix.
- On 2026-11-23, an installed iOS 17.5 development build loaded the resolved branch against existing test bookings. The requester saw a pending booking with only edit/cancel actions and a completed booking with its full timeline and review action, without any status-changing write. This is a runtime/action-surface smoke check, not a two-account native transition test; the actual transition/authorization evidence is the service and Firestore matrix above.

This completes the booking-transition contract slice only; E01's wider architectural/schema work remains open. No UI/native dependency, Firestore rules/schema, migration, Firebase deployment, or EAS rebuild changes are required.

## Native end-to-end verification — December 4, 2026

After resolving develop conflicts in the package scripts and CI workflow, both selector and booking-lifecycle checks are retained. Tested the resolved PR (`b494db0`) in the installed iPhone 15/iOS 17.5 development client using separate disposable requester/provider accounts and loopback-only Auth/Firestore/Storage emulators. Temporary connection/push adapters were test infrastructure only; the production booking policy, service, screens, and rules under test were not replaced or mocked.

- Requester created the main 2,500-CFA booking through the native form. Pending requester controls were Edit/Cancel, not Accept/Start.
- Provider accepted, started, checked the outcome, and submitted. Awaiting-confirmation provider controls did not offer direct completion.
- Requester requested changes with text; the booking resumed In Progress and the provider saw the feedback. Requester had no completion action in that state.
- Provider resubmitted; requester confirmed completion. The UI retained all seven timeline entries (creation plus six transitions), showed Completed, and removed status-changing actions.
- Separate pending fixtures exercised native requester cancellation and provider decline. Each reached Cancelled with the correct distinct timeline label and no further transition controls. These two fixtures were seeded locally; they were not additional native form submissions.
- Read back the emulator records: the main booking was Completed; its six audit writes had the exact expected status pairs and provider/provider/provider/requester/provider/requester actors. Cancellation and decline events identified requester and provider respectively.
- Reran booking-lifecycle, selector, search, booking-sync, TypeScript, focused lint, and the full Firestore/migration suite, including the 108-case role/status authorization matrix. All passed. Invalid role/status attempts are automated-test evidence, not a claim that every prohibited combination was tapped in the native UI.

Initial low disk space and simulator-control timeouts delayed startup; the successful test above occurred only after control recovered. Temporary test adapters were removed and local services stopped before committing this evidence. No live Firebase data, deployed rules, or EAS build was changed; the PR was not merged. Android and screen-reader release sign-off are not covered by this iOS run.
