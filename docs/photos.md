# Photos

**Status:** built and tested on the emulators (2026-12-28). Not deployed, and not yet checked on a device.

## Where a photo is kept

| Photo | File (public) | Record |
| --- | --- | --- |
| Profile | `users/{uid}/avatar_….jpg` | `users.avatar`, `publicProfiles.avatar`, `providers.avatar`, in one commit |
| Cover | `providers/{uid}/cover_….jpg` | `providers.coverImage` |
| Portfolio | `providers/{uid}/portfolio_….jpg` | `portfolios/{uid}`: up to 6 photos, captions up to 200 characters |

These files are public. Private documents only go through [verification](verification-foundation.md).

## How it works

- `utils/photos.ts` opens the system picker, shrinks the photo (512, 1600 or 1280 pixels on its longest side) and converts it to JPEG.
- `profilePhotoService.ts` uploads it, saves the record, then deletes the file it replaced. If the record can't be saved, the new file is deleted.
- Portfolio photos are sent after the profile is saved. If one fails, the others are kept and only the missing ones are retried.
- `ProfilePicture` shows a person's photo, or their initials when there is none or it can't load. Use it wherever a person is shown.
- A chat stores the photo from the day it began, so chats read the current one through `useCurrentPhoto`.

## Rules

- A photo address must point to the person's own public folder.
- Only the owner can write `portfolios/{uid}`, and only if they have a provider page.
- A provider without a published service can change their name and photos, and nothing else. Before this, any update was refused, name changes included.

## Release

1. Deploy the Firestore rules **before** the app: `pnpm dlx firebase-tools@15.5.1 deploy --project lazonev1-5da5a --only firestore:rules` from `apps/mobile`. The Storage rules haven't changed.
2. Make a new build. `expo-image-manipulator` is native code, so an older development build can't run this version.
3. On an iPhone and an Android phone: change the profile photo, the cover and the portfolio, restart the app, and look at them from a second account.

## Tests

`pnpm test:photos` covers preparing, retrying and showing photos. `pnpm test:storage:emulator` also saves photos with the real services and rules.
