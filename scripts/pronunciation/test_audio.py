from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import lameenc

from check_audio import verify


class AudioTest(unittest.TestCase):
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
