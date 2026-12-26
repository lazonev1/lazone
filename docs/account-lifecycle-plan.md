# Account deactivation and deletion: implementation gate

Status: design/assessment only. No deletion endpoint, data change or deployment.
The Account Information control is still incomplete; do not mark A03 done.

## What the code actually stores

| Area | Current records | Deletion consideration |
| --- | --- | --- |
| Authentication | Firebase UID, linked phone/email credentials | Recent reauthentication; revoke sessions; delete last, after durable cleanup starts. |
| Profiles | `users`, `publicProfiles`, `providers`, provider `services`, `portfolios`, legacy `services` | Remove private data, public visibility and owned subcollections, not just a parent document. |
| Bookings | `bookings` and immutable `events` | Other participants still need their history; active jobs need an explicit cancellation/settlement decision. |
| Reviews | `reviews`, `helpfulVotes`, `reviewBookingClaims` | Handle author content, provider responses, media, aggregate recalculation and immutable claims together. |
| Chat | `conversations`, participant details, nested immutable `messages` | Personal data is copied into shared records; deleting the profile alone does not remove those copies. |
| Verification | `verificationApplications`, `verificationEvents`, `verification/{uid}/{applicationId}/…` | Submitted evidence is private; existing scheduled expiry is not account deletion. |
| Payments | `payments`, `fedapayEvents`, external payment processor | Financial/audit retention and pending fee/refund behavior must be decided before promising erasure. |
| Other | `referrals`, `earnings`, notification tokens, web sign-in codes/limits, owned `users/…` and `providers/…` Storage objects | Revoke capabilities, remove private data and inspect legacy records rather than assuming only current paths exist. |

Sources: `backend/main/src/config/firebase.ts`, `firestore.rules`,
`storage.rules`, `functions/verification/store.js`, `verification/schedule.js`,
`payments/ledger.js`, `payments/webhook.js`, and `services/authService.ts`.
Paths above are relative to `apps/mobile` except the shorter backend paths.

## Why this cannot be a client-side delete

Firestore deliberately denies direct deletion of `users` and `publicProfiles`;
booking events and chat messages are also immutable to clients. Firebase Auth,
Firestore, Storage and the payment processor do not share one transaction.
Deleting Auth first can strand cleanup with no recoverable signed-in UI.

```text
Owner confirms identity using an existing linked credential
    → authenticated server request (derive UID from token, never form input)
    → durable, idempotent lifecycle job
    → hide public profile + revoke sessions/tokens + prevent new writes
    → retryable cleanup/anonymization across every owned/shared resource
    → verify cleanup → delete Auth → persist minimal completion evidence
```

Deactivation is a different, reversible promise: it needs a way to reactivate
and a server/rules gate that blocks activity across all devices. Signing out or
removing a provider card is not account deactivation.

## Decisions required before safe destructive implementation

1. Define treatment of active bookings: cancellation and notification behavior,
   outstanding fees/refunds, disputes, and the counterpart's remaining access.
2. Approve a written retention table for completed bookings, shared messages,
   reviews, payment/audit records and verification evidence: erase, anonymize or
   retain; duration; purpose; access; and eventual erasure. Do not invent legal
   retention periods in code or promise that all data disappears immediately.
3. Decide whether reversible deactivation is actually required, how reactivation
   works, and how active counterpart obligations behave while paused.

These decisions are not present in the current release-readiness specification.
No real account is deleted to test this item. Password change is independent and
can proceed while this gate is open.

## Implementation and acceptance after those decisions

- Server-owned lifecycle state machine with retries, progress, failure recovery,
  one job per UID, recent-auth checks, bounded batches and audited Storage scope.
- Rules and every privileged callable reject blocked accounts; public profile
  queries/read rules honor visibility without trusting a client-written flag.
- Clear in-app choice, consequences/retention copy, confirmation, reauthentication
  for phone-only and password accounts, honest queued/completed/error states.
- Emulator tests for wrong owner, stale auth, duplicate/concurrent requests,
  partial cleanup failures/retry, linked credentials, active/completed bookings,
  shared conversation copies, review media/votes, verification files, and payment
  retention. Native testing uses explicitly disposable emulator accounts only.
- Deploy server/rules first; test the complete flow before enabling the action.

References: [Firebase sensitive operations](https://firebase.google.com/docs/auth/web/manage-users#re-authenticate_a_user),
[Apple account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/).
