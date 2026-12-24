#!/bin/bash
# The app people have installed, with one thing changed: where it asks for updates. Signed again with a key made here.
set -euo pipefail
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
curl -fsSL -o released.apk https://github.com/zeative/chatforce/releases/download/android/Chatforce-android.apk
sha256sum released.apk
"$BT/aapt2" dump badging released.apk | grep -E "^package|^native-code"
python3 - <<'PY'
import zipfile, re
old = 'https://u.expo.dev/a7711dfa-1f93-4006-80dc-0f0750bfc30d'
new = 'http://10.0.2.2:4050/update/'.ljust(len(old), 'x')
with zipfile.ZipFile('released.apk') as a, zipfile.ZipFile('moved.apk', 'w') as b:
    n = 0
    for i in a.infolist():
        if re.match(r'META-INF/.*\.(RSA|DSA|EC|SF|MF)$', i.filename): continue
        d = a.read(i)
        if i.filename == 'AndroidManifest.xml':
            for enc in ('utf-8', 'utf-16-le'):
                n += d.count(old.encode(enc)); d = d.replace(old.encode(enc), new.encode(enc))
        o = zipfile.ZipInfo(i.filename, i.date_time); o.compress_type = i.compress_type; o.external_attr = i.external_attr
        b.writestr(o, d)
    assert n == 1, n
PY
"$BT/zipalign" -P 16 -f 4 moved.apk aligned.apk
keytool -genkeypair -keystore throwaway.jks -storepass throwaway -keypass throwaway -alias a -keyalg RSA -keysize 2048 -validity 30 -dname CN=throwaway 2>/dev/null
"$BT/apksigner" sign --ks throwaway.jks --ks-pass pass:throwaway --out app.apk aligned.apk
"$BT/apksigner" verify app.apk
"$BT/aapt2" dump xmltree --file AndroidManifest.xml app.apk | grep -A1 -iE "expo.modules.updates" | grep -oE '"[^"]*"' | paste -sd' ' | head -c 1500; echo
