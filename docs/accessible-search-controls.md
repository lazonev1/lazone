# Search-control accessibility

The shared search field was identified only by its placeholder, Clear was a
20-unit icon with no explicit button name/target, and Filters did not expose
whether its panel was open. Home, provider search and message search share it.

This slice gives the field an explicit contextual search label and Clear/Filters
named 48-unit targets. Clear changes the controlled text to empty and refocuses
the input without submitting. Filters exposes the actual search-results panel
expansion state and is not rendered without a callback. Icons are decorative,
colors react to the system theme, and the existing search/filter handlers and
localized caller-specific placeholders remain unchanged.

## Evidence and outstanding checks

Component tests cover EN/FR and light/dark, input/change/submit, clear/refocus,
filter expansion/callback, targets, custom message-search label and missing
callback cases. Existing provider-search and localization tests, TypeScript and
focused lint are required.

Native iOS/Android keyboard, touch, large-font and screen-reader speech remain
unverified. Simulator control is blocked by `cgWindowNotFound` despite the
existing iPhone remaining booted and the server running; keep this PR draft.
Do not treat mocked handlers as end-to-end device tests.

No Firestore changes, deployment, migration or EAS build is required.
