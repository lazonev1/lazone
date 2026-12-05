# Accessible shared button defaults — U01/U02 slice

## Problem

The shared `@lazone/ui` button rendered white normal-size text on orange and light green surfaces, below the 4.5:1 normal-text contrast threshold. Small buttons had no minimum target, disabled state used opacity blending, and controls had no explicit accessible role/name/state. The button also requested an OpenSans font that the root app does not load.

## Change

`packages/ui/src/buttonTokens.ts` defines tested text/surface pairs. Primary blue is unchanged; secondary remains orange with dark text; success remains green with a darker surface and white text. Disabled controls use an opaque neutral pair instead of blending unpredictably into their parent surface.

| Default variant | Text contrast |
| --- | --- |
| Primary | 7.11:1 |
| Secondary | 8.05:1 |
| Success | 5.40:1 |
| Disabled | 6.15:1 |

`Button.tsx` applies 48-unit minimum targets, flexible wrapping text and the system font, accessible names/hints and disabled/busy state. An optional `loading` state shows a spinner and prevents activation. Existing labels, variants, handlers, and size props remain supported. Custom color/size overrides remain the caller's responsibility; this is not a claim that every screen passes accessibility review.

## Verification

`test:buttons` loads the actual tokens/component with mocked native primitives. It calculates WCAG relative luminance/contrast without rounding the pass threshold, tests all nine variant/size combinations, flexible label structure, disabled/loading handler protection, custom accessibility props, and inactive color precedence. CI runs the test. TypeScript and focused package lint pass.

iOS and Android production JavaScript exports also pass; these do not substitute for device layout/accessibility checks.

The contrast baseline is [WCAG normal-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). The 48-unit target is the project's conservative cross-platform design choice, not a claim that WCAG's web minimum is 48; see [target-size guidance](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).

### Native iOS verification — 2026-12-04

Tested the actual shared component in the existing development build on iPhone 15 / iOS 17.5:

- Requester: shared login-prompt action → sign in → provider profile → Book Now → select service and enter checklist → Submit Request → success → View Booking Details → Edit Booking → Cancel. Observed both form actions become explicitly disabled during submission. The saved booking retained its service, 2,500 CFA price, and checklist.
- Provider: signed into the other local account → Business → incoming booking → green Accept Booking. The screen changed to Booking Accepted / Start Service; emulator readback independently confirmed persisted status `confirmed`.
- Inspected blue/white primary, orange/dark secondary, green/white success, and neutral disabled states in their real screens. Native accessibility inspection exposed the shared controls as named buttons and submission controls as disabled.
- Increased preferred text size six steps through Simulator Features while the success screen was open. This exposed a real defect: native text grew without remeasuring its surrounding label content. `Button` now observes `fontScale` and remounts only its content on a scale change, keeping the accessible touch target stable. Rechecked enlarged success buttons: labels wrapped fully, controls grew, View Booking Details remained actionable, and buttons resized back after restoring all six steps. Added component assertions for the remeasurement key and stable target.
- Auth/Firestore/Storage used disposable `demo-lazone-mobile` emulators with remote notifications disabled. All booking writes came from native UI; no live data or rules were changed. Temporary emulator adapters were removed after testing.

This is not app-wide accessibility sign-off. Extreme text sizes also exposed surrounding headings/body text that retain stale layout until reopening a screen, plus cramped side-by-side action layouts; track their responsive typography/stacking under U02/U03. Optional loading-spinner behavior and every variant/size combination have automated component coverage, not separate native demonstrations. VoiceOver speech/focus journeys, TalkBack, Android runtime, and dark-theme validation remain open. No Firebase deployment, migration, native dependency, or EAS rebuild is required.
