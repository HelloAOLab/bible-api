"""Decode selected MP3s in one process and report their exact byte digests."""
import hashlib
import json
from pathlib import Path
import sys

import miniaudio


def check(audio, name):
    decoded = miniaudio.mp3_read_s16(audio)
    if decoded.duration < 0.1 or max(map(abs, decoded.samples)) < 300:
        raise ValueError(f"Silent or truncated clip {name}")


def verify(root, paths):
    files, errors = {}, {}
    for name in paths:
        try:
            audio = (root / name).read_bytes()
            check(audio, name)
            files[name] = hashlib.sha256(audio).hexdigest()
        except (OSError, ValueError, miniaudio.DecodeError) as exc:
            errors[name] = str(exc)
    return {"files": files, "errors": errors}


if __name__ == "__main__":
    print(json.dumps(verify(Path(sys.argv[1]), json.load(sys.stdin))))
