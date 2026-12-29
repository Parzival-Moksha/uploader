/** Tyler's first silent short. Only the two choices below can influence the drawing. */
export type FilmWorld = 'ice' | 'sand'
export type FilmRescue = 'ship' | 'whale'
export const FILM_SECONDS = 7

/** A still for the director, or the same scene moving once on request. */
export function signalFilm(world: FilmWorld, rescue: FilmRescue, rolling: boolean): string {
  const ice = world === 'ice'
  const [night, sky, light, far, near, edge, ground] = ice
    ? ['#121331', '#364a98', '#6ee6de', '#4963a1', '#243867', '#83e9fb', '#122036']
    : ['#231339', '#983558', '#ffbc62', '#c45144', '#7a3146', '#f99158', '#351737']
  const animate = (kind: string, values: string, times: string) => {
    if (!rolling) return ''
    const motion = kind === 'translate' || kind === 'scale'
    return `<${motion ? 'animateTransform attributeName="transform" type="' + kind + '"' : 'animate attributeName="' + kind + '"'} values="${values}" keyTimes="${times}" dur="${FILM_SECONDS}s" fill="freeze"/>`
  }
  const drift = animate('translate', '560 -70;390 90;282 79;258 84;258 84;250 91;210 74;-240 -150', '0;.24;.34;.4;.72;.76;.82;1')
  const stars = Array.from({ length: 68 }, (_, i) =>
    `<circle cx="${(i * 169 + 9) % 512}" cy="${(i * 41 + i * i * 7) % 181}" r="${i % 7 === 0 ? 1.65 : .75}" opacity="${.25 + (i % 5) * .15}"/>`,
  ).join('')
  const skyFriend = rescue === 'whale' ? `
    <path d="M66-4Q90-12 98-30Q103-18 96-10Q110-13 119-5Q96-6 81 8Z" fill="#6ec7da"/>
    <path d="M-83-6C-83-40-18-46 23-22Q69 0 92-17Q71 18 12 22C-29 28-86 23-83-6" fill="url(#hull)"/>
    <path d="M-82 1Q-59 15-15 9Q29 5 66 8Q13 30-45 21Q-74 17-82 1" fill="#d1fbef"/>
    <path d="M-11 0Q0 24 33 28Q31 12 13 3" fill="#2981af" stroke="#7cdfe2" stroke-width="2"/>
    <circle cx="-57" cy="-7" r="6" fill="#0b284a"/><circle cx="-59" cy="-9" r="2" fill="white"/>
    <path d="M-82 0Q-66 6-51 1" fill="none" stroke="#102c57" stroke-width="2"/>
    <path d="M-39-29Q-35-56-52-54M-34-31Q-25-49-16-43" fill="none" stroke="#8ae9ea" stroke-linecap="round" stroke-width="3"/>`
  : `
    <path d="M-43-4Q-28-63 25-35Q38-28 43-4" fill="url(#hull)" stroke="#d1f6ff" stroke-width="3"/>
    <path d="M-25-14Q-21-26-10-28" fill="none" stroke="white" opacity=".8" stroke-linecap="round" stroke-width="5"/>
    <ellipse rx="79" ry="18" cy="3" fill="#102c50"/>
    <path d="M-80 2Q-72-9-33-10H31Q65-9 80 2Q0 18-80 2" fill="#fff3cd"/>
    <path d="M-73 4Q0 19 73 4" stroke="#ff7645" fill="none" stroke-width="5"/>
    ${[-52,-27,0,27,52].map(x => `<circle cx="${x}" cy="${4 - Math.abs(x) / 12}" r="3" fill="#0c486b"/>`).join('')}`
  const mountains = ice
    ? '<path d="M0 164 47 103 80 144 132 72 240 193 291 161 355 128 375 149 420 107 512 177V254H0Z"/><path d="m93 126 39-54 59 66-48-36-14 8-7-8ZM326 144l29-16 20 21-18-9-9 4Z" fill="white" opacity=".65"/>'
    : '<path d="M0 162Q78 116 156 157T345 145Q415 99 512 147V254H0Z"/><path d="M0 163Q79 115 156 157Q91 132 74 168Z" fill="#ffb976"/>'
  const beam = animate('opacity', '0;0;1;1;0;0', '0;.37;.42;.67;.73;1')
  const ping = animate('opacity', '0;0;1;0;1;0;1;0;0', '0;.02;.08;.11;.17;.20;.26;.31;1')
  const friendScale = animate('scale', '1;1;0.96;0.65;0;0', '0;.45;.5;.61;.67;1')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 296" role="img" aria-label="A lost little robot beams aboard a ${rescue === 'ship' ? 'flying saucer' : 'sky whale'} over the ${ice ? 'ice peaks' : 'red dunes'}">
  <defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${night}"/><stop offset=".46" stop-color="${sky}"/><stop offset=".74" stop-color="${light}"/></linearGradient>
    <linearGradient id="hull" x2=".2" y2="1"><stop stop-color="#b7f5eb"/><stop offset=".5" stop-color="#24b0cc"/><stop offset="1" stop-color="#3847a2"/></linearGradient>
    <linearGradient id="beam" x2="0" y2="1"><stop stop-color="#a7fff5"/><stop offset="1" stop-color="#3cf3e7" stop-opacity=".04"/></linearGradient>
    <radialGradient id="aura"><stop stop-color="#ffe2a5" stop-opacity=".9"/><stop offset="1" stop-color="#ffac53" stop-opacity="0"/></radialGradient>
  </defs>
  <path fill="url(#sky)" d="M0 0H512V296H0Z"/><g fill="white">${stars}</g>
  <g transform="translate(417 101) rotate(-23)">
    <circle fill="url(#aura)" r="88"/><circle fill="#ffefb2" r="40"/>
    <path d="M-39 9Q22 1 36-18A40 40 0 0 1-39 9" fill="#ffac6e"/>
    <path d="M-38-9C-146-2-29 24 55 6Q98-3 39-8" fill="none" stroke="#ffe0a6" stroke-width="4"/>
  </g>
  <g fill="${far}">${mountains}</g>
  <path fill="${near}" d="M0 152 98 183 167 152 228 179 336 182 437 145 512 160V296H0Z"/>
  <path fill="${edge}" d="M0 227Q98 201 179 223L238 215 302 219Q418 171 512 206V296H0Z"/>
  <path fill="${ground}" d="M0 228Q98 205 179 228L238 218 302 222Q418 180 512 208V296H0Z"/>
  <path d="M0 242 52 207 88 209 121 239 168 247 238 263 385 216 445 202 474 174 512 190V296H0Z" fill="${night}"/>
  <g opacity="${rolling ? '0' : '.65'}">${beam}<path d="M247 99H269L303 221H213Z" fill="url(#beam)"/><ellipse cx="258" cy="218" rx="43" ry="6" fill="#aefff2" opacity=".6"/></g>
  <g transform="translate(258 84)">${drift}${skyFriend}</g>
  <g transform="translate(258 193)">
    ${animate('translate','258 193;258 193;258 199;258 164;258 105;258 105','0;.44;.47;.56;.67;1')}
    <g>${friendScale}
      <path d="M-9 14V25M9 14V25M-12 6-23 13M12 6 22-4" stroke="#e0e6f4" stroke-width="7" stroke-linecap="round"/>
      <rect x="-13" width="26" height="19" rx="6" fill="#ff984e"/>
      <path d="M0-18V-31" stroke="#fac464" stroke-width="3"/>
      <circle cy="-33" r="32" fill="url(#aura)"/><circle cy="-33" r="4" fill="#ffc152"/>
      <g fill="none" stroke="#ffdc8a" stroke-width="2" transform="translate(0 -33)" opacity="${rolling ? 0 : .9}">${ping}<path d="M-13 7Q-18 0-13-7M13 7Q18 0 13-7M-19 10Q-27 0-19-10M19 10Q27 0 19-10"/></g>
      <rect x="-20" y="-24" width="40" height="29" rx="9" fill="#ffcb64"/>
      <rect x="-16" y="-20" width="32" height="20" rx="7" fill="#132443"/>
      <path d="M-7-12V-8M7-12V-8" stroke="#c3fcff" stroke-width="5" stroke-linecap="round"/>
    </g>
  </g>
  ${rolling ? `<text x="256" y="268" font-family="system-ui,sans-serif" font-size="21" font-weight="800" letter-spacing="4" text-anchor="middle" fill="#fff4d8" opacity="0">${animate('opacity','0;0;1;1','0;.80;.89;1')}HOMEWARD</text>` : ''}
</svg>`
}

/** The saved film has a replay button and never needs a service or player. */
export function signalFile(world: FilmWorld, rescue: FilmRescue): string {
  return `<style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#121331;color:#fff4d8}svg{display:block;width:min(100vw,148vh)}button{display:block;margin:auto;border:1px solid currentColor;color:inherit;padding:.75em 1.4em;background:none;border-radius:4em;font:bold 17px system-ui;cursor:pointer}</style>
    <main>${signalFilm(world, rescue, true)}<button onclick="document.querySelector('svg').setCurrentTime(0)">Replay</button></main>`
}
