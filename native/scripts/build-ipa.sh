#!/usr/bin/env bash
# Compila ISyMusic (shell LiveContainer) para ios-arm64 desde Linux con xtool
# y produce un IPA sin firmar. AppLoader (LiveContainer) lo firma al instalarlo
# con la identidad compartida, así que este IPA NO se firma aquí.
# Requiere: xtool con el SDK Darwin (`xtool sdk status`), Swift 6, python3, unzip, zip.
# usage: native/scripts/build-ipa.sh [salida.ipa]
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$repo/.build/xtool-ios"
out="${1:-$repo/.build/ISyMusic-unsigned.ipa}"
out="$(realpath -m "$out")"

mkdir -p "$work"
exec 9>"$work/build.lock"
flock 9

(cd "$repo" && xtool dev build -c release --ipa)

built="$repo/xtool/ISyMusic.ipa"   # xtool escribe en <repo>/xtool/
if [[ ! -f "$built" ]]; then
    echo "No se encontró $built" >&2
    exit 1
fi

# xtool deja variables $(...) sin resolver en Info.plist; se resuelven aquí,
# igual que en ISyWebKit e iSyCodeMovil.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
unzip -q "$built" -d "$tmp"
python3 -I - "$tmp/Payload/ISyMusic.app/Info.plist" <<'PY'
import plistlib, re, sys
path = sys.argv[1]
info = plistlib.load(open(path, "rb"))
values = {
    "PRODUCT_BUNDLE_IDENTIFIER": "dev.isyco.isymusic",
    "EXECUTABLE_NAME": "ISyMusic",
    "PRODUCT_NAME": "ISyMusic",
}
def resolve(v):
    if isinstance(v, str):
        return re.sub(r"\$\((\w+)\)", lambda m: values[m.group(1)], v)
    if isinstance(v, list):
        return [resolve(x) for x in v]
    if isinstance(v, dict):
        return {k: resolve(x) for k, x in v.items()}
    return v
info = resolve(info)
info["MinimumOSVersion"] = "16.0"
left = [k for k, v in info.items() if isinstance(v, str) and "$(" in v]
if left:
    sys.exit(f"variables sin resolver: {left}")
plistlib.dump(info, open(path, "wb"), fmt=plistlib.FMT_BINARY)
print("Info.plist:", info["CFBundleIdentifier"], info["CFBundleShortVersionString"])
PY

mkdir -p "$(dirname "$out")"
(cd "$tmp" && zip -qr "$out" Payload)
echo "IPA: $out"
sha256sum "$out"
