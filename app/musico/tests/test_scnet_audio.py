"""Waveform and model layout regressions, runnable with Python and NumPy."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
from scnet_audio import SEGMENT, direct_vocals, separate_audio


class IdentityVocals:
    def run(self, names, feeds):
        mix = feeds['mix_spec']
        output = np.zeros((1, 16, 2049, 476), dtype=np.float32)
        output[:, 12:] = mix
        return [output]


class ScnetAudioTest(unittest.TestCase):
    def test_stereo_window_boundaries_and_tail(self):
        rng = np.random.default_rng(22)
        for length in [1, 12345, SEGMENT + 137]:
            with self.subTest(length=length):
                audio = rng.uniform(-1, 1, (2, length)).astype(np.float32)
                voice = separate_audio(audio, IdentityVocals(), select=direct_vocals)
                expected = audio - audio.mean(dtype=np.float64)
                np.testing.assert_allclose(voice, expected, atol=1e-5)

    def test_four_stereo_sources_from_one_model_call(self):
        class FourSources:
            calls = 0

            def run(self, names, feeds):
                self.calls += 1
                return [np.concatenate([feeds['mix_spec'] * gain for gain in (1, 2, 3, 4)], axis=1)]

        session = FourSources()
        audio = np.random.default_rng(24).uniform(-1, 1, (2, 12345)).astype(np.float32)
        stems = separate_audio(audio, session, all_stems=True)
        expected = audio - audio.mean(dtype=np.float64)
        self.assertEqual(session.calls, 1)
        self.assertEqual(stems.shape, (8, audio.shape[1]))
        for index in range(4):
            np.testing.assert_allclose(stems[2 * index:2 * index + 2], expected * (index + 1), atol=1e-5)

    def test_silent_clip(self):
        audio = np.zeros((2, 100), dtype=np.float32)
        np.testing.assert_array_equal(separate_audio(audio, IdentityVocals()), audio)


if __name__ == '__main__':
    unittest.main()
