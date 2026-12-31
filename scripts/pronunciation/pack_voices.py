"""Assemble reviewed voice sets in stable order without host-specific metadata."""
import hashlib
import io
import json
import re
import sys
import tarfile
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile


def add(archive, name, data):
    info = tarfile.TarInfo(name)
    info.size = len(data)
    archive.addfile(info, io.BytesIO(data))


def pack(root, destination, expected):
    with NamedTemporaryFile(dir=destination.parent, delete=False) as output:
        tmp = Path(output.name)
    try:
        with tarfile.open(tmp, 'w', format=tarfile.USTAR_FORMAT) as archive:
            for version, label, column in (
                (3, 'thorsten', 1), (4, 'daniel', None),
                (5, 'daniel-greek', 1), (4, 'daniel-aramaic', 2),
            ):
                with ZipFile(root / f'{label}.zip') as source:
                    name = f'indexes/{label}.json'
                    index = source.read(name)
                    add(archive, name, index)
                    rows = json.loads(index).values()
                    if label == 'daniel-aramaic':
                        review = 'indexes/aramaic-review.json'
                        add(archive, review, source.read(review))
                    stems = {row if column is None else row[column] for row in rows}
                    for stem in sorted(stems):
                        if not re.fullmatch('[a-f0-9]{20}', stem):
                            raise ValueError(f'Invalid recording ID {stem}')
                        name = f'clips/v{version}/{stem}.mp3'
                        data = source.read(name)
                        if not hashlib.sha256(data).hexdigest().startswith(stem):
                            raise ValueError(f'Unexpected recording checksum for {name}')
                        add(archive, name, data)
        with tmp.open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != expected:
                raise ValueError('Unexpected voice archive checksum')
        tmp.replace(destination)
    finally:
        tmp.unlink(missing_ok=True)


if __name__ == '__main__':
    pack(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
