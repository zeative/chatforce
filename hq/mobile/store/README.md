# Google Play kit

| File | For |
| --- | --- |
| `checklist.md` | What to do, in order. Start here |
| `listing.md` | Name, descriptions, what's new, category, contact, alternative texts |
| `data-safety.md` | The Data safety form, answer by answer |
| `content-rating.md` | The rating questionnaire and the smaller declarations |
| `app-access.md` | How a reviewer gets in |
| `graphics/` | Icon, feature graphic, screenshots |
| `render.mjs` | Draws `graphics/` and the Android images in `../assets/images/` |

The privacy policy is in `docs/privacy.md` at the root of the repository.

## Replace the screenshots before you publish

**The screenshots in `graphics/` are drawn from the design board (`hq/design/android/index.html`), not taken from the app.**
Google wants them to show the real thing. Compare each one with the release build, and replace every one that differs:

1. Install the release build, tap **Try the demo**, and open the screen.
2. Take the screenshot. Phones: 9:16, for example an emulator at 1080 × 1920. Tablets: 16:9, for example 2560 × 1440.
3. Save it as `captures/<same name>.png`, for example `captures/phone-1-home.png`.
4. Run the script. It puts your capture under the same heading, and leaves tablet captures as they are.

Take them in the demo, never on your own server: they are public, and must not show anyone's name, projects or keys.

## Run the script

From the root of the repository, with Docker:

```sh
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/w -w /w mcr.microsoft.com/playwright:v1.63.0-noble sh -c \
  'npm i --prefix /tmp/p playwright@1.63.0 >/dev/null && NODE_PATH=/tmp/p/node_modules node hq/mobile/store/render.mjs'
```

Add `icons`, `play` or `shots` at the end for one part. `check <folder>` writes `icon-check.png`: the launcher icon in a circle, a
squircle and the other shapes, in two themes and in small, with the safe zone drawn over it. Look at it before you accept a new icon.

## Sizes

| Image | Size | Google's rule |
| --- | --- | --- |
| `icon-512.png` | 512 × 512, 32-bit | Full square, no shadow; Play rounds it |
| `feature-1024x500.png` | 1024 × 500, no alpha | Not white, black or dark grey; no devices; the main thing near the middle |
| `phone-*.png` | 1080 × 1920, no alpha | 2 to 8, 9:16. At least 4 of 1080 × 1920 to be picked for recommendations |
| `tablet-*.png` | 2560 × 1440, no alpha | At least 4, 16:9, each side 1080 to 7680, no added words |
| `android-icon-foreground.png`, `android-icon-monochrome.png` | 1024 × 1024 | 108 dp layers, the mark inside the 66 dp circle |
| `splash-mark.png` | 1024 × 1024 | Android 12 cuts a splash icon to a circle of 192 dp |
| `notification-icon.png` | 96 × 96 | White on clear |

Rules: [preview assets](https://support.google.com/googleplay/android-developer/answer/9866151),
[adaptive icons](https://developer.android.com/develop/ui/views/launch/icon_design_adaptive),
[splash screens](https://developer.android.com/develop/ui/views/launch/splash-screen).

`splash-mark.png` is the still splash of both phones. Android 12 and later play `assets/splash-android.xml` in its place, the
same mark typing, and the app's own opening (`src/components/opening.tsx`) goes on from either. All three draw the mark 120 wide
in the middle of the screen: change one, change them all. `splash-icon.png` is the rounded tile on the iPhone's sign-in.

The faces are [Open Peeps](https://www.openpeeps.com/) by Pablo Stanley (CC0), the type is DM Sans (OFL).
