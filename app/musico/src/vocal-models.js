import { models } from '@audio/neural-separate'

export const vocalModels = {
  fast: {
    label: 'Open-Unmix',
    model: { vocals: 'https://huggingface.co/edgetools/umx-hq/resolve/87f26a5b2ed19488b5e453059a0a1d530423fe4a/vocals.onnx' },
    modelType: 'openunmix',
    targetRate: 44100,
    sha256: '3d05709ff7197bbd4a33aee759e4e82002acb491f41c94770227ab57507b6ccb',
  },
  studio: {
    label: 'SCNet Large',
    model: 'scnet-large',
    step: 0.75,
    sha256: models['scnet-large'].sha256,
  },
  quality: {
    label: 'SCNet',
    model: 'scnet',
    step: 0.75,
    sha256: models.scnet.sha256,
  },
}
