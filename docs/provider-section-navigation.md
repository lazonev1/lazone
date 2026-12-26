# Reliable provider section navigation

## Observed problem

On the actual iPhone profile, Reviews → About returned to the cover rather than
the About section. Both visitor and owner routes used a section's screen Y
coordinate as an absolute scroll offset (`pageY - 100`). That coordinate changes
as the page scrolls. A second absolutely positioned animated tab bar duplicated
the controls and relied on a manual opacity threshold.

```text
Before: tap section → current screen coordinate - fixed 100 → variable landing
After:  section onLayout → content-relative Y - measured navigation height
                         → stable target on every tap
```

## Fix

- One native sticky tab bar in each page; no duplicate animated overlay.
- Shared section-layout/navigation hook, with provider-scoped anchors and no
  scrolling until the required measurements exist. Layout changes update the
  targets; targets cannot be negative or reuse another provider's measurements.
- Measured bar height accommodates wrapping/system-size labels; named controls
  have 48-unit minimum targets and use existing EN/FR copy and theme colors.
- Scroll animations honor reduced motion, including preference changes/cleanup.
- Content padding belongs to the scroll content, not the sticky viewport, so
  content does not show through a strip above the pinned navigation.

Visitor and owner pages have different direct child counts. Regression tests
verify that each `stickyHeaderIndices` value still identifies its sole actual
navigation child if the surrounding markup changes.

## Verification

- Actual iPhone 15/iOS 17.5 visitor profile: Reviews → About → Portfolio → About
  lands on the relevant sections with one flush pinned bar, not the cover.
  Reviews remains visible near the bottom; native scrolling correctly clamps
  to the end rather than adding an artificial blank page below short profiles.
- Actual owner Public Profile: Reviews → About works; Edit Profile still opens
  the existing prefilled business/category/location editor. Back returns without
  editing/saving. No records were written for these navigation tests.
- Unit/component/source-contract tests: repeated navigation, remeasured large
  header, expanded content, invalid offsets, missing measurements, provider
  switch, reduced motion/races/cleanup, EN/FR/light/dark targets and sticky indices.
- Existing profile-action/localization tests, TypeScript and focused new-file
  lint pass. One existing owner preview state-copy effect warning is outside
  this change; no new warning suppression is added.
- Android, native extreme text sizes and screen-reader speech remain pending;
  this is a draft UI slice, not completion of the entire U02/U03 backlog.

Registration, permissions, saved providers, image editing, messaging, booking
actions and review mutations are not replaced. No Firebase deployment, migration
or EAS rebuild is required. This branch is independent of the category-label PR.
