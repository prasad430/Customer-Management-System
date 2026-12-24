// Inline SVG icon set (no external requests — self-contained).
const s = { fill: 'currentColor' }

export const PeopleIcon = (p) => (
  <svg viewBox="0 0 93 57" width={p.size || 28} height={((p.size || 28) * 57) / 93} {...s} aria-hidden="true">
    <circle cx="46.5" cy="13" r="13" />
    <circle cx="17" cy="21" r="9.5" />
    <circle cx="76" cy="21" r="9.5" />
    <path d="M23 57v-9c0-12 10.5-18 23.5-18S70 36 70 48v9Z" />
    <path d="M0 55v-7c0-9 7.5-14.5 17-14.5 3.8 0 7 .8 9.8 2.4C21.5 40 19 45.5 19 53v2ZM93 55v-7c0-9-7.5-14.5-17-14.5-3.8 0-7 .8-9.8 2.4C71.5 40 74 45.5 74 53v2Z" />
  </svg>
)

export const GridIcon = (p) => (
  <svg viewBox="0 0 87 49" width={p.size || 40} height={((p.size || 40) * 49) / 87} {...s} aria-hidden="true">
    {[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => (
      <circle key={`${r}-${c}`} cx={5 + c * 19.25} cy={5 + r * 19.5} r={4.5} />
    )))}
  </svg>
)

export const UserIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} {...s} aria-hidden="true">
    <path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm0 2c-3.3 0-8 1.7-8 4v2h16v-2c0-2.3-4.7-4-8-4Z" />
  </svg>
)

export const PhoneIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} {...s} aria-hidden="true">
    <path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.4 11.4 0 0 0 .6 3.6 1 1 0 0 1-.25 1Z" />
  </svg>
)

export const PlusIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const ChevronIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m9 6 6 6-6 6" />
  </svg>
)

export const ListIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 20} height={p.size || 20} {...s} aria-hidden="true">
    <rect x="3" y="4" width="4" height="4" rx="1" />
    <rect x="10" y="5" width="11" height="2.4" rx="1.2" />
    <rect x="3" y="10" width="4" height="4" rx="1" />
    <rect x="10" y="11" width="11" height="2.4" rx="1.2" />
    <rect x="3" y="16" width="4" height="4" rx="1" />
    <rect x="10" y="17" width="11" height="2.4" rx="1.2" />
  </svg>
)

export const SearchIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
)

export const EditIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 14} height={p.size || 14} {...s} aria-hidden="true">
    <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75Z" />
  </svg>
)

export const TrashIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 14} height={p.size || 14} {...s} aria-hidden="true">
    <path d="M9 2.5h6L16 4h4v2.5H4V4h4ZM5.5 8h13l-1 12a2 2 0 0 1-2 1.8h-7a2 2 0 0 1-2-1.8Zm3.7 2.5V19h1.4v-8.5Zm4.2 0V19h1.4v-8.5Z" fillRule="evenodd" />
  </svg>
)

export const UserPlusIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 24} height={p.size || 24} {...s} aria-hidden="true">
    <circle cx="10" cy="8" r="4.2" />
    <path d="M10 13.6c-3.6 0-8 1.8-8 4.4v2.4h16V18c0-2.6-4.4-4.4-8-4.4Z" />
    <path d="M19 7.5v7M15.5 11h7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

export const CloudUpIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} {...s} aria-hidden="true">
    <path d="M19.4 10.1A7.5 7.5 0 0 0 5.3 8.1 6 6 0 0 0 6 20h13a5 5 0 0 0 .4-9.9Z" />
    <path d="M12 10v6.5M8.75 13.25h6.5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
  </svg>
)

export const MailFilledIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} {...s} aria-hidden="true">
    <path d="M4 4h16a2 2 0 0 1 2 2v.4l-10 6.2L2 6.4V6a2 2 0 0 1 2-2Zm18 4.8V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.8l10 6.2Z" />
  </svg>
)

export const HashIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <path d="M9.5 3 7 21M17 3l-2.5 18M4 8.5h17M3 15.5h17" />
  </svg>
)

export const GearIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 18} height={p.size || 18} fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="12" cy="12" r="5.5" strokeWidth="4" />
    <circle cx="12" cy="12" r="9" strokeWidth="3" strokeDasharray="3.6 3.47" />
  </svg>
)

// Decorative person illustration (right side of the Add Customer panel).
export const PersonArt = (p) => (
  <svg viewBox="80 250 770 640" width={p.size || 192} height={((p.size || 192) * 640) / 770} aria-hidden="true">
    <defs>
      <linearGradient id="art-shirt" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5b86ee" />
        <stop offset="1" stopColor="#2b45c8" />
      </linearGradient>
      <linearGradient id="art-leaf" x1="1" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#9ccf72" />
        <stop offset="1" stopColor="#1fae9c" />
      </linearGradient>
      <linearGradient id="art-petal" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#9a7fc4" />
        <stop offset="1" stopColor="#ffc2c4" />
      </linearGradient>
      <linearGradient id="art-plus" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ff6b93" />
        <stop offset="1" stopColor="#ff3d74" />
      </linearGradient>
    </defs>
    {/* soft halo */}
    <ellipse cx="400" cy="560" rx="240" ry="210" fill="#ffe0d2" opacity="0.7" />
    {/* leaves */}
    <ellipse cx="780" cy="720" rx="90" ry="140" fill="#cfe0f4" opacity="0.85" transform="rotate(35 780 720)" />
    <path d="M600 660C560 560 580 470 640 440c50 40 70 140 10 220Z" fill="#94c96b" />
    <path d="M630 700C640 540 740 420 858 380c20 150-60 300-190 340Z" fill="url(#art-leaf)" />
    <path d="M655 690C700 590 770 500 835 420" stroke="#d8f0cf" strokeWidth="6" fill="none" opacity="0.6" />
    <path d="M225 760C150 720 110 650 130 595c60 20 110 85 95 165Z" fill="url(#art-petal)" />
    <path d="M230 820C160 820 100 770 85 715c65-10 135 30 145 105Z" fill="url(#art-petal)" opacity="0.75" />
    {/* sweater */}
    <path d="M180 838c5-150 40-200 110-232l85-38h100l125 55c40 30 55 110 50 220-140 55-330 60-470-5Z" fill="url(#art-shirt)" />
    <path d="M262 700v150" stroke="#2a41b5" strokeWidth="7" opacity="0.5" />
    {/* neck and collar */}
    <path d="M368 530h108v78c-20 30-88 30-108 0Z" fill="#f79a62" />
    <path d="M370 558c25 45 80 35 106 5v25c-25 25-75 35-106 8Z" fill="#ee7d4c" />
    <path d="M362 598c20 45 100 48 122-2" stroke="#4a6ad8" strokeWidth="18" fill="none" strokeLinecap="round" />
    {/* head */}
    <circle cx="300" cy="452" r="26" fill="#ffad74" />
    <circle cx="510" cy="458" r="32" fill="#ffad74" />
    <path d="M305 395c0-80 45-110 100-110s92 30 92 110v45c0 80-55 130-100 130s-92-60-92-130Z" fill="#ffb57b" />
    {/* hair */}
    <path d="M298 425c-20-50-12-80-10-90-22-40 8-70 50-72 30-12 70-12 100-4 35 6 55 30 62 55 35 14 48 50 40 92-4 30-18 55-30 72l-12-50c-14 2-22-6-22-20-4-20-8-30-12-45-55 30-110 25-140 5-15 8-22 30-22 57Z" fill="#0e3a70" />
    {/* face */}
    <path d="M330 420q16-9 32-3M408 415q18-6 34 3" stroke="#d9774a" strokeWidth="7" strokeLinecap="round" fill="none" />
    <circle cx="345" cy="440" r="8" fill="#14355c" />
    <circle cx="424" cy="440" r="8" fill="#14355c" />
    <path d="M378 432 368 488q8 10 22 6" stroke="#e6885a" strokeWidth="6" strokeLinecap="round" fill="none" />
    <path d="M380 516q18 14 34-3-16 3-34 3Z" fill="#fff" stroke="#e6885a" strokeWidth="4" />
    {/* plus badge */}
    <circle cx="622" cy="758" r="118" fill="url(#art-plus)" />
    <path d="M622 706v104M570 758h104" stroke="#fff" strokeWidth="15" strokeLinecap="round" />
  </svg>
)

export const PinIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} {...s} aria-hidden="true">
    <path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.800 7-13a7 7 0 0 0-7-7Zm0 9.500a2.500 2.500 0 1 1 0-5 2.500 2.500 0 0 1 0 5Z" />
  </svg>
)

export const CarIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} {...s} aria-hidden="true">
    <path d="M18.900 6a1.500 1.500 0 0 0-1.400-1h-11A1.500 1.500 0 0 0 5.100 6L3 12v8a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h12v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-8ZM6.500 16a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3Zm11 0a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3ZM5 11l1.500-4.500h11L19 11Z" />
  </svg>
)

export const LogoutIcon = (p) => (
  <svg viewBox="0 0 24 24" width={p.size || 16} height={p.size || 16} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 4H5v16h4M15 8l4 4-4 4M19 12H9" />
  </svg>
)
