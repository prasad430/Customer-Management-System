import { useId } from 'react'

// Illustrated scenes for the luxury pages: every destination, car class and service has its own.
// They are drawn here so the pages need no image files, and they stand in until a real photograph is
// uploaded in Content Management (a listing's or a page's picture always replaces the drawing).
// All scenes are decorative (aria-hidden); the page text next to them carries the meaning.

const SKIES = {
  day: ['#3f8fd6', '#9fd0f0', '#f4ecd8'],
  dusk: ['#1f2759', '#a95a7d', '#f6b36b'],
  night: ['#030b1d', '#0a2347', '#1a4573'],
  mist: ['#6f8aa5', '#aebfcd', '#e8edef'],
  gold: ['#17284d', '#c8814d', '#fdd78d'],
}
// colours of the land for each time of day: far, middle, near, ground, wall, window glow
const LAND = {
  day: { far: '#86abc9', mid: '#5b8aa6', near: '#33607a', ground: '#2f5b45', wall: '#f1e9da', wall2: '#d9cdb8', roof: '#3a4350', win: '#bfe3f5', lit: false },
  dusk: { far: '#6a5a86', mid: '#473e6a', near: '#2a2748', ground: '#1f2036', wall: '#e5d3c2', wall2: '#bba597', roof: '#241f33', win: '#ffd27a', lit: true },
  night: { far: '#1d3558', mid: '#122848', near: '#0a1a33', ground: '#07142a', wall: '#2c3b57', wall2: '#1f2d46', roof: '#0e1a30', win: '#ffd27a', lit: true },
  mist: { far: '#9bb0c1', mid: '#7992a8', near: '#4f6d82', ground: '#3b5a4e', wall: '#eee6d8', wall2: '#d3c8b6', roof: '#47505b', win: '#d6e6ef', lit: false },
  gold: { far: '#7c5a5e', mid: '#533f58', near: '#2f2b4a', ground: '#211f38', wall: '#f0d9b5', wall2: '#cfae86', roof: '#2a2438', win: '#ffd27a', lit: true },
}

function rng(seed) {
  let s = (Math.abs(Math.floor(seed)) * 9301 + 49297) % 233280 || 1
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280 }
}

// a jagged mountain ridge, closed at the bottom
function ridge(r, y, amp, n = 12) {
  const w = 1600 / n
  let d = `M0 700 L0 ${y}`
  for (let i = 0; i <= n; i += 1) d += ` L${(i * w).toFixed(0)} ${(y - r() * amp).toFixed(0)}`
  return `${d} L1600 700Z`
}
// soft rolling hills
function hills(r, y, amp, n = 6) {
  const w = 1600 / n
  let d = `M0 700 L0 ${y}`
  for (let i = 0; i < n; i += 1) {
    d += ` Q${(i * w + w / 2).toFixed(0)} ${(y - r() * amp * 2).toFixed(0)} ${((i + 1) * w).toFixed(0)} ${(y - r() * amp * 0.6).toFixed(0)}`
  }
  return `${d} L1600 700Z`
}

function Sky({ id, tone, sun = true }) {
  const [a, b, c] = SKIES[tone]
  const night = tone === 'night'
  const r = rng(7)
  return (
    <>
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={a} /><stop offset="0.55" stopColor={b} /><stop offset="1" stopColor={c} />
        </linearGradient>
        <radialGradient id={`${id}sun`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={night ? '#eaf1ff' : '#fff6d2'} stopOpacity="0.95" />
          <stop offset="1" stopColor={night ? '#eaf1ff' : '#fff6d2'} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="700" fill={`url(#${id}sky)`} />
      {night && Array.from({ length: 46 }, (_, i) => (
        <circle key={i} cx={r() * 1600} cy={r() * 330} r={0.8 + r() * 1.6} fill="#fff" opacity={0.35 + r() * 0.6} />
      ))}
      {sun && (
        <>
          <circle cx={night ? 1240 : tone === 'day' ? 1290 : 380} cy={night ? 130 : tone === 'day' ? 120 : 400} r={night ? 120 : 210} fill={`url(#${id}sun)`} />
          {night && <circle cx="1240" cy="130" r="30" fill="#f4f7ff" />}
        </>
      )}
    </>
  )
}

function Pines({ r, y, count, size, fill, x0 = 0, x1 = 1600 }) {
  return Array.from({ length: count }, (_, i) => {
    const x = x0 + r() * (x1 - x0)
    const h = size * (0.7 + r() * 0.6)
    const w = h * 0.34
    const base = y + r() * 24
    return (
      <g key={i} fill={fill}>
        <path d={`M${x} ${base - h} L${x + w} ${base - h * 0.45} L${x + w * 0.55} ${base - h * 0.45} L${x + w * 1.1} ${base} L${x - w * 1.1} ${base} L${x - w * 0.55} ${base - h * 0.45} L${x - w} ${base - h * 0.45}Z`} />
      </g>
    )
  })
}

function Palm({ x, y, height, lean, scale = 1, color = '#0b1220' }) {
  const fronds = [[-150, -10], [-110, -60], [-50, -95], [20, -100], [90, -70], [140, -20], [100, 25], [-100, 30]]
  const tx = x + lean
  const ty = y - height
  return (
    <g stroke={color} fill="none" strokeLinecap="round">
      <path d={`M${x} ${y} Q${x + lean * 0.2} ${y - height * 0.55} ${tx} ${ty}`} strokeWidth={13 * scale} />
      {fronds.map(([dx, dy], i) => (
        <path key={i} d={`M${tx} ${ty} Q${tx + dx * 0.6 * scale} ${ty + dy * 1.5 * scale - 20 * scale} ${tx + dx * scale} ${ty + dy * scale + 30 * scale}`} strokeWidth={7 * scale} />
      ))}
    </g>
  )
}

function Windows({ items, land, id }) {
  return items.map(([x, y, w, h], i) => (
    <g key={i}>
      <rect x={x} y={y} width={w} height={h} fill={land.lit ? land.win : `url(#${id}glass)`} opacity={land.lit ? 0.95 : 0.92} />
      <rect x={x} y={y} width={w} height={h} fill="none" stroke={land.roof} strokeWidth="4" />
      <path d={`M${x + w / 2} ${y} V${y + h} M${x} ${y + h * 0.5} H${x + w}`} stroke={land.roof} strokeWidth="2.5" opacity="0.7" />
    </g>
  ))
}

function Glass({ id }) {
  return (
    <defs>
      <linearGradient id={`${id}glass`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#d9f0fb" /><stop offset="1" stopColor="#5d93b5" />
      </linearGradient>
      <linearGradient id={`${id}pool`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#4cc3d6" /><stop offset="1" stopColor="#1d7d93" />
      </linearGradient>
    </defs>
  )
}

function Villa({ x, y, s = 1, land, id }) {
  const w = [[30, -215, 70, 170], [125, -215, 70, 170], [220, -215, 70, 170], [315, -215, 80, 170],
    [150, -395, 80, 95], [250, -395, 80, 95], [350, -395, 70, 95]]
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <Glass id={id} />
      <rect x="0" y="-250" width="430" height="250" fill={land.wall2} />
      <rect x="-26" y="-286" width="482" height="38" fill={land.roof} />
      <rect x="120" y="-420" width="330" height="136" fill={land.wall} />
      <rect x="98" y="-442" width="376" height="26" fill={land.roof} />
      <rect x="440" y="-250" width="130" height="250" fill={land.wall} opacity="0.92" />
      <rect x="430" y="-272" width="160" height="26" fill={land.roof} />
      <Windows items={w} land={land} id={id} />
      <rect x="455" y="-200" width="82" height="200" fill={land.lit ? land.win : '#6f4b33'} opacity="0.9" />
      <rect x="-26" y="-4" width="620" height="10" fill={land.roof} />
    </g>
  )
}

// ------------------------------------------------------------------ cars

const CARS = {
  sedan: {
    body: 'M8 -34 C8 -50 22 -56 60 -62 L112 -66 L150 -102 C160 -112 176 -116 196 -116 L262 -116 C288 -116 306 -108 322 -90 L346 -66 L392 -60 C408 -56 414 -48 414 -36 L414 -24 L8 -24Z',
    glass: 'M158 -98 L192 -107 L258 -107 C276 -107 290 -100 302 -87 L314 -72 L134 -72Z', pillar: [226, -108, 8, 38], wheels: [96, 330], r: 33,
  },
  hatchback: {
    body: 'M10 -34 L10 -76 C10 -92 22 -100 42 -104 L116 -116 C132 -118 140 -122 148 -130 C156 -138 170 -142 190 -142 L268 -142 C292 -142 306 -132 316 -118 L340 -70 L394 -62 C408 -58 414 -50 414 -38 L414 -24 L10 -24Z',
    glass: 'M162 -128 L190 -134 L262 -134 C278 -134 288 -126 296 -114 L312 -78 L128 -86 C140 -108 150 -122 162 -128Z', pillar: [222, -134, 8, 50], wheels: [96, 326], r: 33,
  },
  suv: {
    body: 'M8 -38 L8 -96 C8 -108 16 -114 30 -116 L108 -122 L150 -156 C156 -162 164 -164 176 -164 L304 -164 C320 -164 330 -158 338 -146 L364 -110 L398 -102 C410 -98 414 -90 414 -78 L414 -30 L8 -30Z',
    glass: 'M158 -150 L180 -156 L302 -156 C314 -156 322 -152 328 -143 L346 -112 L122 -112Z', pillar: [236, -156, 9, 44], wheels: [98, 328], r: 38,
  },
  muv: {
    body: 'M8 -38 L8 -92 C8 -106 16 -112 32 -114 L96 -120 L142 -156 C150 -162 160 -164 172 -164 L316 -164 C330 -164 340 -158 348 -146 L372 -108 L400 -100 C411 -96 414 -88 414 -76 L414 -30 L8 -30Z',
    glass: 'M150 -150 L172 -156 L314 -156 C326 -156 334 -151 340 -142 L358 -110 L112 -112Z', pillar: [210, -156, 8, 44], wheels: [98, 332], r: 36,
  },
  luxury: {
    body: 'M6 -30 C6 -46 20 -52 62 -58 L120 -62 L170 -98 C182 -108 200 -110 220 -110 L282 -110 C306 -110 322 -102 338 -84 L360 -62 L400 -57 C412 -54 416 -46 416 -34 L416 -22 L6 -22Z',
    glass: 'M174 -92 L212 -101 L280 -101 C298 -101 310 -95 322 -82 L334 -68 L146 -68Z', pillar: [244, -102, 7, 34], wheels: [100, 336], r: 34,
  },
}

export function Car({ kind = 'sedan', color = '#1b2a41', x = 0, y = 0, s = 1, lights = false, flip = false }) {
  const c = CARS[kind] ?? CARS.sedan
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s}) ${flip ? 'translate(-420 0)' : ''}`}>
      <ellipse cx="212" cy="2" rx="215" ry="9" fill="#000" opacity="0.35" />
      <path d={c.body} fill={color} />
      <path d={c.body} fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="2" />
      <path d={c.glass} fill="#0d1a2b" opacity="0.92" />
      <path d={c.glass} fill="#8fc3e6" opacity="0.22" />
      <rect x={c.pillar[0]} y={c.pillar[1]} width={c.pillar[2]} height={c.pillar[3]} fill={color} />
      <rect x="398" y="-62" width="14" height="9" rx="3" fill={lights ? '#fff6c8' : '#e9eef2'} />
      <rect x="6" y="-62" width="9" height="7" rx="2" fill="#c2392b" />
      {c.wheels.map((wx) => (
        <g key={wx}>
          <circle cx={wx} cy={-c.r + 4} r={c.r + 5} fill="#070b11" />
          <circle cx={wx} cy={-c.r + 4} r={c.r} fill="#10151d" />
          <circle cx={wx} cy={-c.r + 4} r={c.r * 0.58} fill="#aab4bf" />
          <circle cx={wx} cy={-c.r + 4} r={c.r * 0.22} fill="#10151d" />
        </g>
      ))}
      {lights && <path d="M414 -56 L760 -120 L760 10 L414 -40Z" fill="#fff3b0" opacity="0.16" />}
    </g>
  )
}

// ------------------------------------------------------------------ scenes

function Road({ y = 700, color = '#1a2230', line = '#f5b82e' }) {
  return (
    <>
      <path d={`M0 ${y} L0 560 L1600 560 L1600 ${y}Z`} fill={color} />
      <path d="M0 560 L1600 560" stroke="#fff" strokeOpacity="0.2" strokeWidth="3" />
      {Array.from({ length: 9 }, (_, i) => (
        <rect key={i} x={40 + i * 190} y="625" width="110" height="9" rx="3" fill={line} opacity="0.85" />
      ))}
    </>
  )
}

function City({ r, y, land, count = 22 }) {
  let x = -20
  const out = []
  for (let i = 0; i < count && x < 1620; i += 1) {
    const w = 50 + r() * 70
    const h = 80 + r() * 200
    out.push(<rect key={`b${i}`} x={x} y={y - h} width={w} height={h} fill={land.mid} />)
    if (land.lit) {
      for (let wy = y - h + 14; wy < y - 14; wy += 26) {
        for (let wx = x + 10; wx < x + w - 14; wx += 20) {
          if (r() > 0.45) out.push(<rect key={`w${i}-${wx}-${wy}`} x={wx} y={wy} width="8" height="12" fill={land.win} opacity="0.85" />)
        }
      }
    }
    x += w + 6 + r() * 12
  }
  return out
}

function Scene_({ name, tone, seed, id }) {
  const land = LAND[tone]
  const r = rng(seed + name.length * 13)
  const sky = <Sky id={id} tone={tone} sun={name !== 'luxury'} />
  const mist = (
    <>
      <defs>
        <linearGradient id={`${id}mist`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity="0.5" />
        </linearGradient>
      </defs>
      <rect x="0" y="380" width="1600" height="130" fill={`url(#${id}mist)`} />
    </>
  )

  switch (name) {
    case 'shimla':
    case 'manali': {
      const peaks = [[260, 470, 520, 300], [700, 450, 620, 360], [1180, 470, 560, 320], [1520, 480, 420, 250]]
      return (
        <>
          {sky}
          {peaks.map(([x, y, w, h], i) => (
            <g key={i}>
              <path d={`M${x - w / 2} ${y} L${x} ${y - h} L${x + w / 2} ${y}Z`} fill={land.far} />
              <path d={`M${x - w * 0.17} ${y - h * 0.66} L${x} ${y - h} L${x + w * 0.17} ${y - h * 0.66} L${x + w * 0.08} ${y - h * 0.58} L${x} ${y - h * 0.68} L${x - w * 0.08} ${y - h * 0.57}Z`} fill="#f4f8fb" opacity="0.95" />
            </g>
          ))}
          <path d={ridge(r, 480, 70, 14)} fill={land.mid} />
          {mist}
          <path d={hills(r, 560, 50, 5)} fill={land.near} />
          <Pines r={r} y={600} count={60} size={130} fill={land.ground} />
          {name === 'shimla' && (
            <g transform="translate(1010 470)">
              <rect x="0" y="-70" width="150" height="75" fill={land.wall} />
              <path d="M-12 -70 L75 -135 L162 -70Z" fill={land.roof} />
              <rect x="150" y="-150" width="46" height="155" fill={land.wall2} />
              <path d="M146 -150 L173 -235 L200 -150Z" fill={land.roof} />
              <rect x="170" y="-248" width="5" height="26" fill={land.roof} />
              <rect x="164" y="-240" width="17" height="5" fill={land.roof} />
              {[22, 62, 102].map((wx) => <path key={wx} d={`M${wx} -8 L${wx} -45 Q${wx + 11} -62 ${wx + 22} -45 L${wx + 22} -8Z`} fill={land.lit ? land.win : '#4d6678'} />)}
            </g>
          )}
          <Pines r={r} y={690} count={26} size={230} fill="#10231d" />
        </>
      )
    }
    case 'delhi': {
      return (
        <>
          {sky}
          <path d={hills(r, 510, 10, 8)} fill={land.far} />
          {/* a fort wall with domes */}
          <g fill={land.mid}>
            <rect x="0" y="440" width="640" height="90" />
            {Array.from({ length: 24 }, (_, i) => <rect key={i} x={i * 27 + 4} y="428" width="14" height="14" />)}
            {[90, 300, 520].map((x) => (<g key={x}><rect x={x} y="380" width="60" height="70" /><path d={`M${x - 4} 380 Q${x + 30} 320 ${x + 64} 380Z`} /><rect x={x + 28} y="316" width="4" height="14" /></g>))}
          </g>
          <rect x="0" y="520" width="1600" height="180" fill={land.ground} />
          <path d="M700 700 L760 520 L1120 520 L1180 700Z" fill="#d6c3a5" opacity="0.28" />
          {/* the arch */}
          <g transform="translate(940 520)">
            <rect x="-170" y="-60" width="340" height="60" fill={land.wall2} />
            <rect x="-150" y="-300" width="300" height="250" fill={land.wall} />
            <rect x="-165" y="-330" width="330" height="40" fill={land.wall2} />
            <rect x="-150" y="-350" width="300" height="20" fill={land.wall} />
            <path d="M-70 -50 L-70 -190 Q0 -270 70 -190 L70 -50Z" fill="#1c1626" opacity="0.88" />
            <path d="M-52 -50 L-52 -184 Q0 -240 52 -184 L52 -50Z" fill={land.lit ? '#f9c870' : '#7c6a8f'} opacity="0.55" />
            <rect x="-6" y="-390" width="12" height="40" fill={land.wall2} />
            <path d="M-12 -392 Q0 -430 12 -392Z" fill="#f5b82e" />
          </g>
          {[330, 1400, 1530].map((x, i) => <g key={x}><rect x={x - 7} y="530" width="14" height="70" fill="#10181f" /><circle cx={x} cy="500" r={52 - i * 6} fill="#17303a" /></g>)}
        </>
      )
    }
    case 'hyderabad': {
      const minaret = (x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <rect x="-16" y="210" width="32" height="300" fill={land.wall} />
          <rect x="-22" y="260" width="44" height="10" fill={land.wall2} />
          <rect x="-22" y="340" width="44" height="10" fill={land.wall2} />
          <rect x="-22" y="210" width="44" height="12" fill={land.wall2} />
          <path d="M-14 210 Q0 150 14 210Z" fill={land.wall2} />
          <path d="M-5 168 Q0 140 5 168Z" fill="#f5b82e" />
          <rect x="-1.5" y="132" width="3" height="20" fill={land.wall2} />
        </g>
      )
      return (
        <>
          {sky}
          <City r={r} y={520} land={land} />
          <rect x="0" y="515" width="1600" height="190" fill={land.ground} />
          <g transform="translate(800 0)">
            <rect x="-250" y="330" width="500" height="190" fill={land.wall} />
            <rect x="-250" y="318" width="500" height="18" fill={land.wall2} />
            <rect x="-240" y="290" width="480" height="30" fill={land.wall} />
            {Array.from({ length: 24 }, (_, i) => <rect key={i} x={-238 + i * 20} y="278" width="10" height="14" fill={land.wall} />)}
            {[-130, 0, 130].map((x) => (
              <g key={x}>
                <path d={`M${x - 36} 520 L${x - 36} 410 Q${x} 340 ${x + 36} 410 L${x + 36} 520Z`} fill="#1a1326" opacity="0.9" />
                <path d={`M${x - 26} 520 L${x - 26} 414 Q${x} 364 ${x + 26} 414 L${x + 26} 520Z`} fill={land.lit ? '#f8c36d' : '#6d5a78'} opacity="0.5" />
              </g>
            ))}
            {[-100, 100].map((x) => <rect key={x} x={x - 11} y="352" width="22" height="34" fill="#1a1326" opacity="0.7" />)}
            <path d="M-90 278 Q-90 232 0 232 Q90 232 90 278Z" fill={land.wall2} />
            {minaret(-270)}{minaret(-100)}{minaret(100)}{minaret(270)}
          </g>
          <path d="M0 640 L1600 640 L1600 700 L0 700Z" fill="#0d0b17" opacity="0.8" />
        </>
      )
    }
    case 'dehradun': {
      return (
        <>
          {sky}
          <path d={ridge(r, 430, 120, 10)} fill={land.far} />
          {mist}
          <path d={hills(r, 500, 55, 5)} fill="#4d8a62" />
          <path d={hills(r, 560, 45, 7)} fill="#3a7552" />
          <path d="M0 640 Q400 600 800 630 T1600 610 L1600 700 L0 700Z" fill="#5db0c7" opacity="0.75" />
          <path d={hills(r, 690, 22, 4)} fill="#2a5a40" />
          <g transform="translate(1180 560)">
            <rect x="-26" y="-190" width="52" height="190" fill={land.wall} />
            <path d="M-32 -190 L0 -250 L32 -190Z" fill={land.roof} />
            <circle cx="0" cy="-150" r="17" fill="#fff" stroke={land.roof} strokeWidth="4" />
            <path d="M0 -163 L0 -150 L9 -146" stroke={land.roof} strokeWidth="3" fill="none" />
            <rect x="-120" y="-60" width="94" height="60" fill={land.wall2} />
            <rect x="26" y="-48" width="110" height="48" fill={land.wall} />
          </g>
          <Pines r={r} y={690} count={34} size={200} fill="#17432c" />
        </>
      )
    }
    case 'chandigarh': {
      return (
        <>
          {sky}
          <path d={ridge(r, 440, 90, 9)} fill={land.far} />
          <rect x="0" y="520" width="1600" height="180" fill="#2f7f9a" />
          <rect x="0" y="520" width="1600" height="180" fill="#fff" opacity="0.06" />
          <g transform="translate(560 520)">
            <rect x="-260" y="-110" width="520" height="30" fill={land.wall} />
            <rect x="-300" y="-80" width="600" height="80" fill={land.wall2} />
            {Array.from({ length: 14 }, (_, i) => <rect key={i} x={-280 + i * 41} y="-74" width="14" height="60" fill={land.roof} opacity="0.7" />)}
            <rect x="120" y="-330" width="110" height="224" fill={land.wall} />
            {Array.from({ length: 10 }, (_, i) => <rect key={i} x="130" y={-320 + i * 21} width="90" height="9" fill={land.lit ? land.win : '#5d8196'} opacity="0.8" />)}
          </g>
          <g transform="translate(1180 520)">
            <rect x="-9" y="-260" width="18" height="260" fill="#c0392b" />
            <path d="M-50 -290 Q-40 -350 -10 -340 L-6 -276 L6 -276 L10 -340 Q40 -350 50 -290 L30 -262 L-30 -262Z" fill="#c0392b" />
          </g>
          <path d="M0 560 L1600 560 L1600 700 L0 700Z" fill="#2f7f9a" opacity="0.55" />
          <rect x="300" y="580" width="300" height="5" fill="#fff" opacity="0.3" />
          <rect x="880" y="610" width="400" height="5" fill="#fff" opacity="0.25" />
          <path d={hills(r, 700, 12, 6)} fill="#2d6a4a" />
          <Pines r={r} y={700} count={14} size={150} fill="#17432c" />
        </>
      )
    }
    case 'beach':
    case 'backwater': {
      const beach = name === 'beach'
      return (
        <>
          {sky}
          <rect x="0" y="470" width="1600" height="230" fill={beach ? '#1d6d8a' : '#2a7f73'} />
          <rect x="0" y="470" width="1600" height="3" fill="#fff" opacity="0.5" />
          {Array.from({ length: 12 }, (_, i) => <rect key={i} x={r() * 1500} y={500 + r() * 170} width={60 + r() * 140} height="4" rx="2" fill="#fff" opacity="0.22" />)}
          <circle cx="380" cy="470" r="95" fill="#ffe3a0" opacity="0.5" />
          {beach && <path d="M0 640 Q300 600 700 625 T1600 610 L1600 700 L0 700Z" fill="#e8cf9d" />}
          {!beach && (
            <g transform="translate(900 560)">
              <path d="M-170 0 L-140 -46 L150 -46 L190 0Z" fill="#3b2a1d" />
              <path d="M-130 -46 Q0 -130 140 -46Z" fill="#d9b36a" />
              <rect x="-90" y="-62" width="170" height="16" fill="#5a3d27" />
              <path d="M-170 0 L190 0 L170 22 L-150 22Z" fill="#1d1511" opacity="0.7" />
            </g>
          )}
          <Palm x={170} y={690} height={420} lean={60} color={tone === 'day' ? '#14352a' : '#0a1220'} />
          <Palm x={1420} y={700} height={470} lean={-50} color={tone === 'day' ? '#14352a' : '#0a1220'} />
          <Palm x={1560} y={700} height={300} lean={-30} scale={0.8} color={tone === 'day' ? '#14352a' : '#0a1220'} />
        </>
      )
    }
    case 'airport': {
      return (
        <>
          {sky}
          <path d="M120 300 Q600 210 1100 120" stroke="#fff" strokeOpacity="0.5" strokeWidth="5" strokeDasharray="4 18" strokeLinecap="round" fill="none" />
          <g transform="translate(1130 100) rotate(-14)" fill="#f4f7fb">
            <path d="M0 24 L120 8 L160 0 L120 -8 L0 -24 L-10 -4 L-10 4Z" />
            <path d="M40 8 L-30 80 L-14 84 L70 10Z" /><path d="M40 -8 L-30 -80 L-14 -84 L70 -10Z" />
            <path d="M-6 6 L-34 30 L-26 32 L0 10Z" /><path d="M-6 -6 L-34 -30 L-26 -32 L0 -10Z" />
          </g>
          <rect x="0" y="500" width="1600" height="200" fill="#1b2233" />
          <rect x="140" y="400" width="760" height="100" fill={land.wall} /><rect x="140" y="390" width="760" height="14" fill={land.roof} />
          {Array.from({ length: 14 }, (_, i) => <rect key={i} x={160 + i * 53} y="420" width="40" height="60" fill={land.lit ? land.win : '#7fa7c0'} opacity="0.85" />)}
          <Road y={700} color="#141a27" />
          <Car kind="sedan" color="#f4f1ea" x={760} y={640} s={1.15} lights={land.lit} />
        </>
      )
    }
    case 'assist': {
      return (
        <>
          {sky}
          <City r={r} y={560} land={land} count={26} />
          <rect x="0" y="555" width="1600" height="145" fill={land.ground} />
          {[1, 2, 3].map((i) => <circle key={i} cx="800" cy="330" r={60 + i * 55} fill="none" stroke="#f5b82e" strokeOpacity={0.5 - i * 0.12} strokeWidth="3" />)}
          <g transform="translate(800 330)">
            <path d="M0 70 C-48 6 -48 -14 -48 -26 A48 48 0 0 1 48 -26 C48 -14 48 6 0 70Z" fill="#f5b82e" />
            <circle cx="0" cy="-26" r="17" fill="#071b38" />
          </g>
        </>
      )
    }
    case 'tour': {
      return (
        <>
          {sky}
          <path d={ridge(r, 460, 190, 9)} fill={land.far} />
          {mist}
          <path d={ridge(r, 540, 90, 12)} fill={land.mid} />
          <rect x="0" y="590" width="1600" height="110" fill="#2e7f98" />
          <path d="M0 590 L1600 590" stroke="#fff" strokeOpacity="0.35" strokeWidth="3" />
          <path d="M200 400 Q640 250 1180 190" stroke="#fff" strokeOpacity="0.55" strokeWidth="4" strokeDasharray="3 16" strokeLinecap="round" fill="none" />
          <g transform="translate(1190 186) rotate(-18)" fill="#fff"><path d="M0 14 L70 4 L96 0 L70 -4 L0 -14 L-6 -2 L-6 2Z" /><path d="M24 4 L-18 48 L-8 50 L42 6Z" /><path d="M24 -4 L-18 -48 L-8 -50 L42 -6Z" /></g>
          <Pines r={r} y={640} count={26} size={150} fill="#10311f" />
        </>
      )
    }
    case 'luxury': {
      return (
        <>
          {sky}
          <defs>
            <radialGradient id={`${id}spot`} cx="0.5" cy="0" r="0.8">
              <stop offset="0" stopColor="#f5d58a" stopOpacity="0.55" /><stop offset="1" stopColor="#f5d58a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${id}floor`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#101b30" /><stop offset="1" stopColor="#050b17" />
            </linearGradient>
          </defs>
          <rect y="0" width="1600" height="700" fill="#050c1a" />
          <path d="M520 0 L1080 0 L1500 640 L100 640Z" fill={`url(#${id}spot)`} />
          <rect y="560" width="1600" height="140" fill={`url(#${id}floor)`} />
          <rect y="560" width="1600" height="2" fill="#f5b82e" opacity="0.55" />
          <g opacity="0.28" transform="translate(560 1190) scale(1.4 -0.45)"><Car kind="luxury" color="#0a0f1a" /></g>
          <Car kind="luxury" color="#0b1424" x={560} y={640} s={1.4} lights />
        </>
      )
    }
    case 'chauffeur': {
      return (
        <>
          {sky}
          <City r={r} y={520} land={land} count={26} />
          <rect x="0" y="515" width="1600" height="185" fill="#171d2c" />
          <Road y={700} color="#10151f" />
          {[160, 520, 1180, 1500].map((x) => <g key={x}><rect x={x} y="400" width="6" height="130" fill="#0b0f18" /><circle cx={x + 3} cy="396" r="9" fill="#ffd98a" /><circle cx={x + 3} cy="396" r="36" fill="#ffd98a" opacity="0.12" /></g>)}
          <Car kind="sedan" color="#0d1624" x={600} y={650} s={1.3} lights />
        </>
      )
    }
    case 'selfdrive': {
      return (
        <>
          {sky}
          <path d={ridge(r, 450, 170, 9)} fill={land.far} />
          <path d={ridge(r, 520, 100, 11)} fill={land.mid} />
          <path d="M-40 700 L760 470 L860 470 L1700 700Z" fill="#251f2f" />
          <path d="M800 470 L800 700" stroke="#f5b82e" strokeOpacity="0.8" strokeWidth="7" strokeDasharray="30 26" />
          <Pines r={r} y={560} count={28} size={130} fill="#16251f" x0={0} x1={560} />
          <Pines r={r} y={560} count={28} size={130} fill="#16251f" x0={1100} x1={1600} />
          <Car kind="suv" color="#9a6b3b" x={620} y={660} s={1.25} />
        </>
      )
    }
    case 'road': {
      return (
        <>
          {sky}
          <path d={ridge(r, 450, 150, 10)} fill={land.far} />
          <path d={hills(r, 540, 40, 6)} fill={land.mid} />
          <rect y="540" width="1600" height="160" fill="#2f5b45" />
          <Road y={700} color="#1c2433" />
          <Car kind="sedan" color="#162a47" x={420} y={650} s={1.25} />
          <Car kind="hatchback" color="#c0392b" x={1050} y={620} s={0.85} />
        </>
      )
    }
    case 'villa':
    default: {
      return (
        <>
          {sky}
          <path d={hills(r, 470, 16, 8)} fill={land.far} />
          <rect x="0" y="470" width="1600" height="230" fill={land.ground} />
          <Villa x={820} y={540} s={0.9} land={land} id={id} />
          <rect x="800" y="548" width="540" height="110" rx="6" fill={`url(#${id}pool)`} opacity="0.92" />
          <rect x="830" y="566" width="130" height="5" rx="2" fill="#fff" opacity="0.35" />
          <rect x="1050" y="604" width="200" height="5" rx="2" fill="#fff" opacity="0.28" />
          <Palm x={170} y={690} height={420} lean={55} color={tone === 'day' ? '#14352a' : '#0a1220'} />
          <Palm x={420} y={700} height={470} lean={-35} color={tone === 'day' ? '#14352a' : '#0a1220'} />
          <Palm x={1500} y={700} height={360} lean={-40} scale={0.85} color={tone === 'day' ? '#14352a' : '#0a1220'} />
        </>
      )
    }
  }
}

// name: which scene. tone: day, dusk, night, mist or gold. seed: another view of the same place.
export default function Scene({ name = 'villa', tone = 'dusk', seed = 1, className = '' }) {
  const id = `sc${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const safeTone = LAND[tone] ? tone : 'dusk'
  return (
    <svg className={`lux-scene ${className}`.trim()} viewBox="0 0 1600 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <Scene_ name={name} tone={safeTone} seed={seed} id={id} />
    </svg>
  )
}

// A car on a soft stage, for the vehicle cards.
export function CarArt({ kind, color, className = '' }) {
  const id = `ca${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <svg className={`lux-carart ${className}`.trim()} viewBox="0 0 520 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#10305a" /><stop offset="1" stopColor="#071b38" />
        </linearGradient>
        <radialGradient id={`${id}glow`} cx="0.5" cy="0.9" r="0.6">
          <stop offset="0" stopColor="#f5b82e" stopOpacity="0.28" /><stop offset="1" stopColor="#f5b82e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="520" height="280" fill={`url(#${id}bg)`} />
      <rect width="520" height="280" fill={`url(#${id}glow)`} />
      <rect y="236" width="520" height="44" fill="#050f21" />
      <Car kind={kind} color={color} x={50} y={238} s={1.0} />
    </svg>
  )
}
