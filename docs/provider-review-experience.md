# Provider reviews and booking review recovery (B09)

Business → Reviews previously opened without a provider ID. The sort buttons changed
selection without changing order, and the owner preview relied on a legacy reference list
that is not maintained by review writes.

```text
Before: Business shortcut without ID → empty review page
        Owner preview → legacy references; public profile → review documents
        Saved review → follow-up read or summary failure → misleading save error

After:  Business shortcut / profile → provider ID → public review documents
                                    → shared list, rating summary and sorting
        Completed booking → verify requester and review claim → save once
                          → acknowledge the write → refresh derived data separately
```

- Public and owner profiles calculate their displayed rating and count from the same
  review documents as the full list. This avoids claiming reviews exist based on a stale
  provider aggregate when the canonical list is empty.
- Sort order is most recent, highest rated, or lowest rated; equal ratings use date and
  then ID. A failed read has a retry, not a false empty list.
- Only the reviewed provider can create or edit their one public reply. Requesters can
  still edit/delete their own review. Failed edits retain the draft. No rules, live data,
  or review eligibility changed.
- The booking form waits for the one-review-per-booking check, makes failures retryable,
  and links already-reviewed bookings to the provider's review list rather than letting
  the requester submit again. A follow-up read or the temporary rating update is not
  required to acknowledge a committed review.

## Verification

Run `pnpm --filter ./apps/mobile test:review-experience`. This exercises the actual
presentation and handlers with simulated data/feedback, not a substitute for native tests.
The iPhone 15 Plus development client loaded the current app and verified guest profile →
View All → Reviews → Back with existing Firestore data. No live review was created or modified.

Before marking B09 complete, run a disposable two-account journey: submit a review from
a completed booking; verify the Business shortcut, sort with at least two different ratings,
edit/delete the review, submit/edit the provider reply, and check guest visibility. Dedicated
single-review navigation and scalable review pagination remain follow-ups. S10 still owns
trusted aggregate ratings used in discovery; this PR does not change that policy.

## Native follow-up — November 21, 2026

The iPhone 15 Plus SDK 57 client ran this branch's feature source with only
PR #114's local Firebase/push/banner configuration temporarily overlaid in a
separate checkout. All records were disposable local `demo-lazone-mobile` data.
Completed bookings were fixture setup, not a native test of the booking lifecycle.

Passed: Business → Reviews, requester submission, rejected-save rating retention
and retry, already-reviewed blocking, high/low sorting, helpful voting, requester
rating editing, and the derived mean changing from 3.5 to 3.0. No shared Firebase
or EAS build was changed. Original local rules were restored after fault injection.

The walkthrough found that Back to Booking could duplicate Booking Details in
the navigation stack. It now dismisses to the existing details route rather than
replacing the review with a second details page. The actual form regression test,
typecheck and targeted lint pass. Its native retest was interrupted by the Mac
locking after simulator coordinate/multiline control failures.

Still pending: native navigation retest, provider reply/edit, multiline comment
recovery, requester deletion, guest visibility, and Android. Keep the PR in draft
until these acceptance checks are verified; automated tests do not replace them.

## Native follow-up — 2026-12-04

Resolved against current develop while preserving all existing CI suites and the
latest remote navigation fix. Tested the actual app on iPhone 15 / iOS 17.5 using
disposable local `demo-lazone-mobile` accounts/data. Completed bookings and one
older two-star review were seeded fixtures; this is not a native booking-lifecycle
test. No live rules, data, Storage deployment, or EAS build changed.

Passed through native UI:

- Requester: completed booking → five-star multiline review; deliberately rejected
  local save retained the exact rating/comment; restored local rules → successful
  retry. Repeat submission showed Already Reviewed and a provider-reviews link.
- Back to Booking returned to the existing details route; one more Back returned
  to My Bookings, not another details page.
- Low/high sorting visibly changed review order. A vote on another requester's
  review persisted; self-voting was disabled. Editing the author's rating/comment
  from five to four stars changed the list average from 3.5 to 3.0.
- Provider: Business → Reviews loaded the right list. Posted and edited the one
  public response. Readback confirmed exactly one reply and a server response
  timestamp. Provider voting was disabled. Owner preview showed 3.0 / two reviews,
  matching the full list.
- Guest: public profile/full list showed requester names, comments, ratings, and
  edited provider response with matching totals. No edit/delete/respond controls
  were exposed; voting prompted sign-in.

**Deletion follow-up — 2026-12-05:** With approval, deleted the same disposable
review through the native author-only confirmation. The review disappeared, the
profile/list count fell from two to one, and the average changed from 3.0 to 2.0.
Reopening the completed booking still showed Already Reviewed, not a new form.
Independent emulator readback confirmed the review document was absent, its
immutable booking claim remained, and the other two-star review/helpful vote were
unchanged. Temporary adapters were removed and test services stopped. No live
data was modified. This closes the pending native deletion acceptance check.

Two nonblocking presentation follow-ups were observed: the profile header renders
the singular count as `1 Reviews`, and an already-mounted Home discovery card can
retain its old aggregate until refresh. These remain broader U04/P06/S10 work;
the canonical profile/full-review summaries updated immediately after deletion.

Native Android/screen-reader coverage,
direct single-review navigation, and scalable pagination remain open. Automated
tests separately cover write acknowledgement despite derived-summary failures,
reply draft recovery, duplicate taps, and load retry versus false-empty states.
