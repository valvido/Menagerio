// Draws the README's figures from the data in this repository.
//
//   npm run figures
//
// brain-eval.svg: the Playbook brain eval, from
// jury-technical-documentation/eval-report.json (written by npm run eval:brain). Run this
// again after a new eval, so the picture and the report never disagree.
//
// Colours: one per series, checked with the dataviz palette validator against
// the dark surface (lightness band, chroma, colour-blind separation, contrast).
// Each bar also carries its number, so colour is never the only cue.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

type Row = { id: string; title: string; check: string; without: number; withoutRuns: number; with: number; withRuns: number }
type Report = { model: string; at: string; runsPerSituation: number; checks: number; passed: { withoutBrain: string; withBrain: string }; rows: Row[] }

const report = JSON.parse(readFileSync(join(ROOT, 'jury-technical-documentation/eval-report.json'), 'utf8')) as Report

const SURFACE = '#161616'
const CARD = '#1e1e1e'
const INK = '#f2f2ee'
const INK_2 = '#a8a8a2'
const INK_3 = '#6e6e69'
const GRID = '#2c2c2a'
const WITHOUT = '#6f86c9'
const WITH = '#86a228'
const FONT = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
const MONO = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace"

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const W = 1600
const PAD = 64
const HEAD = 196
const ROW = 84
const FOOT = 136
const H = HEAD + report.rows.length * ROW + FOOT
const X0 = 1010
const BAR_W = 460
const BAR_H = 16
const runs = report.runsPerSituation
const scale = (n: number) => (n / runs) * BAR_W

/** A bar anchored at the baseline, rounded only at its data end. */
function bar(x: number, y: number, w: number, fill: string) {
  if (w <= 0) return ''
  const r = Math.min(4, w)
  return `<path d="M${x} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${BAR_H - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - r}z" fill="${fill}"/>`
}

const parts: string[] = []
parts.push(`<rect width="${W}" height="${H}" rx="24" fill="${SURFACE}"/>`)
parts.push(`<rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="18" fill="${CARD}"/>`)

// Title, subtitle, legend.
parts.push(`<text x="${PAD}" y="92" font-family="${FONT}" font-size="38" fill="${INK}" letter-spacing="-0.5">Does the Playbook brain change what the agent tells the guest?</text>`)
parts.push(
  `<text x="${PAD}" y="132" font-family="${FONT}" font-size="20" fill="${INK_2}">Arbio's situations replayed through casework with ${esc(report.model.replace('gemini:', ''))}, ${runs} runs each: how many runs passed the check that decides the situation.</text>`,
)
const legend = (x: number, color: string, label: string) =>
  `<rect x="${x}" y="158" width="16" height="16" rx="4" fill="${color}"/><text x="${x + 26}" y="172" font-family="${FONT}" font-size="18" fill="${INK_2}">${label}</text>`
parts.push(legend(X0, WITHOUT, 'Without the brain'))
parts.push(legend(X0 + 220, WITH, 'With the brain'))

// Grid: 0 to runs, recessive.
const top = HEAD
const bottom = HEAD + report.rows.length * ROW
for (let n = 0; n <= runs; n++) {
  const x = X0 + scale(n)
  parts.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="${GRID}" stroke-width="1"/>`)
  parts.push(`<text x="${x}" y="${bottom + 26}" text-anchor="middle" font-family="${MONO}" font-size="15" fill="${INK_3}">${n}/${runs}</text>`)
}

report.rows.forEach((row, i) => {
  const y = top + i * ROW
  if (i > 0) parts.push(`<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${GRID}" stroke-width="1"/>`)
  parts.push(`<text x="${PAD}" y="${y + 36}" font-family="${MONO}" font-size="16" fill="${INK_3}">${esc(row.id)}</text>`)
  parts.push(`<text x="${PAD + 58}" y="${y + 36}" font-family="${FONT}" font-size="21" fill="${INK}">${esc(row.title)}</text>`)
  parts.push(`<text x="${PAD + 58}" y="${y + 64}" font-family="${FONT}" font-size="18" fill="${INK_2}">${esc(row.check)}</text>`)
  const by = y + 22
  // 2 px surface gap between the two bars of a row.
  const series: [number, number, string, string][] = [
    [row.without, row.withoutRuns, WITHOUT, 'without'],
    [row.with, row.withRuns, WITH, 'with'],
  ]
  series.forEach(([passed, total, color, name], k) => {
    const yy = by + k * (BAR_H + 2 + 4)
    const w = scale(passed)
    parts.push(`<g><title>${esc(`${row.id} ${row.check}, ${name} the brain: ${passed} of ${total} runs`)}</title>${bar(X0, yy, w, color)}</g>`)
    parts.push(`<text x="${X0 + w + 10}" y="${yy + 13}" font-family="${MONO}" font-size="15" fill="${INK_2}">${passed}/${total}</text>`)
  })
})

// Totals.
const [wo, woAll] = report.passed.withoutBrain.split('/')
const [wi, wiAll] = report.passed.withBrain.split('/')
parts.push(
  `<text x="${PAD}" y="${H - 60}" font-family="${FONT}" font-size="22" fill="${INK}">${wo} of ${woAll} runs passed without the brain, ${wi} of ${wiAll} with it.</text>`,
)
parts.push(
  `<text x="${W - PAD}" y="${H - 60}" text-anchor="end" font-family="${MONO}" font-size="15" fill="${INK_3}">jury-technical-documentation/eval-report.json · npm run eval:brain</text>`,
)

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">Playbook brain eval</title>
<desc id="d">${esc(`${report.rows.length} checks over Arbio's situations, ${runs} runs each. ${report.passed.withoutBrain} runs passed without the brain, ${report.passed.withBrain} with it.`)}</desc>
${parts.join('\n')}
</svg>
`
writeFileSync(join(ROOT, 'brain-eval.svg'), svg)
console.log(`Wrote brain-eval.svg: ${report.rows.length} checks, ${report.passed.withoutBrain} without, ${report.passed.withBrain} with`)
