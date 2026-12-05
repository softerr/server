import { defineConfig } from 'vite'

export default defineConfig({
  base: '/musico/',
  worker: {
    rolldownOptions: { output: {
      // Standard static servers already serve .js as JavaScript modules.
      assetFileNames: (asset) => asset.names.some((name) => name.endsWith('.mjs'))
        ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
    } },
  },
  optimizeDeps: {
    exclude: ['music-metadata'],
    include: ['debug', 'ieee754', 'onnxruntime-web/wasm', 'onnxruntime-web/webgpu'],
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
    proxy: {
      '/api': 'http://127.0.0.1:8080',
      '/files': 'http://127.0.0.1:8080',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
})
