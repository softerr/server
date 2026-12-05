# Musico vocal separation profile

Measured on November 28, 2026. In **Song details → Separation settings → Output → Vocal isolation**, use **Balanced · SCNet** for faster cancellation or **High quality · SCNet Large** for more faithful stems. Open-Unmix remains the fast option. Select **Run on** and **Processor** independently. The completion message records the backend and elapsed time.

## End-to-end performance

The input was 1,200,128 stereo samples per channel at 44.1 kHz, or 27.21 seconds. It concatenates the first four alphabetically sorted MUSDB18 test previews. Each run started a fresh built Musico worker in headless Brave. Server runs called the PHP handler over loopback, including binary transfers, temporary files, Python startup, native ONNX inference and waveform reconstruction. Browser runs used the pinned local copy of the same 13 MB model through the browser model loader. The same decoded waveform feeds each pair. Timing starts with worker dispatch and ends on receipt of both output channels. Audio decoding, public model download latency, authentication, playback and deployment are outside the timer.

| Execution and order | Original SCNet | Balanced SCNet | Measured difference |
|---|---:|---:|---:|
| Server CPU, optimized first, repeat | 50.87 s | 27.93 s | 45.1% shorter, 1.82× speedup |
| Server CPU, original first, initial run | 71.42 s | 30.05 s | 57.9% shorter. Original overlapped another evaluation |
| Browser CPU, cross-origin isolated | Stalled during pthread initialization | 94.27 s | Four completed model windows |
| Browser CPU, single-threaded fallback | 202.21 s | 131.64 s | 34.9% shorter, 1.54× speedup |

The reverse-order server repeat had no competing model evaluation and is the primary speed comparison. The single-thread browser pair used a page without cross-origin isolation. The model was served locally and cached between the two workers. Timing is wall clock on a shared machine. SCNet Large also completed a separate 300,032-sample server request in 32.85 s (6.80 seconds of stereo audio).

The server previously sent one spectrogram and received four predicted stem spectrograms per overlapping window. On this input that was six round trips and **446.47 MiB** of inference payload. Balanced now sends one stereo float32 audio section and receives one stereo float32 stem, **18.31 MiB** total, a **95.9% reduction**. Its four model windows shared one session. In longer songs the client streams bounded sections from its decoded buffer and the server loads one session per section. SCNet Large uses shorter sections so each server request fits a single model window.

Balanced advances 8.25 seconds per 11-second model window. The original advanced 5.5 seconds. The browser keeps the existing verified per-backend session pool. Clips that fit one window avoid additional padded passes. The original isolated browser build loaded the application worker as a nested ONNX pthread worker and stalled for over five minutes. The installed runtime accepts explicit `mjs` and `wasm` URLs. Musico now supplies both per backend, including the Asyncify WebGPU build, and emits the module with a JavaScript extension for static hosts. The corrected multithreaded worker finished all four passes in 94.27 s. The test server applied production-style isolation headers to both the main and nested worker scripts.

Playback schedules the original and cancellation signals for the same future audio timestamp when starting or seeking.

## Isolation and fidelity

The quality measurements use the vocal reference and the sum of the three instrumental references. SDR is waveform signal power divided by squared error in dB, with the original scale retained. Higher is better. The leakage metric projects instrumental-output error onto the reference voice in 250 ms windows after removing its correlation with the reference backing. We sum projected energy across windows and express it relative to the corresponding vocal energy. More negative is better. This measures the recognizable linear component of the voice. Reverberation, nonlinear artifacts and listening preferences require listening tests.

On the **27.21-second joined fixture**, these scores come from the actual browser worker or HTTP result. Each number is the median of the four excerpts after slicing the output back at the original boundaries.

| Output | Vocal SDR, dB ↑ | Instrumental SDR, dB ↑ | Projected residual voice, dB ↓ |
|---|---:|---:|---:|
| Original SCNet, server | 11.48 | 14.49 | −21.09 |
| Balanced, server | 11.09 | 14.08 | −23.78 |
| Balanced, multithreaded browser | 11.09 | 14.08 | −23.78 |

Balanced reduced the median projected residual voice by **2.69 dB** with a **0.41 dB decrease in instrumental SDR**. The direction of both effects was consistent on all four clips. At 44.1 kHz the Balanced server output agreed with both browser CPU outputs to 129.5 dB signal-to-difference ratio. The original server and single-threaded browser agreed to 132.5 dB. These measurements model playback at the −60 dB vocal slider endpoint. At 0 dB the original mix plays.

The next runs processed each preview independently with one model window and a loaded native CPU session. Timings include spectrum construction, inference and waveform reconstruction. They exclude file decoding and session creation. Independent clips give different model context from the joined timing fixture.

| Preset | Preview | Seconds | Vocal SDR, dB ↑ | Instrumental SDR, dB ↑ | Projected voice, dB ↓ |
|---|---|---:|---:|---:|---:|
| Original SCNet | AM Contra - Heart Peripheral | 6.76 | 11.86 | 15.05 | -21.42 |
| Original SCNet | Al James - Schoolboy Facination | 8.57 | 9.95 | 10.92 | -19.00 |
| Original SCNet | Angels In Amplifiers - I'm Alright | 6.37 | 12.21 | 14.06 | -22.38 |
| Original SCNet | Arise - Run Run Run | 6.93 | 11.27 | 19.46 | -21.00 |
| Balanced | AM Contra - Heart Peripheral | 7.47 | 11.57 | 14.80 | -26.38 |
| Balanced | Al James - Schoolboy Facination | 6.59 | 9.72 | 10.70 | -22.79 |
| Balanced | Angels In Amplifiers - I'm Alright | 6.37 | 11.88 | 13.74 | -26.17 |
| Balanced | Arise - Run Run Run | 6.25 | 10.91 | 19.10 | -23.09 |
| High quality | AM Contra - Heart Peripheral | 33.31 | 12.48 | 15.59 | -23.38 |
| High quality | Al James - Schoolboy Facination | 32.26 | 10.84 | 11.78 | -21.27 |
| High quality | Angels In Amplifiers - I'm Alright | 30.41 | 13.25 | 15.01 | -23.45 |
| High quality | Arise - Run Run Run | 29.81 | 13.42 | 21.44 | -22.91 |

SCNet Large improved vocal and instrumental SDR on all four excerpts. The paired median improvement in vocal SDR over original SCNet was **0.97 dB**. Its median compute time per preview was **31.34 s**, versus **6.85 s** for original SCNet. Balanced produced the lowest projected residual voice on all four clips, with a small reduction in instrumental fidelity.

## Experiments behind the presets

On the first eight alphabetically sorted test previews we compared reconstruction choices at the same model output. Median instrumental SDR was 14.56 dB for the existing vocal subtraction, 14.32 dB for drums + bass + other, and 13.63 dB when allocating the reconstruction error by predicted source power. Four of these screening excerpts also appear in the final quality tables. The summed instrument estimate scored 0.24 dB below direct subtraction in median instrumental fidelity.

We also compared suppression rules on the first four alphabetically sorted training previews. Each used one standard SCNet pass. The table reports medians. For this exploratory comparison only, the leakage projection used one window per **whole excerpt**. The final measurements above use the more localized 250 ms measure.

| Candidate | Vocal SDR, dB ↑ | Instrumental SDR, dB ↑ | Whole-excerpt projected voice, dB ↓ |
|---|---:|---:|---:|
| Direct vocals | 8.27 | 15.63 | −16.45 |
| Equal blend of direct vocals and mixture minus predicted backing | 8.28 | 15.64 | −16.58 |
| Blend plus attenuation of up to 40% of residual backing in vocal-dominant bins | 8.14 | 15.52 | −17.14 |
| Blend with up to 8% additional vocal gain, shipped in Balanced | 8.16 | 15.55 | −21.25 |
| Apply vocal-to-total predicted power ratio directly to mixture | 7.33 | 14.86 | −13.49 |
| Blend plus attenuation of up to 75% of residual backing | 7.88 | 15.25 | −17.67 |

SCNet Large uses its direct vocal estimate. On the same four test excerpts its median instrumental SDR was 15.30 dB for direct subtraction, 15.28 dB for the three-stem backing sum and 15.31 dB for the blend. The extra reconstruction work offered little benefit for this checkpoint.

## Environment and reproduction

- Intel Core i5-5200U, two physical cores and four logical CPUs. Native runs used ONNX Runtime 1.23.2, NumPy 2.2.6, two intra-op threads and one inter-op thread. Browser runs used Brave 158.1.100.59 and ONNX Runtime Web 1.29.0. The original worker used SCNet at step 0.5. Both server paths used the same CPU runtime. Other host activity and thermal conditions were uncontrolled.
- Reference audio comes from the MUSDB18 seven-second preview archive. Its MD5 was `dc2bdfac5b46ce742bd60009866758a5`. The reference recordings and downloaded model weights are external to the repository. [Dataset release](https://github.com/sigsep/sigsep-mus-db/releases/tag/v0.4.0)
- Use an environment with the pinned native dependencies and FFmpeg on the path. Pass the preview ZIP and directory containing the two pinned ONNX files to the profile script. The script reports the three quality metrics and wall time with a loaded session for each excerpt. The optional WAV contains the timed input for repeating the comparison through the Musico UI. In the UI, decode and status-check time also count toward elapsed time. The end-to-end comparison additionally requires the pre-change build, the new build, an HTTP handler, and the same decoded audio dispatched to each worker. [Quality benchmark](../app/musico/bench/profile_vocals.py)

```sh
OPENBLAS_NUM_THREADS=1 python3 app/musico/bench/profile_vocals.py \
  /path/to/MUSDB18-7-STEMS.zip /path/to/inference/models --count 4 --write-mixture /tmp/musico-benchmark.wav
```

## CPU and GPU operation

Browser CPU uses WebAssembly. Browser GPU requests a hardware WebGPU adapter. Automatic can resume on CPU if WebGPU fails. Explicit GPU selection surfaces a failure and lets the user choose another processor. Server Automatic and CPU use native CPU inference. GPU selection requests the WebGPU or CUDA execution provider. Individual model operators can still execute on CPU. For server GPU, install the GPU runtime on a CUDA-capable host with compatible drivers and runtime libraries. The installer downloads and verifies the additional SCNet Large checkpoint on the next setup.

```sh
sudo env MUSICO_INFERENCE_DEVICE=gpu bash app/musico/server/setup_native_inference.sh
```

The CPU build and the two server models were exercised locally. GPU throughput and full-song performance on the user's original recording remain unmeasured. The reported 4m20s server and 40m16s browser runs used a different input and cannot serve as paired baselines for this table.

### Verification

The Musico JavaScript test suite, ESLint, production Vite build, Python waveform regression tests, PHP syntax checks, shell installer syntax check and whitespace check passed. The waveform tests exercise stereo layout, silence, single samples, overlap reconstruction and partial tails. The client tests also exercise mono duplication, resampling, response size validation and synchronized playback after seeking.

Explicit browser GPU on a GPU-disabled headless browser returned an unavailable-adapter error. Explicit server GPU with the CPU-only package returned a CUDA availability error. Neither test completed a CPU job under a GPU label. Successful hardware WebGPU and CUDA inference were outside the available benchmark setup. No production deployment or listening test on the reported song was performed.

## SCNet Large server CPU 502 follow-up

At 10:11:59 UTC the local QEMU clone returned HTTP 502 for a 485,100-sample SCNet Large CPU request. At the same timestamp the kernel killed the Python worker at 3,702,752 KiB anonymous RSS and nginx recorded a reset from PHP-FPM. The VM reported 3,915 MiB RAM and zero swap.

The fixed runner disables the ONNX Runtime CPU arena, memory pattern and intermediate-buffer reuse for SCNet Large CPU requests. These requests evaluate one fixed model window per process. The other presets and execution providers retain their existing allocation settings. The quality benchmark now uses the same native session settings as the service.

We used the first 485,100 samples per channel of the joined reference fixture and the same pinned weights. GNU time measured peak process RSS. Each row represents a single run on a shared machine. The earlier SCNet Large timing tables predate this allocator change.

| Full 11-second window | Peak RSS | Wall time |
|---|---:|---:|
| Original runner, development host | 3,850,092 KiB (3.67 GiB) | 33.50 s |
| CPU arena and memory pattern disabled, development host | 3,654,492 KiB (3.49 GiB) | 34.36 s |
| Fixed runner, development host | 1,483,892 KiB (1.42 GiB) | 49.61 s |
| Fixed runner, 4 GiB QEMU clone, web service user | 1,417,020 KiB (1.35 GiB) | 41.45 s |

The fix reduced host peak RSS by 61.5%. The original host output, fixed host output and installed VM runner output were byte-identical (3,880,800 bytes, SHA-256 `4695d260dcb9cfec2c679908c6a208b535633079fc821cda2e70f37d750f42da`). PHP-FPM was active after the VM run. The HTTP status endpoint returned 200. The verification credential received 403 on the inference POST, so the VM timing and output check above used the installed runner directly as `www-data`.


## Instrument mixer

In **Song details**, click **Prepare mixer** in the **Instrument mixer** panel. Open **Separation settings** to change the output, model, execution location, or processor. Balanced SCNet on the server is the default. The same four controls are available with SCNet Large, browser processing, and explicit CPU or GPU selection.

Each model window produces drums, bass, other instruments, and vocals in one forward pass. Each fader ranges from silence to +12 dB. Mute preserves the fader setting. Solo plays one direct stem estimate. At 0 dB on every fader, playback uses the original recording. The player keeps the prepared audio and settings in memory when navigating between songs. Reloading the page clears them. Guitars, keys, and other remaining instruments share the **Other instruments** control.

Song details lists **Bass**, **Vocals**, **Drums**, and **Other instruments** in that order. Before mixer preparation, the last two sliders adjust broad EQ bands centered at 4.8 kHz and 900 Hz. These previews can affect any source in those bands. Preparing the mixer carries the slider levels over to the four separated stems and enables Mute and Solo per stem.

### Measured preparation time

The built worker processed “AM Contra – Heart Peripheral”, the first MUSDB18 test preview in alphabetical order. It contains 300,032 stereo samples per channel at 44.1 kHz (6.80 seconds). The timer ran from dispatch of decoded audio to receipt of all eight output channels. The server path included the loopback HTTP request and native worker startup. The browser path used the cached model served locally. These short-clip measurements include fixed startup costs.

| Model and processor | Elapsed |
|---|---:|
| Balanced SCNet, server CPU, two runs | 8.30 s, 9.58 s |
| Balanced SCNet, multithreaded browser CPU | 35.44 s |
| SCNet Large, server CPU | 50.35 s |

All three paths returned four finite stereo stems of the original length. Balanced browser and server stems scored identically to two decimal places on this clip. Their per-stem RMS differences were 116–131 dB below the corresponding server stem levels. Changing gains, mute or solo uses the prepared audio directly. Hardware GPU throughput and the user's complete recording remain unmeasured.

### SCNet Large on the 4 GiB development VM

With the updated backend installed, the local QEMU clone advertised mixer support over HTTP. The installed runner processed one full 485,100-sample window as the web service account in **46.54 seconds** at **1,419,284 KiB peak RSS** (1.35 GiB). It returned **15,523,200 bytes**. Its direct vocal stem matched the earlier vocal-only output byte for byte. The VM measurement used the runner directly. The end-to-end PHP and browser measurements above used the development host.

### Four-stem separation quality

The benchmark scores the direct solo estimates against MUSDB18 reference stems. SDR in dB is the ratio of reference energy to squared waveform error summed over both channels. Higher values indicate closer agreement with the reference. The command below reproduces the native four-preview evaluation using the installed runtime and model files.

```sh
PYTHONPATH=/var/lib/softerr/musico/inference/python OPENBLAS_NUM_THREADS=1 \
  python3 app/musico/bench/profile_vocals.py musdb18-7s.zip \
  /var/lib/softerr/musico/inference/models --mixer --count 4
```

| Model | Track | Native seconds | Drums SDR | Bass SDR | Other SDR | Vocal SDR |
|---|---|---:|---:|---:|---:|---:|
| Balanced | AM Contra - Heart Peripheral | 8.24 | 8.99 | 4.73 | 1.56 | 11.86 |
| Balanced | Al James - Schoolboy Facination | 7.27 | 6.62 | 11.90 | 6.39 | 9.95 |
| Balanced | Angels In Amplifiers - I'm Alright | 8.45 | 7.28 | 7.34 | 7.93 | 12.21 |
| Balanced | Arise - Run Run Run | 7.66 | 3.16 | 8.03 | 4.68 | 11.27 |
| **Balanced** | **Median** | 7.95 | 6.95 | 7.68 | 5.54 | 11.56 |
| High quality | AM Contra - Heart Peripheral | 66.08 | 9.54 | 4.79 | 1.54 | 12.48 |
| High quality | Al James - Schoolboy Facination | 68.14 | 7.01 | 13.62 | 7.00 | 10.84 |
| High quality | Angels In Amplifiers - I'm Alright | 54.87 | 7.71 | 7.47 | 8.33 | 13.25 |
| High quality | Arise - Run Run Run | 44.22 | 7.58 | 1.09 | 1.00 | 13.42 |
| **High quality** | **Median** | 60.47 | 7.64 | 6.13 | 4.27 | 12.87 |

SCNet Large improved the drum and vocal scores on every preview. Bass and other instruments varied more by song. On “Run Run Run”, Balanced scored 8.03 dB for bass and SCNet Large scored 1.09 dB. These results support Balanced as the default for the four-stem mixer.

Native timings cover separation and reconstruction with a loaded model session. Other work ran on the shared host during this evaluation. Use the worker timings above for end-to-end preparation.

The built Song details page passed a headless playback check with a fixture account and the real PHP inference handler. It exercised preparing a mixer, changing levels, mute, exclusive solo, returning to the song with settings intact, and switching back to vocal isolation. JavaScript and Python regression tests also checked model call count, stereo order, output lengths, unity gain, silence, synchronized seeking, and spectrogram updates.

## Stopping mixer preparation

In Song details, **Prepare mixer** changes to **Stop preparation** while separation runs. Stopping a second preparation keeps the previous stems, mixer settings, and timing available.

The built interface passed a headless browser check with a 10-second WAV and a fixture inference endpoint. The check stopped a song download, cancelled a server run, retried successfully, then stopped a browser run while retaining the previous drum mute and preparation time.

A separate check ran the PHP inference handler with a sleeping process in place of SCNet. Stop terminated that process, released the inference slot, rejected a late section from the cancelled run, and allowed a fresh run to complete. A second account could not interrupt the first account’s job. These checks cover cancellation and retry behavior on the local test host.
