import { levelForDecibels } from './audio-effects.js'

// SCNet source order, also used by the planar stereo HTTP response.
export const stemNames = ['drums', 'bass', 'other', 'vocals']
export const stemLabels = { drums: 'Drums', bass: 'Bass', other: 'Other instruments', vocals: 'Vocals' }

export function initialMix(levels = {}) {
  return { levels: Object.fromEntries(stemNames.map(name => [name, levels[name] ?? 0])), muted: {}, solo: null }
}

export function mixGains({ levels, muted, solo }) {
  const gains = stemNames.map(name => {
    if (muted[name] || (solo && solo !== name)) return 0
    return levelForDecibels(levels[name])
  })
  // At unity play the original. A solo plays only its direct estimate.
  const original = solo ? 0 : Math.min(1, Math.max(...gains))
  return { original, stems: Object.fromEntries(stemNames.map((name, i) => [name, gains[i] - original])) }
}
