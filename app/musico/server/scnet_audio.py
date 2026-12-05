"""SCNet's fixed-size complex graph, with bounded waveform input and overlap-add."""
import numpy as np

RATE = 44100
SEGMENT = 485100
HOP = 1024
FFT = 4096
FRAMES = 476
MAX_SAMPLES = RATE * 56


def spectrum(segment):
    padded = np.pad(segment, ((0, 0), (0, (FRAMES - 1) * HOP - segment.shape[1])))
    padded = np.pad(padded, ((0, 0), (FFT // 2, FFT // 2)), mode='reflect')
    windows = np.lib.stride_tricks.sliding_window_view(padded, FFT, axis=1)[:, ::HOP]
    spectra = np.fft.rfft(windows, norm='ortho').transpose(0, 2, 1)
    return np.ascontiguousarray(np.stack((spectra.real, spectra.imag), axis=1),
                                dtype=np.float32).reshape(1, 4, FFT // 2 + 1, FRAMES)


def waveform(planes):
    z = planes[::2] + 1j * planes[1::2]
    windows = np.fft.irfft(z.transpose(0, 2, 1), norm='ortho')
    length = (FRAMES - 1) * HOP + FFT
    output = np.zeros((2, length), dtype=np.float32)
    counts = np.zeros(length, dtype=np.float32)
    for frame in range(FRAMES):
        span = slice(frame * HOP, frame * HOP + FFT)
        output[:, span] += windows[:, frame]
        counts[span] += 1
    keep = slice(FFT // 2, FFT // 2 + SEGMENT)
    return output[:, keep] / counts[keep]


def vocal_planes(mix, stems):
    # Match the browser's blend and bounded vocal-dominant gain.
    vocals = stems[3]
    backing = stems[:3].sum(axis=0)
    vpower = vocals[::2] ** 2 + vocals[1::2] ** 2
    bpower = backing[::2] ** 2 + backing[1::2] ** 2
    weight = vpower / (vpower + bpower + 1e-12)
    return (vocals + mix - backing) * (0.5 * (1 + 0.08 * np.repeat(weight, 2, axis=0)))


def direct_vocals(mix, stems):
    return stems[3]


def separate_audio(audio, session, step=0.75, select=vocal_planes, all_stems=False):
    mono = audio.mean(axis=0, dtype=np.float64)
    mean = mono.mean()
    scale = np.sqrt(np.sum((mono - mean) ** 2) / max(1, mono.size - 1)) + 1e-8
    normalized = ((audio - mean) / scale).astype(np.float32)
    stride = int(SEGMENT * step)
    border = SEGMENT - stride if mono.size > max(SEGMENT, 2 * (SEGMENT - stride)) else 0
    padded = np.pad(normalized, ((0, 0), (border, border)), mode='reflect')
    output = np.zeros((8 if all_stems else 2, padded.shape[1]), dtype=np.float32)
    weights = np.zeros(padded.shape[1], dtype=np.float32)
    fade = np.linspace(0, 1, SEGMENT // 10, dtype=np.float32)
    for start in range(0, padded.shape[1], stride):
        part = padded[:, start:start + SEGMENT]
        length = part.shape[1]
        last = start + length == padded.shape[1]
        pad_mode = 'reflect' if length > SEGMENT / 2 else 'constant'
        segment = np.pad(part, ((0, 0), (0, SEGMENT - length)), mode=pad_mode)
        mix = spectrum(segment)
        raw, = session.run(['stems_spec'], {'mix_spec': mix})
        sources = raw.reshape(4, *mix.shape[1:])
        planes = sources if all_stems else [select(mix[0], sources)]
        window = np.ones(SEGMENT, dtype=np.float32)
        if start:
            window[:fade.size] = fade
        if not last:
            window[-fade.size:] = fade[::-1]
        for index, source in enumerate(planes):
            stem = waveform(source)
            output[2 * index:2 * index + 2, start:start + length] += stem[:, :length] * window[:length]
        weights[start:start + length] += window[:length]
        if last:
            break
    keep = slice(border, border + mono.size)
    return output[:, keep] * scale / weights[keep]
