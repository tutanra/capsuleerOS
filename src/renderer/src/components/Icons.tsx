import type { ModuleId } from '../types'

type IconProps = { id: ModuleId }

const solid = {
  fill: 'currentColor',
  stroke: 'none'
}

/** EVE ISK: serif Ƶ; Z slightly thinner so the mid stroke stays readable. */
function IskGlyph({ bold = false }: { bold?: boolean } = {}) {
  const z = bold ? 2.15 : 1.9
  const bar = bold ? 2.35 : 2.15
  return (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth={z}
      strokeLinecap="butt"
      strokeLinejoin="miter"
    >
      <path d="M6.2 5.4h11.6L6.2 18.6h11.6" />
      <path d="M6.2 5.4v2.2" />
      <path d="M17.8 18.6v-2.2" />
      <path strokeWidth={bar} d="M9.7 12h4.6" />
    </g>
  )
}

export function IskIcon({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ?? 'isk-icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <IskGlyph />
    </svg>
  )
}

export function ModuleIcon({ id }: IconProps) {
  const common = {
    width: 22,
    height: 22,
    viewBox: '0 0 24 24',
    ...solid
  }

  if (id === 'overview') {
    return (
      <svg {...common}>
        <circle cx="12" cy="7.6" r="3.4" />
        <path d="M5.2 19.8c1.1-3.6 3.5-5.4 6.8-5.4s5.7 1.8 6.8 5.4H5.2z" />
      </svg>
    )
  }

  if (id === 'skills') {
    return (
      <svg {...common}>
        <rect x="4.2" y="14.2" width="3.6" height="5.6" rx="0.5" />
        <rect x="10.2" y="9.2" width="3.6" height="10.6" rx="0.5" />
        <rect x="16.2" y="4.2" width="3.6" height="15.6" rx="0.5" />
      </svg>
    )
  }

  if (id === 'inventory') {
    // Open isometric crate (official inventory silhouette)
    return (
      <svg {...common}>
        <path d="M12 3.4 4 7.5v1.7l8 4 8-4V7.5L12 3.4z" opacity="0.95" />
        <path d="M4 9.2v8.6L12 22v-8.6L4 9.2z" opacity="0.75" />
        <path d="M12 13.4V22l8-4.2V9.2l-8 4.2z" opacity="0.55" />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          d="M4 7.5 12 3.4l8 4.1M12 11.5V22"
        />
      </svg>
    )
  }

  if (id === 'prices') {
    return (
      <svg {...common}>
        <rect x="4" y="11" width="4" height="9" rx="0.5" />
        <rect x="10" y="6.5" width="4" height="13.5" rx="0.5" />
        <rect x="16" y="3.5" width="4" height="16.5" rx="0.5" />
      </svg>
    )
  }

  if (id === 'market') {
    return (
      <svg {...common}>
        <path opacity="0.35" d="M3.5 17.2 7.2 12l3.6 2.6 4.2-6.4 4.5 1.8V19H3.5z" />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.5 17.2 7.2 12l3.6 2.6 4.2-6.4 4.5 1.8"
        />
        <circle cx="19.5" cy="9.8" r="1.35" />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          d="M3.5 20h17"
        />
      </svg>
    )
  }

  if (id === 'wiki') {
    return (
      <svg
        width={22}
        height={22}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="8" />
        <ellipse cx="12" cy="12" rx="3.2" ry="8" />
        <path d="M4.2 12h15.6M5.4 8h13.2M5.4 16h13.2" />
      </svg>
    )
  }

  if (id === 'industry') {
    // Factory: chimney + sawtooth roof + windows
    return (
      <svg {...common}>
        <path d="M4 20V9h2.3V5.2h2.1V9H10l2.2-3 2.2 3 2.2-3 2.2 3H20v11H4zm9.4-6.4h2.3v3.6h-2.3v-3.6zm-4.5 0H11v3.6H8.9v-3.6z" />
      </svg>
    )
  }

  if (id === 'planetary') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="5.1" />
        <ellipse
          cx="12"
          cy="12"
          rx="9.2"
          ry="3.1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          transform="rotate(-28 12 12)"
        />
      </svg>
    )
  }

  if (id === 'kills') {
    return (
      <svg {...common}>
        <path d="M12 3.4c-3.7 0-6.6 2.7-6.6 6.2 0 2.3 1.2 4.2 3.1 5.3v2.3h7v-2.3c1.9-1.1 3.1-3 3.1-5.3 0-3.5-2.9-6.2-6.6-6.2z" />
        <circle cx="9.4" cy="9.4" r="1.35" fill="#07090d" />
        <circle cx="14.6" cy="9.4" r="1.35" fill="#07090d" />
        <path d="M10.2 13.3h3.6v1.5h-3.6z" fill="#07090d" />
        <path d="M8.4 18.4h7.2v2.2H8.4z" />
      </svg>
    )
  }

  if (id === 'appraisal') {
    return (
      <svg {...common}>
        <path d="M7.2 3.6h9.6l2.6 2.6V20.4H4.6V6.2L7.2 3.6zm1.1 1.8L6.4 7.3h11.2l-1.9-1.9H8.3z" />
        <path d="M8 10.2h8v1.5H8zm0 3.2h8v1.5H8zm0 3.2h5.4v1.5H8z" fill="#07090d" />
      </svg>
    )
  }

  if (id === 'settings') {
    return (
      <svg {...common} fillRule="evenodd">
        <path d="M19.4 13.1a7.6 7.6 0 0 0 0-2.2l2-1.55-1.9-3.3-2.4.7a7.7 7.7 0 0 0-1.9-1.1L14.8 2h-3.8l-.4 2.65a7.7 7.7 0 0 0-1.9 1.1l-2.4-.7-1.9 3.3 2 1.55a7.6 7.6 0 0 0 0 2.2l-2 1.55 1.9 3.3 2.4-.7a7.7 7.7 0 0 0 1.9 1.1L11 22h3.8l.4-2.65a7.7 7.7 0 0 0 1.9-1.1l2.4.7 1.9-3.3-2-1.55zM12 15.4a3.4 3.4 0 1 1 0-6.8 3.4 3.4 0 0 1 0 6.8z" />
      </svg>
    )
  }

  return (
    <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden="true">
      <IskGlyph bold />
    </svg>
  )
}
