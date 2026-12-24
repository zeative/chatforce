#!/bin/sh
# Installs Chatforce for desktop on macOS and Linux:
#
#   curl -fsSL https://github.com/zeative/chatforce/releases/latest/download/install.sh | sh
#
# It downloads the newest release from GitHub, checks it against the release's checksums and puts it with your other apps:
# in /Applications on macOS, and for your user alone (no administrator password) on Linux. Running it again updates or
# repairs the app; your team, your environments and your sign-ins stay.
set -eu

release="${CHATFORCE_RELEASE:-https://github.com/zeative/chatforce/releases/latest/download}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
say() { printf '%s\n' "$*"; }
fail() { say "$*" >&2; exit 1; }

get() { # get <file of the release>: into $work, checked
  say "Downloading $1"
  curl -fL --progress-bar -o "$work/$1" "$release/$1" || fail "The download didn't work. Try again in a moment."
  curl -fsSL -o "$work/SHA256SUMS" "$release/SHA256SUMS" || fail "The checksums can't be downloaded."
  want="$(awk -v f="$1" '$2 == f { print $1 }' "$work/SHA256SUMS")"
  if command -v sha256sum >/dev/null; then have="$(sha256sum "$work/$1" | cut -d' ' -f1)"; else have="$(shasum -a 256 "$work/$1" | cut -d' ' -f1)"; fi
  [ -n "$want" ] && [ "$want" = "$have" ] || fail "$1 isn't the file that was released. Nothing was installed."
}

case "$(uname -s)" in
  Darwin)
    # A terminal that runs in Rosetta calls every Mac an Intel one.
    if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then app=Chatforce-mac.app.tar.gz; else app=Chatforce-mac-intel.app.tar.gz; fi
    get "$app"
    apps=/Applications
    [ -w "$apps" ] || { apps="$HOME/Applications"; mkdir -p "$apps"; }
    tar -xzf "$work/$app" -C "$work"
    osascript -e 'quit app id "app.chatforce.desktop"' >/dev/null 2>&1 || true
    rm -rf "$apps/Chatforce.app"
    mv "$work/Chatforce.app" "$apps/"
    say "Chatforce is in $apps"
    [ -n "${CHATFORCE_QUIET:-}" ] || open "$apps/Chatforce.app"
    ;;
  Linux)
    [ "$(uname -m)" = x86_64 ] || fail "There is no Chatforce for $(uname -m) yet."
    get Chatforce-linux.AppImage
    data="${XDG_DATA_HOME:-$HOME/.local/share}"
    home="$data/chatforce"
    mkdir -p "$home" "$data/applications" "$data/icons/hicolor/256x256/apps"
    chmod +x "$work/Chatforce-linux.AppImage"
    mv -f "$work/Chatforce-linux.AppImage" "$home/Chatforce.AppImage"
    curl -fsL -o "$data/icons/hicolor/256x256/apps/chatforce.png" https://raw.githubusercontent.com/zeative/chatforce/main/hq/desktop/src-tauri/icons/128x128@2x.png || true # it works without its icon
    cat > "$data/applications/chatforce.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Chatforce
Comment=Your AI agent team
Exec="$home/Chatforce.AppImage"
Icon=chatforce
StartupWMClass=chatforce
Categories=Office;Network;
EOF
    say "Chatforce is with your other apps, or start it with: $home/Chatforce.AppImage"
    ;;
  *) fail "Get Chatforce for Windows at $release/Chatforce-windows.exe" ;;
esac
