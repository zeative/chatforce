#!/bin/bash
# Everything on the phone. A flow that fails leaves its picture and the next one goes on from a fresh start of the app.
set -u
R="$(pwd)"; O=$R/out; S=$O/shots; mkdir -p "$S"; PKG=app.chatforce.mobile; D=/data/data/$PKG
sum() { echo "$*" | tee -a "$O/summary.txt"; }
flow() {
  local t=$SECONDS ok=0; rm -rf ~/.maestro/tests
  (cd "$S" && timeout 420 maestro test "$R/.phone/flows/$1.yaml" > "$O/$1.log" 2>&1) && ok=1
  if [ $ok = 1 ]; then sum "ok   $1 ($((SECONDS-t)) s)"
  else sum "FAIL $1 ($((SECONDS-t)) s): $(grep -aE "FAILED|rror:" "$O/$1.log" | head -3 | tr '\n' ' ' | cut -c1-300)"; adb exec-out screencap -p > "$S/FAIL-$1.png"; timeout 60 maestro hierarchy > "$O/$1.tree.txt" 2>/dev/null; adb shell dumpsys activity activities | grep -E "ResumedActivity|Hist|Task\{" | head -20 > "$O/$1.top.txt"; fi
  # Wherever this version of Maestro puts them.
  find ~/.maestro/tests \( -name '*.png' -o -name '*.mp4' \) ! -name 'screenshot-*' -exec cp -n {} "$S/" \;
  find ~/.maestro/tests -name maestro.log -exec cp {} "$O/$1.maestro.log" \;
}
now() { echo "$1" > .phone/current; }
stop() { adb shell am force-stop $PKG; }
kept() { # what the app keeps, as text
  rm -rf /tmp/k; mkdir /tmp/k; for x in RKStorage RKStorage-journal RKStorage-wal RKStorage-shm; do adb exec-out "cat $D/databases/$x 2>/dev/null" > /tmp/k/$x; [ -s /tmp/k/$x ] || rm /tmp/k/$x; done
  sqlite3 -separator $'\t' /tmp/k/RKStorage 'select key, value from catalystLocalStorage' > "$O/kept-$1.txt"
  adb shell "grep -oE 'name=\"[^\"]*\"' $D/shared_prefs/SecureStore.xml" > "$O/keystore-$1.txt" 2>&1; }
clear_app() { stop; adb shell "rm -f $D/databases/RKStorage* $D/shared_prefs/SecureStore.xml"; }
link() { stop; adb shell "am start -W -a android.intent.action.VIEW -d '$1' $PKG" > /dev/null; }
serve() { bash .phone/servers.sh "$@"; }

now none; bun .phone/updates.mjs > /dev/null 2>&1 &
serve make one 4030 --v2 "Kite Labs" "$R"; serve make two 4031 --empty "Harbor" "$R"; serve make old 4032 --v2 "Kite Labs" "$R/old-tree"
curl -s localhost:4030/api/meta; curl -s localhost:4031/api/meta; echo
adb root; sleep 3; adb wait-for-device
adb shell settings put global hide_error_dialogs 1
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell settings put system screen_off_timeout 1800000
adb install -r app.apk; sleep 20
adb logcat -c; adb logcat -v time ReactNativeJS:V ReactNative:W AndroidRuntime:E dev.expo.updates:V expo.modules.updates:V '*:S' > "$O/logcat.txt" 2>&1 &

if [ "$PART" = update ]; then
flow 10-old-sign-in
flow 11-old-read
now old; flow 12-old-newest
stop; kept before
now new; flow 20-update
stop; kept after
python3 .phone/same.py "$O/kept-before.txt" "$O/kept-after.txt" 2>&1 | tee "$O/same.txt"; sum "kept: $(grep -c '^ok' "$O/same.txt") ok, $(grep -c '^FAIL' "$O/same.txt") changed; keystore $(tr '\n' ' ' < "$O/keystore-after.txt")"
flow 21-updated-again
flow 30-ask
flow 31-question
flow 32-piece
flow 33-draft
flow 34-manager
flow 35-back
flow 40-second
flow 41-reopen
flow 42-edit
serve stop two; flow 43-other-offline; serve start two 4031 Harbor "$R"
stop; adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; sleep 12
serve stop one; flow 44-offline; serve start one 4030 "Kite Labs" "$R"; flow 45-online
serve forget one; serve start one 4030 "Kite Labs" "$R"; flow 46-signed-out
flow 47-remove
stop; kept end
elif [ "$PART" = rest ]; then
# The new JavaScript first, then nothing set up.
now new; adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; sleep 45
clear_app; flow 60-fresh
flow 50-around
adb shell wm user-rotation lock 1; sleep 2; flow 51-turned; adb shell wm user-rotation lock 0; sleep 2
adb shell settings put system font_scale 1.3; flow 52-large-type; adb shell settings put system font_scale 1.0
adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton; sleep 3; flow 53-three-buttons; adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.gestural; sleep 3
clear_app; link "chatforce://pair?u=http%3A%2F%2F10.0.2.2%3A4030&c=$(serve code 4030)"; flow 61-link
clear_app; flow 62-demo
clear_app; link "chatforce://channel/kite-store"; flow 63-link-without
clear_app; flow 64-older-server
flow 70-first-install
else # another Android: the parts that differ from one to the next
now new; adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; sleep 45
clear_app; flow 60-fresh
flow 35-back
flow 30-ask
flow 31-question
flow 32-piece
flow 33-draft
flow 50-around
fi

grep -aE "AndroidRuntime|E/ReactNative|FATAL|(E|W)/ReactNativeJS" "$O/logcat.txt" | cut -c1-300 | sort | uniq -c | sort -rn | head -40 > "$O/errors.txt"; sum "script errors: $(wc -l < "$O/errors.txt") kinds"
cp /tmp/cf-*/server.log "$O/" 2>/dev/null
cd "$S"; for f in *.mp4; do [ -f "$f" ] && mkdir -p "$O/film-${f%.mp4}" && ffmpeg -loglevel error -i "$f" -vf "mpdecimate=hi=4000:lo=2000:frac=0.02,scale=270:-1" -vsync vfr "$O/film-${f%.mp4}/%03d.png"; done
for f in [0-9a-e]*.png FAIL*.png; do [ -f "$f" ] && convert "$f" -resize 400x "/tmp/s-$f"; done
mkdir -p "$O/sheets"; (cd /tmp && montage $(ls s-*.png) -tile 6x2 -geometry +10+10 -background '#666' -label '%t' "$O/sheets/%02d.png")
for d in "$O"/film-*; do [ -d "$d" ] && montage $(ls "$d"/*.png | head -48) -tile 12x4 -geometry 150x+4+4 -background '#666' "$O/sheets/$(basename "$d").png"; done
cat "$O/summary.txt"
! grep -q ^FAIL "$O/summary.txt"
