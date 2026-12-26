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

Native iPhone 15/iOS 17.5 follow-up passed after restarting the local app:
home search accepted a query; Clear emptied it without navigation and left the
caret in the field; submitting `home` opened matching results; Filters/Hide
opened and closed the real panel with the query preserved and the expanded
accessibility state exposed. Clearing on results kept the route and updated
from two matching providers to the full provider list. No records were written.

The previous lost-window blocker is superseded for those checks. Keyboard
visibility retention, native Android, large-font and screen-reader speech still
need review; do not treat mocked handlers as those end-to-end device tests.

No Firestore changes, deployment, migration or EAS build is required.
