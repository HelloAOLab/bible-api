"""Render explicit phonemes in one offline eSpeak NG session."""
import ctypes as c
import json
import sys
from pathlib import Path

import espeakng_loader
import lameenc
from check_audio import check

lib = c.CDLL(espeakng_loader.get_library_path())
lib.espeak_Info.restype = c.c_char_p
if lib.espeak_Info(None) != b"1.52.0":
    raise RuntimeError("Expected eSpeak NG 1.52.0")
# Synchronous output, with a callback instead of an audio device.
rate = lib.espeak_Initialize(2, 0, str(espeakng_loader.get_data_path()).encode(), 0x8000)
if rate <= 0:
    raise RuntimeError("Could not initialize eSpeak NG")
pcm = bytearray()


@c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_int, c.c_void_p)
def collect(data, count, events):
    if data:
        pcm.extend(c.string_at(data, count * 2))
    return 0


lib.espeak_SetSynthCallback(collect)


def render(voice, phonemes):
    pcm.clear()
    if lib.espeak_SetVoiceByName(voice.encode()):
        raise ValueError(f"Unknown voice {voice}")
    speed, pitch = (115, 45) if voice == "grc" else (125, 50)
    lib.espeak_SetParameter(1, speed, 0)
    lib.espeak_SetParameter(3, pitch, 0)
    text = f"[[{phonemes}]]".encode("ascii")
    # UTF-8 with bracketed eSpeak phonemes enabled.
    if lib.espeak_Synth(text, len(text) + 1, 0, 1, 0, 0x101, None, None):
        raise ValueError(f"Failed to render {phonemes}")
    encoder = lameenc.Encoder()
    encoder.set_channels(1)
    encoder.set_in_sample_rate(rate)
    encoder.set_bit_rate(64)
    encoder.silence()
    return bytes(encoder.encode(bytes(pcm)) + encoder.flush())


directory = Path(sys.argv[1])
directory.mkdir(parents=True, exist_ok=True)
jobs = json.load(sys.stdin)
# eSpeak carries state between words. Preserve full batch order when repairing
# even one missing clip. Isolated pilot renders are for listening only.
synthesize = any(not (directory / f"{name}.mp3").exists() for name in jobs)
for name, (voice, phonemes) in jobs.items():
    path = directory / f"{name}.mp3"
    audio = render(voice, phonemes) if synthesize else None
    if path.exists():
        check(path.read_bytes(), name)
        continue
    check(audio, name)
    with path.open("xb") as output:
        output.write(audio)
