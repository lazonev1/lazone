# Human-readable provider categories

The actual iOS walkthrough showed technical category IDs (`home`, `tech`)
directly under provider names. Those are database identifiers, not display copy.

```text
Before: Firestore profession "home" → provider view model "home" → UI "home"
After:  same stored value/view model → existing localized category catalogue
                                    → "Home Services" / "Services à domicile"
```

Both visitor profiles and owner previews use one small render-time helper.
Known IDs use the existing category translation, with a category-name fallback
when profession is absent. Custom professional titles are preserved, not
silently translated or replaced. Missing/malformed legacy values cannot cause
the new helper to crash. No stored IDs, registration, filtering, booking,
messaging, images or permissions change. No migration/deployment/build needed.

## Evidence

- Actual iPhone 15/iOS 17.5: search `home`, open Meiji Monkeke, see **Home
  Services**, then Back restores the same search and results. No writes.
- All ten IDs in EN/FR, uppercase/whitespace, custom titles, malformed legacy
  values, fallback, runtime locale changes and both callers have regression
  coverage. Existing profile-action/localization tests, TypeScript and focused
  helper/test lint pass.
- French native switching, owner-preview native navigation, Android and
  screen-reader speech are not claimed tested; PR remains draft.
- The initially blank header image finished loading during this walkthrough;
  this PR does not claim to fix a permanent cover-layout defect.
