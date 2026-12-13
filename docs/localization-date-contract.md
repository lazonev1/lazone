# Localization/date contract — U04 and E04 slice

## What changed

Message-list timestamps used the phone locale even when the app language differed. The date-divider helper also identified yesterday by subtracting 24 hours from local midnight, which is not a calendar-day comparison across daylight-saving changes. Typing and own-message previews were hardcoded in English.

```text
App language → shared pure date helpers → message-list timestamps / date dividers
             → translated Typing / You previews
EN + FR JSON → CI contract check → missing keys/placeholders fail the PR
```

`utils/dateFormatting.ts` separates locale selection and calendar-date arithmetic from native localization. Existing presentation adapters retain their public function signatures and resolve the current app language when called. Invalid dates return blank text rather than “Invalid Date”; prior-year dates include the year. Calendar labels use local calendar dates, including daylight-saving boundaries. User-entered message content is not translated.

`test:localization` validates every locale namespace/leaf, nonempty string values, matching interpolation variables, malformed placeholders, actual i18next rendering and plurals, English/French date behavior, invalid inputs, prior-year labels, and spring/fall DST cases. Synthetic broken-resource cases prove the gate catches defects. CI runs it without native modules or Firebase access.

## Evidence and scope

- 676 keys per language pass parity/interpolation/runtime checks after integrating current develop.
- Actual date helper and presentation-adapter tests pass; TypeScript passes. The adapter retains one existing lazy-native-import lint warning.
- iOS and Android production JavaScript bundle exports pass; these are not native UX verification.
- **Native iOS verification — 2026-12-04:** Passed on iPhone 15 / iOS 17.5 with the existing development build. Signed into a disposable local requester, opened the provider profile, created a conversation, and sent a message through the native composer. Switched English → French → English in Preferences: own-message previews changed `You:` ↔ `Vous :`, list timestamps changed 12-hour ↔ 24-hour, and conversation labels changed `Today`/`Yesterday` ↔ `Aujourd'hui`/`Hier`. Prior-year dates displayed `June 1, 2025` ↔ `1 juin 2025`; user-written text stayed unchanged. Verified French `Écrit…` from an emulator typing fixture. Fully terminated/relaunched the app and verified retained sign-in, language, and conversation preview.
- Native testing exposed a remaining phone-locale clock inside message bubbles. Bubbles now share the app-selected clock formatter with today's list previews; older messages retain clock-only formatting. Rechecked both languages in the simulator and added invalid-date/prior-year clock tests.
- The sent message came from the real native UI; historical messages and typing status were explicitly seeded local fixtures, not separate-device typing tests. Auth, Firestore, and Storage used an isolated `demo-lazone-mobile` emulator project; remote notifications were disabled. Temporary test adapters were removed afterwards. No live data or deployed rules were modified.
- This does not finish all U04/E04 work: app-start language initialization, remaining hardcoded UI/server copy, full locale formatting, Android runtime verification, and wider journey automation remain open.
- No rules, schema, database migration, Firebase deployment, native dependency, or EAS rebuild changes are needed.
