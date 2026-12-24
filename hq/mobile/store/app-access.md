# App access

Reviewers must be able to open every part of the app. Fill this in under *App content > Sign-in details*
([Google's page](https://support.google.com/googleplay/android-developer/answer/9859455)).

**Is any part of your app restricted?** Yes, parts are behind a sign-in. The app itself opens without one.

| Field | Value |
| --- | --- |
| Name of the instructions | `Demo, no account needed` |
| Username | `Not needed` |
| Password | `Not needed` |
| Any other instructions | the text below |

```
No account is needed. Open the app, tap "Add environment" and then "Try the demo".

The demo is a made-up company that runs inside the app: channels, direct messages, live work logs, notifications, team and settings all work without a server.

Outside the demo the app connects to a Chatforce server that the user installs themselves (open source, https://github.com/zeative/chatforce). There is no central service and we do not issue accounts.

To report an AI answer: press and hold a message from an agent, then "Report message".
```

## Before you send it

- Install the release build on a clean phone, turn on airplane mode, and go through everything the text promises.
- A reviewer may ask to see a real connection. Have a throwaway server ready with the made-up company in it
  (`hq/test/demo-home`, `hq/test/demo.sh`), https and a password used nowhere else. Give its address and password only in this
  form, as a second set of instructions. Switch it off after the review, and never point a reviewer at your own team's server.
- Google allows five sets of instructions.
