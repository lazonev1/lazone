# Account sheets: scrolling and keyboard-safe actions

PR #118 / `codex/scrollable-account-sheets`. Applies to the real Edit Information,
Language and Appearance sheets; no test screen is shipped.

## Problem and correction

```text
Before: content determines popup height → long content/keyboard can hide controls
        nested account ScrollViews → the first Save tap can dismiss the keyboard

After:  fixed title + Close
        one bounded, scrollable body
        fixed Save/Cancel footer
        software keyboard
```

- `BottomPopup` measures short content but caps the panel to the window/safe area.
  Header, close target and optional footer stay outside its scrolling body.
- KeyboardAvoidingView owns resizing. On keyboard appearance or viewport resize,
  the focused input is measured against the actual body viewport and scrolled into
  view if necessary. Already-visible fields are not moved. Queued/stale work is
  cancelled on close; hiding the keyboard does not snap back to an old input.
- The real callers supply fixed footer actions. Account Information mounts its
  editor outside the parent ScrollView so the first keyboard-open action tap is
  not consumed. Each editor session starts from the current profile; draft typing
  is not overwritten by profile refreshes. Close/backdrop/Back are disabled during
  a pending profile save so its completion cannot dismiss a newer editing session.
- Close has a 48-unit target and EN/FR label. Modal escape, Android Back wiring,
  safe areas, reactive dimensions and reduced-motion handling are retained.
- French Appearance text wraps without pushing the selection indicator offscreen.
  Global theme application is still the separate U01 task, not implemented here.

## Actual iOS verification

On iPhone 15 / iOS 17.5, using the real application screens:

- Edit Information opens prefilled. First/last name, Close, Save and Cancel remain
  visible with the software keyboard open.
- A single Save tap while the keyboard is visible opens the confirmation. Update
  completes and shows success. This saved the existing name values unchanged in
  the shared development Firebase project; normal save metadata may update.
- A typed draft cancelled with the keyboard open is discarded on the first tap.
  Reopening shows the stored name, not the cancelled draft. Close also works.
- Language selection and Save change the actual app to French. Both preference
  sheets render in French; English is restored after the walkthrough.
- Appearance Save closes successfully with the existing System selection; opening
  again retains that selection. Backdrop dismissal leaves Preferences usable.

A separate **temporary no-write stress fixture**, not a product feature, was used
only to check long content. The user manually scrolled to row 40; the native body
also reached its final field with a nonzero scroll offset. A keyboard/focus issue
found there was corrected before testing the real editor. The fixture and all
diagnostic wiring were removed before commit.

## Automated checks and limits

`pnpm --filter ./apps/mobile test:sheets` covers bounded/compact sizing, 100 children,
fixed header/footer actions, keyboard settings, focused-input measurement, no-jump
and hidden-keyboard cases, callback cleanup, reduced-motion races, EN/FR, modal
close/back/backdrop/escape and caller structure. It is included in CI.

TypeScript, focused zero-warning ESLint, existing Account/profile-action tests and
the localization contract also pass. Android native, VoiceOver/TalkBack speech,
extreme Dynamic Type and a fresh native iPhone SE run are not claimed tested.
Small viewport sizing is automated coverage. These remain broader U02/U03 release
checks, not evidence that the entire accessibility backlog is complete.

No Firebase deployment, migration, dependency change or new EAS build is required.

## Review follow-up: switching fields with the keyboard open

The scrolling body now also checks visibility when a child input receives focus.
Previously, switching fields could leave a clipped input hidden because neither
the keyboard-show event nor a layout change necessarily fires again.

The regression test changes the focused input and invokes focus alone, without
keyboard/layout events. It covers a field below the viewport, a field above it,
an already-visible field (no jump), and focus while the keyboard is hidden.
On the actual iPhone 15/iOS 17.5 account editor, switching first/last-name focus
with the software keyboard still open, first-tap Save confirmation, and
keyboard-open Cancel/discard/reopen passed. The normal two-field form fits this
device; clipped-field scrolling is automated coverage, not a claimed native
small-screen test. No profile changes were submitted in this follow-up.
