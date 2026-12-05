"""Compare native Musico presets on alphabetically selected MUSDB18 test previews."""
import argparse
from pathlib import Path
import subprocess
import sys
import tempfile
from time import perf_counter
from zipfile import ZipFile

import numpy as np
import onnxruntime as ort

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'server'))
from native_vocal_infer import session_options
from scnet_audio import direct_vocals, separate_audio, vocal_planes


def decode(path, stream):
    pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-map',
                                   f'0:a:{stream}', '-ac', '2', '-ar', '44100', '-f', 'f32le', '-'])
    return np.frombuffer(pcm, dtype='<f4').reshape(-1, 2).T.copy()


def score(reference, estimate):
    energy = np.sum(reference ** 2)
    error = np.sum((reference - estimate) ** 2)
    if energy == 0:
        return np.nan
    return 10 * np.log10(energy / error) if error else np.inf


def metrics(vocals, backing, mix, stem):
    vocals, backing, mix, stem = (x.astype(np.float64) for x in (vocals, backing, mix, stem))
    error = mix - stem - backing
    # Local projection avoids hiding vocal leakage when its phase changes between words.
    projected_energy = 0
    voice_energy = 0
    for start in range(0, vocals.shape[1], 11025):
        region = slice(start, start + 11025)
        v = vocals[:, region].ravel()
        a = backing[:, region].ravel()
        voice = v - a * (v @ a) / max(1e-20, a @ a)
        power = voice @ voice
        if power > 1e-12:
            projected_energy += (voice @ error[:, region].ravel()) ** 2 / power
            voice_energy += power
    leak = 10 * np.log10(max(1e-20, projected_energy) / voice_energy) if voice_energy else np.nan
    return score(vocals, stem), score(backing, mix - stem), leak


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('models', type=Path)
    parser.add_argument('--count', type=int, default=4)
    parser.add_argument('--mixer', action='store_true',
                        help='score the four direct mixer stems for Balanced SCNet and SCNet Large')
    parser.add_argument('--write-mixture', type=Path,
                        help='also write the concatenated input as a float WAV for a Musico timing run')
    args = parser.parse_args()
    if args.count < 1:
        parser.error('--count must be positive')
    with ZipFile(args.archive) as archive, tempfile.TemporaryDirectory() as directory:
        names = sorted(n for n in archive.namelist() if n.startswith('test/') and n.endswith('.stem.mp4'))
        if not names:
            parser.error('archive contains no MUSDB18 test previews')
        samples = []
        for name in names[:args.count]:
            path = Path(directory) / 'preview.mp4'
            path.write_bytes(archive.read(name))
            samples.append((Path(name).name.removesuffix('.stem.mp4'), decode(path, 0),
                            [decode(path, i) for i in (1, 2, 3, 4)]))
    if args.write_mixture:
        pcm = np.concatenate([sample[1] for sample in samples], axis=1)
        subprocess.run(['ffmpeg', '-v', 'error', '-n', '-f', 'f32le', '-ar', '44100', '-ac', '2',
                        '-i', 'pipe:0', '-c:a', 'pcm_f32le', str(args.write_mixture)],
                       input=pcm.T.astype('<f4', copy=False).tobytes(), check=True)
    columns = 'drums SDR | bass SDR | other SDR | vocals SDR' if args.mixer else 'vocal SDR | backing SDR | projected vocal dB'
    print(f'model | track | seconds | {columns}', flush=True)
    for model, filename, step, select in [
        ('Original SCNet', 'scnet.int8.onnx', 0.5, direct_vocals),
        ('Balanced', 'scnet.int8.onnx', 0.75, vocal_planes),
        ('High quality', 'scnet-large.int8.onnx', 0.75, direct_vocals),
    ]:
        if args.mixer and model == 'Original SCNet':
            continue
        model_key = 'studio-audio' if filename == 'scnet-large.int8.onnx' else 'quality-audio'
        options = session_options(ort, model_key, 'cpu')
        session = ort.InferenceSession(str(args.models / filename), sess_options=options,
                                       providers=['CPUExecutionProvider'])
        for name, mix, sources in samples:
            start = perf_counter()
            result = separate_audio(mix, session, step, select, all_stems=args.mixer)
            elapsed = perf_counter() - start
            if args.mixer:
                estimates = result.reshape(4, 2, mix.shape[1])
                scores = [score(ref.astype(np.float64), est.astype(np.float64)) for ref, est in zip(sources, estimates)]
            else:
                scores = metrics(sources[3], sum(sources[:3]), mix, result)
            values = ' | '.join(f'{value:.2f}' for value in scores)
            print(f'{model} | {name} | {elapsed:.2f} | {values}', flush=True)
        del session


if __name__ == '__main__':
    main()
