# Publishing checklist

For a new app in a new account. Checked against Google's pages on 22 December 2026; they change, so open the link before you act.

## 1. In the app, before the first upload

- [ ] **Report an AI answer.** Google: "Apps that generate content using AI must contain in-app user reporting or flagging
      features that allow users to report or flag offensive content to developers without needing to exit the app."
      ([AI-Generated Content](https://support.google.com/googleplay/android-developer/answer/13985936),
      [who it covers](https://support.google.com/googleplay/android-developer/answer/14094294)). The screen is on the Android
      board ("Report message"). It needs an address of yours that receives reports: a mail link won't do, because it leaves the app.
- [ ] **A privacy policy inside the app**, as well as in Play Console
      ([User Data](https://support.google.com/googleplay/android-developer/answer/10144311)). A row on You that opens the page.
- [ ] **Target API 36 or higher.** Required for new apps since 31 August 2026
      ([target API level](https://support.google.com/googleplay/android-developer/answer/11926878)). React Native 0.88 and Expo 58
      default to 36.
- [ ] **Drop the permissions the app doesn't use.** Libraries add them by default:

      | Plugin | Setting | Why |
      | --- | --- | --- |
      | `expo-audio` | `"enableBackgroundPlayback": false` | Otherwise it adds a media foreground service, and Google wants a declaration with a video for that ([foreground services](https://support.google.com/googleplay/android-developer/answer/13392821)) |
      | `expo-audio` | `"recordAudioAndroid": false` | Only if voice typing isn't in the build |
      | `expo-camera` | `"recordAudioAndroid": false` | The scanner needs no sound |
      | `expo-image-picker` | `"microphonePermission": false` | Picking photos needs no sound. This *blocks* `RECORD_AUDIO` for the whole app, so skip it if voice typing is in the build |

      `expo-image-picker` uses Android's photo picker, so `READ_MEDIA_IMAGES` and its declaration aren't needed
      ([photo permissions](https://support.google.com/googleplay/android-developer/answer/9888170)). Make sure it isn't in the
      final manifest.
- [ ] The demo works in airplane mode, in every tab (`app-access.md`).
- [ ] Real screenshots in place of the drawn ones (`README.md`).

## 2. The account

- [ ] **Choose personal or organization**
      ([account types](https://support.google.com/googleplay/android-developer/answer/13634885)). An organization needs a D-U-N-S
      number: free from Dun & Bradstreet, up to 28 days, but no 12 testers. A personal account is quicker to open and slower to
      publish from.
- [ ] Pay the one-time registration fee and verify your identity. Know what becomes public
      ([contact information](https://support.google.com/googleplay/android-developer/answer/10840893)): the developer name and
      email always, more for organizations and for anyone who sells.
- [ ] Personal account: confirm that you have a real, unrooted phone with Android 10 or later, in the Play Console app
      ([device verification](https://support.google.com/googleplay/android-developer/answer/14316361)).
- [ ] **Register the package name.** `app.chatforce.mobile` can never change after the first release. Since 30 September 2026
      apps from unregistered developers can't be installed *from participating stores* in Brazil, Indonesia, Singapore and
      Thailand. An APK installed directly isn't affected yet; Google plans to extend this to all apps worldwide in 2027
      ([developer verification](https://developer.android.com/developer-verification),
      [FAQ](https://developer.android.com/developer-verification/guides/faq)). Play registers most apps by itself; look for the
      notice in Play Console.
- [ ] If you also publish the APK on GitHub or F-Droid, register that signing key too
      ([open-source repositories](https://developer.android.com/developer-verification/guides/open-source-app-registration)).

## 3. The app in Play Console

- [ ] Create the app: name, English (United States), app, free. A free app can never become a paid one.
- [ ] Turn on [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756) and keep the upload key
      somewhere safe.
- [ ] Put `docs/privacy.md` online with its blanks filled in: a public page, no PDF, no sign-in, the same everywhere.
- [ ] Store listing: `listing.md` and `graphics/`.
- [ ] App content: privacy policy, ads (none), sign-in details (`app-access.md`), content rating and target audience
      (`content-rating.md`), data safety (`data-safety.md`), government, financial and health (none).
- [ ] **Account deletion:** doesn't apply while the app can't create an account
      ([the rule](https://support.google.com/googleplay/android-developer/answer/13327111)). The questions in the Data safety form
      still need an answer.
- [ ] Countries: decide where. The app has only English.

## 4. Testing, for a personal account opened after 13 November 2023

- [ ] Internal test first, to catch what breaks. No minimum, live in seconds.
- [ ] **Closed test with at least 12 testers who stay opted in for 14 days in a row**
      ([testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)). Someone who leaves and
      comes back starts again, so ask 15 to 20 people. They can use the demo.
- [ ] Keep what they said and what you changed: Google asks about it.
- [ ] Apply for production on the Dashboard. Google usually answers within 7 days.

## 5. Release

- [ ] Upload the signed app bundle, paste "What's new", start with a part of your users.
- [ ] Watch *Android vitals* and the pre-launch report for crashes and accessibility findings.
- [ ] Answer reports of AI answers, and write down what you did about them.
- [ ] Each year: raise the target API level before 31 August, and go through the Data safety form again.
