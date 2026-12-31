from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import tarfile
import unittest
from zipfile import ZipFile

from pack_voices import pack

import lameenc

from check_audio import verify


class AudioTest(unittest.TestCase):
    def test_voice_archive_verifies_selected_clips_before_replacing_cache(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            destination = root / 'voices.tar'
            destination.write_bytes(b'previous')
            sources = [(3, 'thorsten'), (4, 'daniel'), (5, 'daniel-greek'), (4, 'daniel-aramaic')]
            for version, name in sources:
                audio = name.encode()
                stem = hashlib.sha256(audio).hexdigest()[:20]
                row = stem if name == 'daniel' else ['lemma', stem]
                if name == 'daniel-aramaic':
                    row = ['lemma', 'reading', stem]
                with ZipFile(root / f'{name}.zip', 'w') as source:
                    source.writestr(f'indexes/{name}.json', json.dumps({'A': row, 'B': row}))
                    if name == 'daniel-aramaic':
                        source.writestr('indexes/aramaic-review.json', '{}')
                    source.writestr(f'clips/v{version}/{stem}.mp3', audio)
                    source.writestr('unselected.mp3', b'ignore')

            with self.assertRaisesRegex(ValueError, 'archive checksum'):
                pack(root, destination, 'wrong')
            self.assertEqual(destination.read_bytes(), b'previous')
            with tarfile.open(root / 'expected.tar', 'w', format=tarfile.USTAR_FORMAT) as archive:
                for version, name in sources:
                    with ZipFile(root / f'{name}.zip') as source:
                        for key in source.namelist()[:-1]:
                            info = tarfile.TarInfo(key)
                            info.size = source.getinfo(key).file_size
                            with source.open(key) as data:
                                archive.addfile(info, data)
            expected = (root / 'expected.tar').read_bytes()
            pack(root, destination, hashlib.sha256(expected).hexdigest())
            self.assertEqual(destination.read_bytes(), expected)

    def test_rejects_missing_undecodable_and_silent_mp3s(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'invalid.mp3').write_bytes(b'not audio')
            encoder = lameenc.Encoder()
            encoder.set_in_sample_rate(16000)
            encoder.set_channels(1)
            encoder.silence()
            (root / 'silent.mp3').write_bytes(encoder.encode(bytes(32000)) + encoder.flush())
            files = ['missing.mp3', 'invalid.mp3', 'silent.mp3']
            result = verify(root, files)
            self.assertEqual(result['files'], {})
            self.assertEqual(set(result['errors']), set(files))
            self.assertIn('Silent', result['errors']['silent.mp3'])


if __name__ == '__main__':
    unittest.main()
