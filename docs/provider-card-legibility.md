# Provider card readability and touch targets

Observed on develop's iOS home screen: small yellow-on-white ratings were hard
to read. Code inspection also showed a save button nested in the profile touch
target and a title without shrinking space next to it.

This independent UI slice changes only `ProviderListItem`, used by home/search/
category/saved lists:

- Use high-contrast rating text and a separate decorative gold star. Format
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
normal-state text contrast >= 4.5:1 and star contrast >= 3:1, title wrapping,
locale decimal formatting, zero/invalid ratings, sibling targets, and
guest/retry/loading/pending bookmark behavior. Existing saved-provider,
profile-action and localization tests, TypeScript and focused lint pass.

**Native follow-up required:** the original readability problem was observed in
iOS, but the updated card has not been visually signed off. Simulator remained
booted, while computer control repeatedly failed with `cgWindowNotFound`, even
after reopening the window/resetting the connection. Do not treat component
handler tests as real tap/scroll/screen-reader tests. Check name wrapping, profile
navigation and independent save touch behavior on iOS/Android before merging.

No Firebase deployment, migration or EAS build is required. PR remains draft.
