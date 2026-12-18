// The little picture on each Forms template card (Architect, 16 Dec 2026): a one-point-perspective sketch of the world the
// template builds, drawn from the template's OWN theme (its stone, trim, accents) and layout, so the card cannot drift from the
// real thing: a hall of gates (rsvp garden, quiz arena) or the altar walk (feedback). Pure SVG, no image files, no quotes in
// any text (hydration-safe), and the same markup on the server and the client.

import { FORMS_TEMPLATES, type FormsTemplateId } from '@/lib/forms-templates'

interface Look { skyTop: string; skyBottom: string; ground: string; aisle: string; glow?: string; stars?: boolean }

// What the template's sky and floor look like from afar. (The real sky is a full panorama; a sketch needs two colours.)
const SKY: Record<string, [string, string]> = {
  pastel_dawn: ['#f7b6c8', '#fde9cf'],
  aurora_night: ['#070b22', '#0f5a54'],
  sunny_vondelpark: ['#6ab8f0', '#dcf1ff'],
  oasis_dusk: ['#6b3fa0', '#f2a65a'],
}
const GROUND: Record<string, string> = { grass: '#78b866', metal: '#3a4152', sand: '#d9c08f', marble: '#e8e2da', cobble: '#9a948c', concrete: '#5d6573' }
const AISLE: Record<string, string> = { marble: '#fbf6f0', cobble: '#b4aca2', concrete: '#7a8394', metal: '#586072' }

function lookOf(id: FormsTemplateId): Look {
  const template = FORMS_TEMPLATES[id]
  const sky = SKY[template.theme?.skyBackgroundId ?? template.skyBackgroundId ?? 'oasis_dusk'] ?? SKY.oasis_dusk
  const groundId = template.theme?.groundPresetId ?? template.groundPresetId ?? 'sand'
  return {
    skyTop: sky[0],
    skyBottom: sky[1],
    ground: GROUND[groundId] ?? GROUND.sand,
    aisle: template.layout === 'journey' ? '#b8905e' : AISLE[template.theme?.aisleTile ?? 'marble'] ?? '#ddd',
    glow: template.theme?.trim,
    stars: template.theme?.skyBackgroundId === 'aurora_night',
  }
}

const W = 240
const H = 140
const VX = 120
const VY = 62
const BASE = 134

const r1 = (value: number) => Math.round(value * 10) / 10

function Hall({ id }: { id: FormsTemplateId }) {
  const theme = FORMS_TEMPLATES[id].theme!
  const gates = [4, 3, 2, 1, 0] // far to near
  return (
    <g>
      {gates.map(i => {
        const s = 1 / (1 + i * 0.62)
        const y = VY + (BASE - VY) * s
        const half = 78 * s
        const high = 64 * s
        const post = Math.max(2.4, 9 * s)
        const accent = theme.accents[i % theme.accents.length]
        return (
          <g key={i}>
            <rect x={r1(VX - half)} y={r1(y - high)} width={r1(post)} height={r1(high)} fill={theme.stone} stroke={theme.trim} strokeWidth={r1(Math.max(0.6, 1.4 * s))} />
            <rect x={r1(VX + half - post)} y={r1(y - high)} width={r1(post)} height={r1(high)} fill={theme.stone} stroke={theme.trim} strokeWidth={r1(Math.max(0.6, 1.4 * s))} />
            <path d={`M${r1(VX - half)} ${r1(y - high)} Q${VX} ${r1(y - high - 26 * s)} ${r1(VX + half)} ${r1(y - high)} L${r1(VX + half - post)} ${r1(y - high + post)} Q${VX} ${r1(y - high - 14 * s)} ${r1(VX - half + post)} ${r1(y - high + post)} Z`} fill={theme.stucco} stroke={theme.trim} strokeWidth={r1(Math.max(0.6, 1.4 * s))} />
            <circle cx={VX} cy={r1(y - high * 0.42)} r={r1(Math.max(2, 7 * s))} fill={accent} opacity={0.95} />
          </g>
        )
      })}
    </g>
  )
}

function Journey({ id }: { id: FormsTemplateId }) {
  const accents = ['#f472b6', '#38bdf8', '#facc15', '#4ade80', '#fb923c']
  void id
  const panels = [4, 3, 2, 1, 0]
  return (
    <g>
      {panels.map(i => {
        const s = 1 / (1 + i * 0.7)
        const y = VY + (BASE - VY) * s
        const side = i % 2 === 0 ? -1 : 1
        const x = VX + side * 62 * s
        const w = 40 * s
        const h = 46 * s
        return (
          <g key={i}>
            <rect x={r1(x - w / 2)} y={r1(y - h - 6 * s)} width={r1(w)} height={r1(h)} rx={r1(3 * s)} fill="#ffffff" stroke="#3b5b7a" strokeWidth={r1(Math.max(0.6, 1.3 * s))} />
            <rect x={r1(x - w / 2 + 3 * s)} y={r1(y - h - 6 * s + 4 * s)} width={r1(w - 6 * s)} height={r1(6 * s)} rx={r1(2 * s)} fill={accents[i % accents.length]} />
            <rect x={r1(x - w / 2 + 3 * s)} y={r1(y - h - 6 * s + 14 * s)} width={r1((w - 6 * s) * 0.7)} height={r1(3 * s)} fill="#9db3c6" />
            <rect x={r1(x - w / 2 + 3 * s)} y={r1(y - h - 6 * s + 20 * s)} width={r1((w - 6 * s) * 0.5)} height={r1(3 * s)} fill="#9db3c6" />
            <rect x={r1(x - 1.2 * s)} y={r1(y - 6 * s)} width={r1(2.4 * s)} height={r1(6 * s)} fill="#6b4f2e" />
            <circle cx={r1(x - side * 14 * s)} cy={r1(y - 3 * s)} r={r1(Math.max(1.5, 5 * s))} fill="#3f8f4a" opacity={0.9} />
          </g>
        )
      })}
    </g>
  )
}

export function FormsTemplatePreview({ id }: { id: FormsTemplateId }) {
  const look = lookOf(id)
  const layout = FORMS_TEMPLATES[id].layout
  const gradient = `ftp-sky-${id}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`A sketch of the ${FORMS_TEMPLATES[id].title} world`} style={{ display: 'block', borderRadius: 8, background: look.skyBottom }} data-forms-template-preview={id}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={look.skyTop} />
          <stop offset="1" stopColor={look.skyBottom} />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width={W} height={VY + 2} fill={`url(#${gradient})`} />
      {look.stars ? [[22, 12], [58, 26], [96, 9], [168, 16], [204, 30], [226, 10], [140, 34]].map(([x, y], index) => <circle key={index} cx={x} cy={y} r={1.1} fill="#e0f2fe" opacity={0.85} />) : null}
      {look.stars ? <path d={`M0 30 Q60 6 120 26 T240 20 L240 40 Q180 46 120 40 T0 46 Z`} fill="#34d399" opacity={0.28} /> : null}
      <rect x="0" y={VY} width={W} height={H - VY} fill={look.ground} />
      <polygon points={`${VX - 5},${VY} ${VX + 5},${VY} ${VX + 52},${H} ${VX - 52},${H}`} fill={look.aisle} />
      {look.glow && layout === 'hall' ? <polygon points={`${VX - 5},${VY} ${VX - 3},${VY} ${VX - 40},${H} ${VX - 52},${H}`} fill={look.glow} opacity={id === 'quiz' ? 0.9 : 0.5} /> : null}
      {look.glow && layout === 'hall' ? <polygon points={`${VX + 3},${VY} ${VX + 5},${VY} ${VX + 52},${H} ${VX + 40},${H}`} fill={look.glow} opacity={id === 'quiz' ? 0.9 : 0.5} /> : null}
      {layout === 'hall' ? <Hall id={id} /> : <Journey id={id} />}
    </svg>
  )
}
