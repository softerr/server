<?php
declare(strict_types=1);

function musicoVocalInferenceRoot(): string
{
    return getenv('MUSICO_INFERENCE_ROOT') ?: '/var/lib/softerr/musico/inference';
}

function musicoVocalInferenceAvailable(string $root, string $model): bool
{
    $filename = match ($model) {
        'fast' => 'umxhq-vocals.onnx',
        'studio', 'studio-audio' => 'scnet-large.int8.onnx',
        default => 'scnet.int8.onnx',
    };
    return is_file($root . '/models/' . $filename)
        && is_dir($root . '/python/onnxruntime') && is_dir($root . '/tmp')
        && is_writable($root . '/tmp') && function_exists('proc_open');
}

function musicoVocalGpuInstalled(string $root): bool
{
    return is_file($root . '/python/onnxruntime/capi/libonnxruntime_providers_cuda.so');
}

function musicoVocalJobKey(array $authUser): ?string
{
    $job = $_SERVER['HTTP_X_MUSICO_JOB'] ?? null;
    if ($job === null) return null;
    if (!preg_match('/^[a-f0-9]{32}$/D', $job)) respond(400, ['error' => 'Invalid inference job.']);
    $account = $authUser['service_account_id'] ?? $authUser['id'];
    return hash('sha256', $account . ':' . $job);
}

function handleCancelMusicoVocalInference(array $authUser): never
{
    $key = musicoVocalJobKey($authUser);
    if ($key === null) respond(400, ['error' => 'Missing inference job.']);
    $tmp = musicoVocalInferenceRoot() . '/tmp';
    // Remember stops across overlapping uploads. A late section must not start a new process.
    if (!touch($tmp . '/stopped-' . $key)) respond(503, ['error' => 'Could not stop server inference.']);
    foreach (glob($tmp . '/stopped-*') ?: [] as $path) {
        $modified = @filemtime($path);
        if ($modified !== false && $modified < time() - 600) @unlink($path);
    }

    // Only wait for this job to release the server slot before acknowledging Stop.
    $deadline = microtime(true) + 7;
    while (@file_get_contents($tmp . '/inference.lock') === $key) {
        // An interrupted PHP process may have left its id in the unlocked file.
        $lock = fopen($tmp . '/inference.lock', 'r');
        if ($lock !== false) {
            $idle = flock($lock, LOCK_SH | LOCK_NB);
            fclose($lock);
            if ($idle) break;
        }
        if (microtime(true) >= $deadline) respond(503, ['error' => 'Server inference is still stopping.']);
        usleep(50000);
    }
    respond(200, ['stopped' => true]);
}

function musicoVocalJobStopped(?string $stopPath): bool
{
    if ($stopPath === null) return false;
    clearstatcache(true, $stopPath);
    return is_file($stopPath);
}

function musicoWaitForVocalProcess($process, ?string $stopPath): int
{
    if ($stopPath === null) return proc_close($process);
    try {
        do {
            if (musicoVocalJobStopped($stopPath)) {
                // GNU timeout forwards TERM to the native model process and enforces --kill-after.
                proc_terminate($process);
                throw new RuntimeException('Server inference stopped.', 409);
            }
            $status = proc_get_status($process);
            if (!$status['running']) return $status['exitcode'];
            usleep(100000);
        } while (true);
    } finally {
        proc_close($process);
    }
}

function handleMusicoVocalInference(array $authUser, string $model): never
{
    $audio = in_array($model, ['quality-audio', 'studio-audio'], true);
    $outputMode = $_GET['output'] ?? 'vocals';
    if (!in_array($outputMode, ['vocals', 'mixer'], true) || ($outputMode === 'mixer' && !$audio)) {
        respond(400, ['error' => 'Invalid stem selection.']);
    }
    $device = $_GET['device'] ?? 'cpu';
    if (!in_array($device, ['cpu', 'gpu'], true)) respond(400, ['error' => 'Unknown inference device.']);
    $framesText = $_GET[$audio ? 'samples' : 'frames'] ?? null;
    if (!is_string($framesText) || !preg_match('/^[1-9][0-9]{0,6}$/D', $framesText)) {
        respond(400, ['error' => 'Invalid vocal model frame count.']);
    }
    $frames = (int) $framesText;
    if (($model === 'fast' && $frames > 1600) || ($model === 'quality' && $frames !== 476)
        || ($model === 'quality-audio' && $frames > 56 * 44100)
        || ($model === 'studio-audio' && $frames > 11 * 44100)) {
        respond(400, ['error' => 'Invalid vocal model input shape.']);
    }
    if (($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/octet-stream') {
        respond(415, ['error' => 'Vocal model input must be binary float32 data.']);
    }
    $inputBytes = $audio ? 8 * $frames : ($model === 'fast' ? 2 : 4) * 2049 * $frames * 4;
    $outputBytes = $audio ? $inputBytes * ($outputMode === 'mixer' ? 4 : 1) : ($model === 'fast' ? 2 : 16) * 2049 * $frames * 4;
    if (!isset($_SERVER['CONTENT_LENGTH']) || (int) $_SERVER['CONTENT_LENGTH'] !== $inputBytes) {
        respond(400, ['error' => 'Vocal model input length does not match its shape.']);
    }

    $root = musicoVocalInferenceRoot();
    if (!musicoVocalInferenceAvailable($root, $model)) {
        respond(503, ['error' => 'Server vocal processing is not installed.']);
    }
    if ($device === 'gpu' && !musicoVocalGpuInstalled($root)) {
        respond(503, ['error' => 'Server GPU processing requires the CUDA runtime. Choose CPU or Browser GPU.']);
    }
    $key = musicoVocalJobKey($authUser);
    $stopPath = $key === null ? null : $root . '/tmp/stopped-' . $key;
    $lock = fopen($root . '/tmp/inference.lock', 'c');
    if ($lock === false) respond(503, ['error' => 'Server vocal processing is unavailable.']);
    if (!flock($lock, LOCK_EX | LOCK_NB)) {
        fclose($lock);
        respond(429, ['error' => 'Server vocal processing is busy. Try again shortly.']);
    }

    $inputPath = tempnam($root . '/tmp', 'input-');
    $outputPath = tempnam($root . '/tmp', 'output-');
    $errorPath = tempnam($root . '/tmp', 'error-');
    if ($inputPath === false || $outputPath === false || $errorPath === false) {
        foreach ([$inputPath, $outputPath, $errorPath] as $path) if ($path !== false) unlink($path);
        flock($lock, LOCK_UN);
        fclose($lock);
        respond(503, ['error' => 'Server vocal processing is unavailable.']);
    }
    $failure = null;
    try {
        ignore_user_abort(true);
        if ($key !== null) {
            ftruncate($lock, 0);
            fwrite($lock, $key);
            fflush($lock);
            if (musicoVocalJobStopped($stopPath)) throw new RuntimeException('Server inference stopped.', 409);
        }
        $source = fopen('php://input', 'rb');
        $destination = fopen($inputPath, 'wb');
        if ($source === false || $destination === false) {
            throw new RuntimeException('Could not read vocal model input.', 400);
        }
        $written = stream_copy_to_stream($source, $destination, $inputBytes + 1);
        fclose($source);
        fclose($destination);
        if ($written !== $inputBytes) {
            throw new RuntimeException('Vocal model input length does not match its shape.', 400);
        }

        set_time_limit(180);
        $command = ['/usr/bin/timeout', '--kill-after=5s', '150s', '/usr/bin/python3',
            __DIR__ . '/native_vocal_infer.py', $root, $model, (string) $frames, $inputPath, $outputPath, $device, $outputMode];
        $process = proc_open($command, [0 => ['file', '/dev/null', 'r'],
            1 => ['file', $errorPath, 'w'], 2 => ['file', $errorPath, 'a']], $pipes);
        if (!is_resource($process) || musicoWaitForVocalProcess($process, $stopPath) !== 0 || filesize($outputPath) !== $outputBytes) {
            error_log('Musico native vocal inference failed: ' . substr((string) file_get_contents($errorPath), 0, 1000));
            throw new RuntimeException($device === 'gpu' ? 'Server GPU inference failed. Check the CUDA driver or select CPU.'
                : 'Server vocal processing failed. Try Browser or retry Server.', 503);
        }

        header('Content-Type: application/octet-stream');
        header('Content-Length: ' . $outputBytes);
        header('Cache-Control: no-store');
        readfile($outputPath);
    } catch (RuntimeException $error) {
        $failure = $error;
    } finally {
        unlink($inputPath);
        unlink($outputPath);
        unlink($errorPath);
        if ($key !== null) ftruncate($lock, 0);
        flock($lock, LOCK_UN);
        fclose($lock);
    }
    if ($failure !== null) respond($failure->getCode() ?: 503, ['error' => $failure->getMessage()]);
    exit;
}
