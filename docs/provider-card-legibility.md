# Provider card readability and touch targets

Observed on develop's iOS home screen: small yellow-on-white ratings were hard
to read. Code inspection also showed a save button nested in the profile touch
target and a title without shrinking space next to it.

This independent UI slice changes only `ProviderListItem`, used by home/search/
category/saved lists:

- Use high-contrast rating text and a separate decorative star in the original gold (#FFD700). Format
  decimals in the selected language. Zero ratings show localized “No reviews
  yet”; invalid/out-of-range values show “Rating unavailable”, never NaN/stars.
- Keep profile opening and saving as sibling controls, with a dedicated
  48-unit save target, selected/busy/disabled states and localized labels.
- Let names wrap and reserve independent space for the save action. Improve
  secondary text contrast and react to theme changes without changing fonts.
- Retain the existing auth prompt, bookmark error Retry, loading/pending guards,
  profile callback, metadata and image fallback. No new persistence or data API.

## Verification

Component tests run actual render/handlers for EN/FR and light/dark, check
normal-state text contrast >= 4.5:1 and original decorative star color, title wrapping,
locale decimal formatting, zero/invalid ratings, sibling targets, and
guest/retry/loading/pending bookmark behavior. Existing saved-provider,
profile-action and localization tests, TypeScript and focused lint pass.

**Native iOS follow-up passed:** after reconnecting and restarting the local app,
the actual iPhone 15/iOS 17.5 home list displayed readable numeric ratings and
separate gold stars with wrapping names/descriptions. Saving Abdoul Maiga kept
the home list open, showed pending/selected state, and finished successfully.
Removing that temporary bookmark restored the original state. Tapping the
profile area opened the correct profile; Back returned to the same home list.
These two bookmark writes used the signed-in shared development account; no
provider data, bookings or messages were changed.

The earlier lost-window blocker is superseded for those iOS checks. Android,
extreme text sizes, dark-mode native switching and screen-reader speech still
need review; component tests do not constitute those native checks.

No Firebase deployment, migration or EAS build is required. PR remains draft.
