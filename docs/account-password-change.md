# Change password

The password row in Account Information previously opened a TODO alert. It now
opens a dedicated EN/FR form for accounts with Firebase password sign-in.
Phone-only accounts keep their SMS login; opening the route directly explains
how to add email/password in Sign-in methods instead of inventing a phone password.

```text
Account Info → Change password
  → current + new + confirmation (local component state only)
  → validate matching/different values and Firebase project's password policy
  → reauthenticate existing email identity with current password
  → verify the same session is still current → Firebase updatePassword
  → clear fields → success → return to Account Info

Forgot current password? → existing recovery form, prefilled with Auth email
  → normal Firebase reset-link flow → return to Change password
```

The service never takes a target UID/email from a form and never writes a
password to Firestore, storage, routes, logs or analytics. It preserves password
spaces exactly. Session changes between async stages cancel the mutation;
service and UI duplicate guards prevent overlapping updates. Drafts survive
recoverable failures but are cleared on success, recovery entry or unmount;
switching accounts mounts a fresh keyed form. Firebase controls linked sign-in
methods and credential/token behavior; this feature does not remove a phone
credential, manually edit profile email, or claim to sign out every device.

## Verification

- Real iPhone 15/iOS 17.5: Account Info entry, labeled secure inputs, visible
  required-field errors, last-field software keyboard/Done, visibility switch,
  context-correct recovery/pre-filled email and return navigation. No reset
  email was sent and no shared account password was changed during UI checks.
- Component/service tests: EN/FR/light/dark rendering, matching/different inputs,
  exact password handling, project-policy violations, wrong credentials, network
  retry, duplicate submits, account switches between awaits, pending/success
  states, phone-only fallback and recovery draft clearing.
- Real local Auth emulator: reject wrong current password; change on the same
  UID; reject the old password; sign in with the new password and the existing
  linked phone. The emulator does not implement `getPasswordPolicy`, so only
  that lookup is substituted in the test. Production always calls Firebase's
  actual policy API; policy mapping is independently unit-tested.
- TypeScript, focused zero-warning lint, localization and existing recovery
  regression suite are required. Android native, screen-reader speech and a
  production password change/inbox round trip remain unverified; PR is draft.

No Firestore rules, Functions deployment, migration or EAS rebuild is required.
References: [Firebase account changes](https://firebase.google.com/docs/auth/web/manage-users#re-authenticate_a_user)
and [password policy](https://firebase.google.com/docs/auth/web/password-auth#recommended_set_a_password_policy).
