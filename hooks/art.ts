// The Neon Grid skin's drawings: SVG strings, animated with CSS and SMIL
// inside the SVG (the app draws them as images; no script runs).

// night-city black, acid yellow frame, cyan machines, pink people
export const C = {
  bg: '#08080f',
  section: '#100e1acc', // a little see-through, so the byte rain shows
  card: '#18152a',
  cardOpen: '#211c3a',
  line: '#2c2846',
  text: '#f1efe6',
  muted: '#8e8aa8',
  yellow: '#f3e600', // the frame: headings, the ticker, project bars
  cyan: '#00eaff', // machines at work
  pink: '#ff2a7a', // you are needed
  red: '#ff4b2b', // stuck
}

export type Look = 'stuck' | 'need' | 'run' | 'idle'
export const colorOf = (s: Look) => (s === 'stuck' ? C.red : s === 'need' ? C.pink : s === 'run' ? C.cyan : C.muted)

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const FLICKER = `@keyframes f{0%,18%,22%,25%,53%,57%,100%{opacity:1}20%,24%,55%{opacity:.35}}`
const GLOW = `<filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2"/></filter>`

// neon heading; `flashes` flickers it a few times (an arrival), 0 = steady
export const header = (n: string, label: string, color: string, flashes: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="22" viewBox="0 0 260 22"><style>${FLICKER}.t{font:700 12px ui-monospace,'JetBrains Mono',monospace;letter-spacing:2.5px;fill:${color}}${flashes ? `.k{animation:f 1.2s ${flashes}}` : ''}</style><defs>${GLOW}</defs><g class="k"><text class="t" x="2" y="15" filter="url(#g)" opacity=".9">${n} // ${label}</text><text class="t" x="2" y="15">${n} // ${label}</text></g></svg>`

// a jagged bolt racing across the full width (running sessions)
export const bolt = (color: string, seed: number) => {
  const speed = 1.1 + (seed % 5) * 0.15
  let d = 'M0 6'
  for (let x = 20, i = 0; x <= 1000; x += 20, i++) d += ` L${x} ${(6 + (((i * 7 + seed * 13) % 9) - 4) * 1.1).toFixed(1)}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="12" viewBox="0 0 1000 12" preserveAspectRatio="none"><style>@keyframes r{from{stroke-dashoffset:0}to{stroke-dashoffset:-1400}} .b{stroke-dasharray:220 1180;animation:r ${speed.toFixed(2)}s linear infinite} ${FLICKER} .w{animation:f 2.3s infinite}</style><defs>${GLOW}</defs><line x1="0" y1="6" x2="1000" y2="6" stroke="${color}" stroke-opacity=".12"/><g class="w"><path class="b" d="${d}" fill="none" stroke="${color}" stroke-width="3" filter="url(#g)"/><path class="b" d="${d}" fill="none" stroke="#fff" stroke-width="1"/></g></svg>`
}

// heat: a charge bar that fills over 30 minutes of waiting; past 15 it flickers
export const heat = (minutes: number, color: string) => {
  const w = (Math.min(1, minutes / 30) * 1000).toFixed(0)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="8" viewBox="0 0 1000 8" preserveAspectRatio="none"><style>${FLICKER}${minutes >= 15 ? '.k{animation:f 2.6s infinite}' : ''}</style><defs>${GLOW}<linearGradient id="h" x1="0" x2="1"><stop offset="0" stop-color="${color}" stop-opacity=".25"/><stop offset="1" stop-color="${color}"/></linearGradient></defs><rect width="1000" height="8" fill="${C.line}" opacity=".35"/><g class="k"><rect width="${w}" height="8" fill="url(#h)" filter="url(#g)"/><rect width="${w}" height="3" y="2.5" fill="url(#h)"/></g></svg>`
}

// decay: what's left before an idle session is archived, draining slowly
export const decay = (leftFraction: number) => {
  const w = (Math.max(0, Math.min(1, leftFraction)) * 1000).toFixed(0)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="6" viewBox="0 0 1000 6" preserveAspectRatio="none"><style>@keyframes s{from{transform:translateX(-200px)}to{transform:translateX(1000px)}} .s{animation:s 7s linear infinite}</style><defs><clipPath id="c"><rect width="${w}" height="6"/></clipPath></defs><rect width="1000" height="6" fill="${C.line}" opacity=".3"/><rect width="${w}" height="6" fill="${C.muted}" opacity=".45"/><g clip-path="url(#c)"><rect class="s" width="120" height="6" fill="#fff" opacity=".18"/></g></svg>`
}

// project data bar: segments fill as work lands, a light sweeps through them
export const projectBar = (name: string, done: number, total: number) => {
  const n = 20, w = 7, gap = 2, x0 = 96
  const lit = total > 0 ? Math.round((Math.min(done, total) / total) * n) : 0
  let segs = ''
  for (let i = 0; i < n; i++) segs += `<rect x="${x0 + i * (w + gap)}" y="3" width="${w}" height="8" fill="${i < lit ? C.yellow : 'none'}" stroke="${i < lit ? C.yellow : C.line}" stroke-width="1" opacity="${i < lit ? 0.85 : 1}"/>`
  const end = x0 + n * (w + gap)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${end + 56}" height="14" viewBox="0 0 ${end + 56} 14"><style>.t{font:600 9.5px ui-monospace,monospace;letter-spacing:1.5px} @keyframes s{from{transform:translateX(${x0 - 30}px)}to{transform:translateX(${x0 + lit * (w + gap)}px)}} .s{animation:s 2.8s ease-in infinite}</style><defs><clipPath id="c"><rect x="${x0}" y="0" width="${lit * (w + gap)}" height="14"/></clipPath><linearGradient id="l" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><text x="0" y="11" class="t" fill="${C.muted}">${esc(name.toUpperCase().slice(0, 12))}</text>${segs}<g clip-path="url(#c)"><rect class="s" x="0" y="2" width="28" height="10" fill="url(#l)"/></g><text x="${end + 6}" y="11" class="t" fill="${C.yellow}">${done}/${total}</text></svg>`
}

// glitch badge for a card that just arrived in "needs you"
export const arrival = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="16" viewBox="0 0 40 16"><style>@keyframes gl{0%,100%{transform:none;opacity:1}10%{transform:translate(-2px,1px)}20%{transform:translate(2px,-1px);opacity:.6}30%{transform:translate(-1px,0)}40%{transform:none}} .a{font:700 10px ui-monospace,monospace;letter-spacing:1.5px} .r{fill:${C.cyan};animation:gl .5s steps(3) 8} .b{fill:${C.pink};animation:gl .5s steps(3) 8 reverse} .w{fill:#fff}</style><text x="3" y="12" class="a r">NEW</text><text x="5" y="12" class="a b">NEW</text><text x="4" y="12" class="a w">NEW</text></svg>`

export const IND: Record<Look, string> = {
  stuck: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><style>@keyframes b{50%{opacity:.1}} .r{animation:b 1s steps(2) infinite}</style><path d="M8 1.5 L14.5 14 H1.5 Z" fill="none" stroke="${C.red}" stroke-width="1.4"/><rect class="r" x="7.2" y="6" width="1.6" height="4.5" fill="${C.red}"/><rect class="r" x="7.2" y="11.3" width="1.6" height="1.6" fill="${C.red}"/></svg>`,
  need: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><style>@keyframes p{50%{opacity:.35}} .p{animation:p 1.6s ease-in-out infinite}</style><defs>${GLOW}</defs><rect class="p" x="4" y="4" width="8" height="8" fill="${C.pink}" filter="url(#g)"/><rect x="4.5" y="4.5" width="7" height="7" fill="${C.pink}"/></svg>`,
  run: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><style>@keyframes s{to{transform:rotate(360deg)}} .a{transform-origin:8px 8px;animation:s 1.2s linear infinite}</style><circle cx="8" cy="8" r="5.5" fill="none" stroke="${C.line}" stroke-width="1.5"/><g class="a"><path d="M8 2.5 A5.5 5.5 0 0 1 13.5 8" fill="none" stroke="${C.cyan}" stroke-width="2"/></g></svg>`,
  idle: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="4.5" y="4.5" width="7" height="7" fill="none" stroke="${C.muted}" stroke-width="1.2"/></svg>`,
}

// The eye: shut while every session gets on with it; it opens the moment
// one needs you, showing how many. Red and fast when something is stuck.
export const eye = (waiting: number, stuck: boolean) => {
  const hex = `<polygon points="26,2 47,14 47,38 26,50 5,38 5,14" fill="none" stroke="${C.yellow}" stroke-width="1.6"/><polygon points="26,2 47,14 47,38 26,50 5,38 5,14" fill="none" stroke="${C.yellow}" stroke-width="3" opacity=".35" filter="url(#g)"/>`
  const shutTop = 'M9 26 Q26 30 43 26', shutBottom = 'M9 26 Q26 30 43 26'
  if (waiting === 0) {
    // closed: one lid line with lashes, breathing slowly
    return `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" viewBox="0 0 52 52"><style>${FLICKER} .k{animation:f 7s infinite} @keyframes br{50%{opacity:.35}} .br{animation:br 4s ease-in-out infinite}</style><defs>${GLOW}</defs><g class="k">${hex}</g><g class="br"><path d="${shutTop}" fill="none" stroke="${C.cyan}" stroke-width="3" opacity=".5" filter="url(#g)"/></g><path d="${shutTop}" fill="none" stroke="${C.cyan}" stroke-width="1.6"/><path d="M15 28 L13 32 M21 29.3 L20 33.5 M26 29.6 L26 34 M31 29.3 L32 33.5 M37 28 L39 32" stroke="${C.cyan}" stroke-width="1.2" opacity=".8"/></svg>`
  }
  const col = stuck ? C.red : C.pink
  const speed = stuck ? 0.8 : 1.6
  const openTop = 'M9 26 Q26 6 43 26', openBottom = 'M9 26 Q26 46 43 26'
  const lid = (from: string, to: string) =>
    `<path d="${to}" fill="none" stroke="${col}" stroke-width="1.8"><animate attributeName="d" from="${from}" to="${to}" dur=".45s" fill="freeze" calcMode="spline" keySplines=".2 .8 .2 1" keyTimes="0;1"/></path>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" viewBox="0 0 52 52"><style>${FLICKER} .k{animation:f 6s infinite} @keyframes rot{to{transform:rotate(360deg)}} .rot{transform-origin:26px 26px;animation:rot ${(speed * 2.5).toFixed(1)}s linear infinite} @keyframes pu{50%{opacity:.35}} .pu{animation:pu ${speed}s ease-in-out infinite} @keyframes in{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:scale(1)}} .in{transform-origin:26px 26px;animation:in .35s .25s ease-out both} .n{font:700 11px ui-monospace,monospace}</style><defs>${GLOW}<clipPath id="eye"><path d="M9 26 Q26 6 43 26 Q26 46 9 26 Z"/></clipPath></defs><g class="k">${hex}</g>${lid(shutTop, openTop)}${lid(shutBottom, openBottom)}<g clip-path="url(#eye)" class="in"><g class="rot"><circle cx="26" cy="26" r="10.5" fill="none" stroke="${col}" stroke-width="1.3" stroke-dasharray="7 4 2 4"/></g><circle class="pu" cx="26" cy="26" r="8" fill="${col}" opacity=".3" filter="url(#g)"/><circle cx="26" cy="26" r="7" fill="${C.bg}" stroke="${col}" stroke-width="1.4"/><text x="26" y="30" text-anchor="middle" class="n" fill="${col}">${waiting}</text></g></svg>`
}

// breaking-news ticker across the top of the overview. Each copy of the
// text is forced to an exact width (textLength), so the loop is seamless.
export const ticker = (text: string) => {
  const t = esc(text)
  const w = Math.round(text.length * 7)
  const copy = (x: number) => `<text x="${x}" y="14" class="t" textLength="${w}" lengthAdjust="spacingAndGlyphs">${t}</text>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="20" viewBox="0 0 1000 20" preserveAspectRatio="xMinYMid slice"><style>@keyframes m{from{transform:translateX(0)}to{transform:translateX(-${w}px)}} .m{animation:m ${Math.max(8, w / 45).toFixed(1)}s linear infinite;will-change:transform} .t{font:600 11px ui-monospace,monospace;fill:${C.text}} .l{font:800 10px ui-monospace,monospace;letter-spacing:2px;fill:${C.bg}}</style><rect width="1000" height="20" fill="${C.card}"/><g class="m">${copy(62)}${copy(62 + w)}${w < 1000 ? copy(62 + 2 * w) : ''}</g><rect width="54" height="20" fill="${C.yellow}"/><text x="8" y="14" class="l">LIVE</text></svg>`
}

// falling hex: every drop is a byte, two hex digits side by side, in
// columns spread across the whole width. One <text> per column (an x and y
// for every glyph) keeps the SVG small and the columns straight.
export const byteRain = (width: number, height: number, columns: number, opacity: number, bg: string, fade: boolean, size = 9) => {
  const HEX = '0123456789ABCDEF'
  const step = Math.round(size * 1.7)
  const n = Math.ceil(height / step) + 1
  const span = n * step
  const pair = Math.round(size * 0.68) // second digit's offset
  let g = ''
  for (let ci = 0; ci < columns; ci++) {
    const x = Math.round(4 + ci * (width / columns))
    let chars = ''
    const xs: number[] = []
    const ys: number[] = []
    for (let i = 0; i < n * 2; i++) {
      const v = (i * 73 + ci * 151 + ((i * ci) % 7) * 29) % 256
      chars += (HEX[v >> 4] ?? '0') + (HEX[v & 15] ?? '0')
      xs.push(x, x + pair)
      ys.push(i * step, i * step)
    }
    g += `<text x="${xs.join(' ')}" y="${ys.join(' ')}" class="h${ci % 4 === 1 ? ' hi' : ''}" style="animation-duration:${8 + ((ci * 37) % 9)}s">${chars}</text>`
  }
  const fadeRect = fade
    ? `<defs><linearGradient id="fd" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset=".25" stop-color="${bg}" stop-opacity="0"/><stop offset=".75" stop-color="${bg}" stop-opacity="0"/><stop offset="1" stop-color="${bg}"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#fd)"/>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMinYMin slice"><style>@keyframes d{from{transform:translateY(-${span}px)}to{transform:translateY(0)}} .h{font:600 ${size}px ui-monospace,monospace;fill:${C.cyan};opacity:${opacity};animation:d 10s linear infinite;will-change:transform} .hi{fill:#fff;opacity:${Math.min(1, opacity * 2)}}</style>${g}${fadeRect}</svg>`
}

// the band's progress meter: done stages filled, the waiting one blinks
export const meter = (done: number, total: number, label: string, waiting: boolean) => {
  let segs = ''
  const w = Math.max(14, Math.min(54, Math.floor(300 / Math.max(1, total)) - 6)), gap = 6
  for (let i = 0; i < total; i++) {
    const x = 150 + i * (w + gap)
    const isDone = i < done, isNow = i === done
    segs += `<rect x="${x}" y="7" width="${w}" height="12" fill="${isDone ? C.cyan : 'none'}" stroke="${isNow && waiting ? C.pink : isDone ? C.cyan : C.line}" stroke-width="1.2" ${isNow && waiting ? 'class="now"' : ''} ${isDone ? 'filter="url(#g)"' : ''}/>`
    if (isDone) segs += `<rect x="${x}" y="7" width="${w}" height="12" fill="${C.cyan}"/>`
  }
  const end = 150 + total * (w + gap)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${end + 50}" height="26" viewBox="0 0 ${end + 50} 26"><style>@keyframes bl{50%{opacity:.15}} .now{animation:bl .9s steps(2) infinite} .t{font:600 11px ui-monospace,monospace;letter-spacing:2px;fill:${C.yellow}}</style><defs>${GLOW}</defs><text class="t" x="0" y="17">${esc(label.toUpperCase().slice(0, 18))}</text>${segs}<text class="t" x="${end + 4}" y="17" style="fill:${C.pink}">${total ? Math.round((done / total) * 100) : 0}%</text></svg>`
}
