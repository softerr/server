#!/usr/bin/env python3
"""Run one bounded Musico vocal model inference with native ONNX Runtime."""

import os
import sys


def session_options(ort, model, device):
    options = ort.SessionOptions()
    if model == 'studio-audio' and device == 'cpu':
        # Each request runs one window. Release intermediate tensors at their
        # last consumer instead of retaining them for reuse by later layers.
        options.enable_cpu_mem_arena = False
        options.enable_mem_pattern = False
        options.enable_mem_reuse = False
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return options


def main():
    root, model, frame_text, input_path, output_path = sys.argv[1:6]
    device = sys.argv[6] if len(sys.argv) > 6 else 'cpu'
    output_mode = sys.argv[7] if len(sys.argv) > 7 else 'vocals'
    sys.path.insert(0, os.path.join(root, 'python'))
    import numpy as np
    import onnxruntime as ort

    from scnet_audio import MAX_SAMPLES, SEGMENT, direct_vocals, separate_audio, vocal_planes

    frames = int(frame_text)
    audio = model in ('quality-audio', 'studio-audio')
    if output_mode not in ('vocals', 'mixer') or (output_mode == 'mixer' and not audio):
        raise ValueError('Invalid output selection')
    if model == 'studio-audio' and 1 <= frames <= SEGMENT:
        channels, filename = 2, 'scnet-large.int8.onnx'
    elif model == 'quality-audio' and 1 <= frames <= MAX_SAMPLES:
        channels, filename = 2, 'scnet.int8.onnx'
    elif model == 'fast' and 1 <= frames <= 1600:
        channels, output_channels, input_name, output_name, filename = (
            2, 2, 'mag', 'estimate', 'umxhq-vocals.onnx')
    elif model == 'quality' and frames == 476:
        channels, output_channels, input_name, output_name, filename = (
            4, 16, 'mix_spec', 'stems_spec', 'scnet.int8.onnx')
    else:
        raise ValueError('Invalid vocal model or input shape')

    expected = channels * frames if audio else channels * 2049 * frames
    data = np.fromfile(input_path, dtype='<f4')
    if data.size != expected or not np.isfinite(data).all():
        raise ValueError('Invalid vocal model input')
    options = session_options(ort, model, device)
    provider = 'CUDAExecutionProvider' if device == 'gpu' else 'CPUExecutionProvider'
    if provider not in ort.get_available_providers():
        raise ValueError(f'{provider} is unavailable')
    session = ort.InferenceSession(os.path.join(root, 'models', filename),
                                   sess_options=options, providers=[provider])
    if provider not in session.get_providers():
        raise ValueError(f'{provider} failed to initialize')
    session.disable_fallback()
    if audio:
        signal = data.reshape(2, frames)
        select = direct_vocals if model == 'studio-audio' else vocal_planes
        result = separate_audio(signal, session, select=select, all_stems=output_mode == 'mixer')
        result = result.astype('<f4', copy=False)
        if not np.isfinite(result).all():
            raise ValueError('Invalid SCNet waveform output')
        result.tofile(output_path)
        return
    result, = session.run([output_name], {input_name: data.reshape(1, channels, 2049, frames)})
    if result.shape != (1, output_channels, 2049, frames) or not np.isfinite(result).all():
        raise ValueError('Invalid vocal model output')
    result.astype('<f4', copy=False).tofile(output_path)


if __name__ == '__main__':
    main()
