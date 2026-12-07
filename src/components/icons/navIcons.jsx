/**
 * Duit Mana? custom navigation icons — hand-authored duotone SVGs on a
 * 24x24 grid matching the app's visual language: rounded strokes, sky
 * (#A6DEF7) secondary shapes and a small pink (#F62088) highlight dot.
 *
 * The MAIN shape uses currentColor so it adapts to its surface:
 * white-ish on the indigo sidebar/bottom bar, indigo on white active
 * chips, ink on white cards. Accents stay fixed.
 */

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  xmlns: 'http://www.w3.org/2000/svg',
  'aria-hidden': true,
}

function Svg({ children, size = 20, className = '' }) {
  return (
    <svg {...base} width={size} height={size} className={className}>
      {children}
    </svg>
  )
}

/* Dashboard — rounded house with a coin slot. Pink coin dot. */
export function DashboardIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <path
        d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5Z"
        fill="currentColor"
      />
      <rect x="9" y="13" width="6" height="4.4" rx="1.4" fill="#A6DEF7" />
      <circle cx="12" cy="15.2" r="1.1" fill="#F62088" />
    </Svg>
  )
}

/* Expenses — receipt with a torn zig-zag bottom and a pink coin. */
export function ExpensesIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <path
        d="M6 3.5h12a1 1 0 0 1 1 1v15l-2.6-1.6-2.7 1.6-2.7-1.6L8.3 19.5 5.6 18l-.6.5v-14a1 1 0 0 1 1-1Z"
        fill="currentColor"
      />
      <rect x="8.4" y="7" width="7.2" height="1.6" rx="0.8" fill="#A6DEF7" />
      <rect x="8.4" y="10.4" width="4.8" height="1.6" rx="0.8" fill="#A6DEF7" />
      <circle cx="15.4" cy="14.6" r="2.1" fill="#F62088" />
      <path d="M14.6 14.6h1.6" stroke="#fff" strokeWidth="0.9" strokeLinecap="round" />
    </Svg>
  )
}

/* Groups — two overlapping persons; back person sky, front main color. */
export function GroupsIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <circle cx="15.4" cy="8.6" r="3.1" fill="#A6DEF7" />
      <path
        d="M10.6 13.4c3.2 0 5.4 1.7 5.4 4.1v2.4a.6.6 0 0 1-.6.6H6a.6.6 0 0 1-.6-.6v-2.4c0-2.4 2-4.1 5.2-4.1Z"
        fill="#A6DEF7"
      />
      <circle cx="9.4" cy="8.2" r="3.4" fill="currentColor" />
      <path
        d="M9.8 13.6c3.4 0 5.8 1.8 5.8 4.3v2a.6.6 0 0 1-.6.6H4.6a.6.6 0 0 1-.6-.6v-2c0-2.5 2.4-4.3 5.8-4.3Z"
        fill="currentColor"
      />
      <circle cx="18.2" cy="16.4" r="1.5" fill="#F62088" />
    </Svg>
  )
}

/* Community — chat bubble with a pink heart and sky sparks. */
export function CommunityIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <path
        d="M4 6.8A2.8 2.8 0 0 1 6.8 4h10.4A2.8 2.8 0 0 1 20 6.8v7.4a2.8 2.8 0 0 1-2.8 2.8H9.6L5.9 20a.7.7 0 0 1-1.1-.6l.1-3A2.8 2.8 0 0 1 4 14.2V6.8Z"
        fill="currentColor"
      />
      <path
        d="M12 14.6s-3.4-2-3.4-4.1c0-1.1.9-1.9 1.9-1.9.6 0 1.2.3 1.5.8.3-.5.9-.8 1.5-.8 1 0 1.9.8 1.9 1.9 0 2.1-3.4 4.1-3.4 4.1Z"
        fill="#F62088"
      />
      <circle cx="7.2" cy="8.2" r="1" fill="#A6DEF7" />
      <circle cx="16.8" cy="8.2" r="1" fill="#A6DEF7" />
    </Svg>
  )
}

/* Friends — two persons bridged by a pink spark. */
export function FriendsIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <circle cx="7.2" cy="7.8" r="3" fill="currentColor" />
      <path
        d="M2.8 19.4v-1.6c0-2.3 2-3.9 4.4-3.9 1 0 1.9.2 2.6.7-1.7 1-2.7 2.5-2.7 4.2v.6H3.4a.6.6 0 0 1-.6-.6Z"
        fill="currentColor"
      />
      <circle cx="16.8" cy="7.8" r="3" fill="#A6DEF7" />
      <path
        d="M21.2 19.4v-1.6c0-2.3-2-3.9-4.4-3.9-1 0-1.9.2-2.6.7 1.7 1 2.7 2.5 2.7 4.2v.6h3.7a.6.6 0 0 1 .6-.6Z"
        fill="#A6DEF7"
      />
      <path
        d="M9.8 12.2c.7-.6 1.6-.6 2.3 0l1.5 1.3"
        stroke="#F62088"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="12" cy="18" r="1.6" fill="#F62088" />
    </Svg>
  )
}

/* Analytics — bars with a rising pink trend line. */
export function AnalyticsIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <rect x="4" y="13" width="3.6" height="7" rx="1.3" fill="#A6DEF7" />
      <rect x="10.2" y="9" width="3.6" height="11" rx="1.3" fill="currentColor" />
      <rect x="16.4" y="5.5" width="3.6" height="14.5" rx="1.3" fill="currentColor" />
      <path
        d="M5.5 10.5 11 6.8l4.5 2.7 4-3.5"
        stroke="#F62088"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="19.6" cy="5.9" r="1.7" fill="#F62088" />
    </Svg>
  )
}

/* Profile — ID badge: person + lines, pink status dot. */
export function ProfileIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <rect x="4" y="4.5" width="16" height="15" rx="2.6" fill="currentColor" />
      <circle cx="9.4" cy="10" r="2.2" fill="#A6DEF7" />
      <path
        d="M6.2 15.8c.5-1.5 1.8-2.2 3.2-2.2s2.7.7 3.2 2.2"
        stroke="#A6DEF7"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      <rect x="14.2" y="8.6" width="4" height="1.5" rx="0.75" fill="#A6DEF7" />
      <rect x="14.2" y="11.4" width="4" height="1.5" rx="0.75" fill="#A6DEF7" />
      <circle cx="18.6" cy="17.6" r="1.6" fill="#F62088" />
    </Svg>
  )
}

/* Captures — notification bell with a coin inside: auto-captured
   payment notifications awaiting review. Pink alert dot. */
export function CapturesIcon({ size, className }) {
  return (
    <Svg size={size} className={className}>
      <path
        d="M12 3.4a5.4 5.4 0 0 1 5.4 5.4v3l1.3 2.3a.8.8 0 0 1-.7 1.2H6a.8.8 0 0 1-.7-1.2l1.3-2.3v-3A5.4 5.4 0 0 1 12 3.4Z"
        fill="currentColor"
      />
      <circle cx="12" cy="9.2" r="2" fill="#A6DEF7" />
      <path
        d="M10.4 15.6h3.2c0 1-.7 1.7-1.6 1.7s-1.6-.7-1.6-1.7Z"
        fill="#A6DEF7"
      />
      <circle cx="16.6" cy="4.6" r="1.7" fill="#F62088" />
    </Svg>
  )
}
