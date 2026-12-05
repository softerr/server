#!/usr/bin/env bash
set -euo pipefail

app_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/musico-build.XXXXXXXX")"
trap 'rm -rf -- "${build_dir}"' EXIT

# The development server reads app_dir/node_modules. Build from a separate copy
# so npm ci cannot delete Vite's optimized modules from a running dev session.
mkdir -p "${build_dir}/musico" "${build_dir}/shared"
tar -C "${app_dir}" --exclude='./node_modules' --exclude='./dist' -cf - . \
  | tar -C "${build_dir}/musico" -xf -
tar -C "${app_dir}/../shared" --exclude='./node_modules' -cf - . \
  | tar -C "${build_dir}/shared" -xf -

npm ci --prefix "${build_dir}/musico"
npm run build --prefix "${build_dir}/musico"
mkdir -p "${app_dir}/dist"
rsync -a --delete "${build_dir}/musico/dist/" "${app_dir}/dist/"
