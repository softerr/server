#!/usr/bin/env bash

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run this script as root." >&2
  exit 1
fi

root="${MUSICO_INFERENCE_ROOT:-/var/lib/softerr/musico/inference}"
runtime=onnxruntime
if [[ "${MUSICO_INFERENCE_DEVICE:-cpu}" == gpu || -f "$root/python/onnxruntime/capi/libonnxruntime_providers_cuda.so" ]]; then
  runtime=onnxruntime-gpu
fi
if [[ -f "$root/models/umxhq-vocals.onnx" && -f "$root/models/scnet.int8.onnx" && -f "$root/models/scnet-large.int8.onnx" ]] \
  && printf '%s  %s\n' \
    '3d05709ff7197bbd4a33aee759e4e82002acb491f41c94770227ab57507b6ccb' "$root/models/umxhq-vocals.onnx" \
    'b2dc586a1e0e6c0afe4915e9057ea29111397b7bbf589edc3d85de91de79cd72' "$root/models/scnet-large.int8.onnx" \
    '98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845' "$root/models/scnet.int8.onnx" \
    | sha256sum --check --status \
  && [[ "$runtime" == onnxruntime || -f "$root/python/onnxruntime/capi/libonnxruntime_providers_cuda.so" ]] \
  && PYTHONPATH="$root/python" /usr/bin/python3 -c 'import numpy, onnxruntime'; then
  echo "Musico native vocal inference is already installed in $root"
  exit 0
fi

if ! /usr/bin/python3 -m pip --version >/dev/null 2>&1; then
  apt-get update
  apt-get install -y python3-pip
fi

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT

# Provision for the system Python used by the PHP inference handler.
/usr/bin/python3 -m pip install --disable-pip-version-check --no-cache-dir --only-binary=:all: --target "$work/python" \
  "$runtime==1.23.2; python_version < '3.14'" "numpy==2.2.6; python_version < '3.14'" \
  "$runtime==1.24.4; python_version >= '3.14'" "numpy==2.3.5; python_version >= '3.14'"
PYTHONPATH="$work/python" /usr/bin/python3 -c 'import numpy, onnxruntime'

curl -fL --retry 3 \
  'https://huggingface.co/edgetools/umx-hq/resolve/87f26a5b2ed19488b5e453059a0a1d530423fe4a/vocals.onnx' \
  -o "$work/umxhq-vocals.onnx"
curl -fL --retry 3 \
  'https://huggingface.co/audiojs/scnet/resolve/e71bcdb42bce1d62b7fae25ba90fcbcf90f73f46/scnet.int8.onnx' \
  -o "$work/scnet.int8.onnx"

curl -fL --retry 3 \
  'https://huggingface.co/audiojs/scnet-large/resolve/95f22d9e68f6cab78aef358f1a0de248d4edf805/scnet-large.int8.onnx' \
  -o "$work/scnet-large.int8.onnx"

printf '%s  %s\n' \
  'b2dc586a1e0e6c0afe4915e9057ea29111397b7bbf589edc3d85de91de79cd72' "$work/scnet-large.int8.onnx" \
  '3d05709ff7197bbd4a33aee759e4e82002acb491f41c94770227ab57507b6ccb' "$work/umxhq-vocals.onnx" \
  '98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845' "$work/scnet.int8.onnx" \
  | sha256sum --check --status

install -d -m 755 "$root" "$root/models"
install -d -m 770 -o www-data -g www-data "$root/tmp"
install -d -m 755 "$root/python"
cp -a -- "$work/python/." "$root/python/"
install -m 644 "$work/umxhq-vocals.onnx" "$root/models/umxhq-vocals.onnx"
install -m 644 "$work/scnet.int8.onnx" "$root/models/scnet.int8.onnx"
install -m 644 "$work/scnet-large.int8.onnx" "$root/models/scnet-large.int8.onnx"
echo "Musico native vocal inference installed in $root"
