'use client'
// Pure-SVG layout preset picker for Forms worlds (Arched Hall, Hemisphere Circle, Zigzag Trail).
// Mirrors the /powerpoint layout picker so visitors see the 3D floor plan before building their form.

import { FORM_HALL_LAYOUTS, FORM_HALL_LAYOUT_META, type FormHallLayout } from '@/lib/google-form-hall'

function LayoutDiagram({ layout, active }: { layout: FormHallLayout; active: boolean }) {
  const stroke = active ? '#f5c26b' : '#94a3b8'
  const gate = active ? '#38bdf8' : '#cbd5e1'
  const finish = '#fbbf24'
  return (
    <svg viewBox="0 0 120 56" width="100%" height="44" aria-hidden="true" style={{ display: 'block', borderRadius: 6, background: 'rgba(10,12,24,0.65)' }}>
      {layout === 'hall' && (
        <g>
          <path d="M60 50 L60 10" stroke={stroke} strokeWidth="2.5" strokeDasharray="3 3" opacity="0.65" />
          {[40, 31, 22].map((y, i) => (
            <g key={i}>
              <line x1="42" y1={y} x2="78" y2={y} stroke={gate} strokeWidth="2.8" strokeLinecap="round" />
              <circle cx="42" cy={y} r="2" fill={stroke} />
              <circle cx="78" cy={y} r="2" fill={stroke} />
            </g>
          ))}
          <rect x="46" y="7" width="28" height="5" rx="2" fill={finish} />
          <circle cx="60" cy="50" r="3" fill="#34d399" />
        </g>
      )}
      {layout === 'circle' && (
        <g>
          <path d="M22 40 A38 30 0 0 1 98 40" fill="none" stroke={stroke} strokeWidth="2.5" strokeDasharray="3 3" opacity="0.65" />
          {[
            [24, 34, -55],
            [40, 17, -25],
            [64, 13, 8],
          ].map(([x, y, deg], i) => (
            <line key={i} x1={x - 8} y1={y} x2={x + 8} y2={y} stroke={gate} strokeWidth="2.8" strokeLinecap="round" transform={`rotate(${deg} ${x} ${y})`} />
          ))}
          <rect x="82" y="21" width="16" height="5" rx="2" fill={finish} transform="rotate(42 90 23)" />
          <circle cx="60" cy="48" r="3" fill="#34d399" />
        </g>
      )}
      {layout === 'zigzag' && (
        <g>
          <path d="M60 50 L40 40 L80 30 L40 20 L60 10" fill="none" stroke={stroke} strokeWidth="2.2" strokeDasharray="3 3" opacity="0.7" />
          <line x1="25" y1="38" x2="43" y2="38" stroke={gate} strokeWidth="2.8" strokeLinecap="round" transform="rotate(-40 34 38)" />
          <line x1="77" y1="29" x2="95" y2="29" stroke={gate} strokeWidth="2.8" strokeLinecap="round" transform="rotate(40 86 29)" />
          <line x1="25" y1="20" x2="43" y2="20" stroke={gate} strokeWidth="2.8" strokeLinecap="round" transform="rotate(-40 34 20)" />
          <rect x="46" y="7" width="28" height="5" rx="2" fill={finish} />
          <circle cx="60" cy="50" r="3" fill="#34d399" />
        </g>
      )}
    </svg>
  )
}

export function FormLayoutPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: FormHallLayout
  onChange: (next: FormHallLayout) => void
  disabled?: boolean
}) {
  return (
    <div data-forms-layout-picker style={{ marginTop: 12 }}>
      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>World layout</div>
      <div role="radiogroup" aria-label="Form world layout" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {FORM_HALL_LAYOUTS.map(id => {
          const active = value === id
          const meta = FORM_HALL_LAYOUT_META[id]
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              data-forms-layout={id}
              disabled={disabled}
              onClick={() => onChange(id)}
              style={{
                textAlign: 'left',
                cursor: disabled ? 'default' : 'pointer',
                color: 'inherit',
                font: 'inherit',
                padding: 7,
                borderRadius: 10,
                background: active ? 'rgba(245, 194, 107, 0.14)' : 'rgba(255,255,255,0.04)',
                border: active ? '1.5px solid #f5c26b' : '1px solid rgba(255,255,255,0.16)',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                opacity: disabled ? 0.6 : 1,
              }}
            >
              <LayoutDiagram layout={id} active={active} />
              <span style={{ fontWeight: 800, fontSize: 12.5, lineHeight: 1.2 }}>{meta.title}</span>
              <span style={{ fontSize: 11, opacity: 0.78, lineHeight: 1.25 }}>{meta.blurb}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
