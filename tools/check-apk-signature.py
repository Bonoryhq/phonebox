"""Check the leaf certificate of every APK v2/v3 signer against a public SHA-256 pin.
Run Android SDK apksigner verify first; parsing alone is not signature verification.
"""
import argparse
import hashlib
import pathlib
import re
import struct
import sys

SCHEMES = {0x7109871A, 0xF05368C0, 0x1B93AD61}
MAGIC = b"APK Sig Block 42"


def lp(data, offset):
    if offset + 4 > len(data):
        raise ValueError("truncated length prefix")
    size = struct.unpack_from("<I", data, offset)[0]
    start, end = offset + 4, offset + 4 + size
    if end > len(data):
        raise ValueError("invalid length prefix")
    return data[start:end], end


def cert_fingerprints(data):
    end = data.rfind(b"PK\x05\x06", max(0, len(data) - 65557))
    if end < 0 or end + 22 > len(data):
        raise ValueError("missing ZIP end record")
    comment = struct.unpack_from("<H", data, end + 20)[0]
    if end + 22 + comment != len(data):
        raise ValueError("invalid ZIP end record")
    cd = struct.unpack_from("<I", data, end + 16)[0]
    if not 24 <= cd <= end or data[cd - 16:cd] != MAGIC:
        raise ValueError("missing modern APK signing block")
    size = struct.unpack_from("<Q", data, cd - 24)[0]
    start = cd - size - 8
    if start < 0 or size < 24 or struct.unpack_from("<Q", data, start)[0] != size:
        raise ValueError("invalid APK signing block size")
    pos, limit = start + 8, cd - 24
    fingerprints = set()
    while pos < limit:
        if pos + 12 > limit:
            raise ValueError("truncated APK signing block pair")
        n, ident = struct.unpack_from("<QI", data, pos)
        if n < 4 or pos + 8 + n > limit:
            raise ValueError("invalid APK signing block pair")
        if ident in SCHEMES:
            block = data[pos + 12:pos + 8 + n]
            signers, consumed = lp(block, 0)
            if consumed != len(block) or not signers:
                raise ValueError("invalid signer sequence")
            i = 0
            while i < len(signers):
                signer, i = lp(signers, i)
                signed_data, _ = lp(signer, 0)
                _, offset = lp(signed_data, 0)  # content digests
                certificates, _ = lp(signed_data, offset)
                leaf, _ = lp(certificates, 0)
                if not leaf:
                    raise ValueError("empty signer certificate")
                fingerprints.add(hashlib.sha256(leaf).hexdigest())
        pos += 8 + n
    if not fingerprints:
        raise ValueError("missing v2/v3 signer certificate")
    return fingerprints


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=pathlib.Path)
    parser.add_argument("pin")
    args = parser.parse_args()
    pin = args.pin.lower()
    if not re.fullmatch(r"[a-f0-9]{64}", pin):
        parser.error("expected a SHA-256 certificate pin")
    try:
        actual = cert_fingerprints(args.apk.read_bytes())
    except (OSError, ValueError, struct.error) as exc:
        print(f"APK certificate extraction failed: {exc}", file=sys.stderr)
        return 1
    if actual != {pin}:
        print("APK signer certificate mismatch; public SHA-256 prefix(es): "
              + ", ".join(sorted(x[:12] for x in actual)), file=sys.stderr)
        return 1
    print("All modern APK signer certificates match the permanent Bonory pin.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
