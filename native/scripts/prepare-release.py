"""Remove local Swift build paths from an unsigned xtool IPA before sharing it."""
import argparse
import hashlib
import plistlib
import re
import struct
import subprocess
import tempfile
import zipfile
from pathlib import Path


def run(*args):
    return subprocess.check_output(args, text=True)


def prepare(source, destination):
    base = "Payload/ISyMusic.app/"
    with zipfile.ZipFile(source) as original, tempfile.TemporaryDirectory() as tmp:
        info = plistlib.loads(original.read(base + "Info.plist"))
        if info["CFBundleIdentifier"] != "dev.isyco.isymusic":
            raise ValueError("Expected ISyMusic")
        name = base + info["CFBundleExecutable"]
        if set(original.namelist()) != {"Payload/", base, base + "Info.plist", name}:
            raise ValueError("Expected the unsigned xtool package without extra files")
        raw, clean = Path(tmp) / "input", Path(tmp) / "ISyMusic"
        raw.write_bytes(original.read(name))
        headers = run("llvm-objdump-18", "--macho", "--private-headers", raw)
        if "LC_CODE_SIGNATURE" in headers:
            raise ValueError("Expected an unsigned binary")
        run("llvm-strip-18", "-S", "-o", clean, raw)
        for path in re.findall(r"^\s*path (/home/.+/iphoneos) \(offset \d+\)", headers, re.M):
            run("llvm-install-name-tool-18", "-delete_rpath", path, clean)
        data = clean.read_bytes()
        if struct.unpack_from("<II", data) != (0xfeedfacf, 0x100000C) or b"/home/" in data:
            raise ValueError("Invalid arm64 binary or remaining host path")
        if run("llvm-objdump-18", "--macho", "--dylibs-used", raw).splitlines()[1:] != \
                run("llvm-objdump-18", "--macho", "--dylibs-used", clean).splitlines()[1:]:
            raise ValueError("Linked libraries changed")
        destination.mkdir(parents=True, exist_ok=True)
        out = destination / ("ISyMusic-" + info["CFBundleShortVersionString"] + "-unsigned.ipa")
        with zipfile.ZipFile(out, "x") as package:
            for entry in original.infolist():
                package.writestr(entry, data if entry.filename == name else original.read(entry))
        with zipfile.ZipFile(out) as package:
            if package.testzip() or not (package.getinfo(name).external_attr >> 16) & 0o111:
                raise ValueError("Invalid IPA or missing executable mode")
        receipt = hashlib.sha256(out.read_bytes()).hexdigest() + "  " + out.name + "\n"
        with Path(str(out) + ".sha256").open("x") as record:
            record.write(receipt)
        print(receipt, end="")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    prepare(args.source, args.destination)
