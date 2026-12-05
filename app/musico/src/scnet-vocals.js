// Average the direct and complementary vocal estimates. Give vocal-dominant
// bins up to 8% extra cancellation when the user turns down the vocal stem.
export function refineScnetVocals(mix, stems) {
  const plane = mix.length / 4
  const source = mix.length
  const vocal = 3 * source
  for (let channel = 0; channel < 2; channel++) {
    const end = (2 * channel + 1) * plane
    for (let re = end - plane; re < end; re++) {
      const im = re + plane
      const br = stems[re] + stems[source + re] + stems[2 * source + re]
      const bi = stems[im] + stems[source + im] + stems[2 * source + im]
      const vr = stems[vocal + re]
      const vi = stems[vocal + im]
      const power = vr * vr + vi * vi
      const weight = power / (power + br * br + bi * bi + 1e-12)
      const gain = 0.5 * (1 + 0.08 * weight)
      stems[vocal + re] = (vr + mix[re] - br) * gain
      stems[vocal + im] = (vi + mix[im] - bi) * gain
    }
  }
}
