# Service category cards

Category emojis are replaced with ten consistent Ionicons outline symbols in
soft blue tiles. The card border is lighter, labels can wrap without a two-line
cutoff, and pressing a card has a visible state. Dark mode uses a darker tile and
lighter blue glyph. Each card exposes its localized name as one button; the
decorative glyph is not read separately.

Category IDs, translations, ordering, filters, registration options and routes
are unchanged. Icons are bundled through the existing dependency; no remote
images, Firebase deployment, migration or new native build is needed.

## Verification

- Actual iPhone 15/iOS 17.5: home cards render the new symbols and styling;
  tapping Home Services opens its existing provider results.
- Automated component/catalogue tests: all ten installed glyphs, unchanged IDs,
  registration options and routes, EN/FR, light/dark styling, wrapping labels,
  button names/targets, pressed state, image support and fallback.
- TypeScript, focused lint and localization checks pass.
- Native Android, dark-mode switching, extreme text sizes and screen-reader
  speech are not claimed tested; PR remains draft for broader review.
