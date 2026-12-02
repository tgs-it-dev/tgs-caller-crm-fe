/**
 * What this browser says about itself, sent as the `X-Client-Context` header on
 * login, refresh, logout and forgot-password, for the sign-in record the backend
 * keeps.
 *
 * - Collected once per page load, starting when the app mounts, and cached.
 *   Login waits for it at most 200 ms and then sends whatever is ready;
 *   refresh and logout only use what is already cached. It never slows a
 *   request down by more than that, and any failure means no header, never a
 *   failed request.
 * - The device ID is a random value kept in localStorage. It is the only thing
 *   that says two sign-ins came from the same browser.
 * - The fingerprint (stable traits plus a drawing, a WebGL and an audio test,
 *   and which common fonts are installed) and the hardware hash (the
 *   browser-independent part) are only ever used for hints, never to merge.
 * - Not collected on the desk's own pages under `/ops`.
 *
 * The backend keeps only the keys it knows and caps every value, so the shape
 * here matches `KNOWN_KEYS` in its `src/services/client_context.py`.
 */

export const CLIENT_CONTEXT_HEADER = 'X-Client-Context'

/** Login and forgot-password wait this long for the details, then send what is ready. */
export const SIGN_IN_WAIT_MS = 200

const DEVICE_KEY_STORAGE = 'tgs_crm_device_key'
const MAX_HEADER_LENGTH = 4096
// No single test may hold the rest up: each one gives up after this.
const STEP_TIMEOUT_MS = 1500
// Dropped one by one, least useful first, if the header would be too long.
const DROP_WHEN_LONG = ['fonts', 'referrer', 'page', 'display', 'connection'] as const

// A fixed list of common fonts; only those installed are sent.
const FONTS = [
  'Arial', 'Arial Black', 'Arial Narrow', 'Bahnschrift', 'Book Antiqua', 'Bookman Old Style',
  'Calibri', 'Cambria', 'Cambria Math', 'Candara', 'Century', 'Century Gothic', 'Comic Sans MS',
  'Consolas', 'Constantia', 'Corbel', 'Courier', 'Courier New', 'Ebrima', 'Franklin Gothic Medium',
  'Gabriola', 'Gadugi', 'Garamond', 'Georgia', 'Helvetica', 'Helvetica Neue', 'Impact',
  'Ink Free', 'Javanese Text', 'Leelawadee UI', 'Lucida Console', 'Lucida Grande',
  'Lucida Sans Unicode', 'Malgun Gothic', 'Marlett', 'Menlo', 'Microsoft Himalaya',
  'Microsoft JhengHei', 'Microsoft Sans Serif', 'Microsoft YaHei', 'MingLiU-ExtB', 'Monaco',
  'MS Gothic', 'MV Boli', 'Myanmar Text', 'Nirmala UI', 'Noto Sans', 'Palatino Linotype',
  'Roboto', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Segoe UI Emoji', 'SimSun', 'Sitka',
  'Sylfaen', 'Tahoma', 'Times', 'Times New Roman', 'Trebuchet MS', 'Ubuntu', 'Verdana',
]

type Scalar = string | number | boolean | null
type ClientContext = Record<string, Scalar | Scalar[] | Record<string, Scalar>>

// Chromium's Client Hints and keyboard APIs, missing from TypeScript's DOM types.
type UserAgentData = {
  platform?: string
  mobile?: boolean
  getHighEntropyValues?: (hints: string[]) => Promise<Record<string, unknown>>
}
type NavigatorExtras = Navigator & {
  userAgentData?: UserAgentData
  deviceMemory?: number
  connection?: { type?: string; effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean }
  keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> }
}

let collecting: Promise<string | null> | null = null
let collected: string | null = null

function onDeskPage(): boolean {
  const path = window.location.pathname
  return path === '/ops' || path.startsWith('/ops/')
}

/** Start collecting, once per page load. Safe to call from anywhere, any number of times. */
export function startClientContext(): void {
  if (typeof window === 'undefined' || collecting || onDeskPage()) return
  collecting = collect()
    .then(encode)
    .catch(() => null)
    .then((value) => {
      collected = value
      return value
    })
}

/**
 * The header to send, waiting up to `waitMs` for it. With 0 only what is
 * already collected goes. Empty when there is nothing, which is never an error.
 */
export async function clientContextHeaders(waitMs: number): Promise<Record<string, string>> {
  if (typeof window === 'undefined' || onDeskPage()) return {}
  startClientContext()
  let value = collected
  if (value === null && waitMs > 0 && collecting) {
    value = await within(collecting, waitMs, null)
  }
  return value ? { [CLIENT_CONTEXT_HEADER]: value } : {}
}

function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback)
      }
    )
  })
}

/** Run a step, giving up quietly on any error or after the step timeout. */
async function attempt<T>(step: () => T | Promise<T>, fallback: T): Promise<T> {
  try {
    return await within(Promise.resolve().then(step), STEP_TIMEOUT_MS, fallback)
  } catch {
    return fallback
  }
}

function encode(context: ClientContext): string | null {
  const copy: ClientContext = { ...context }
  for (let i = 0; i <= DROP_WHEN_LONG.length; i += 1) {
    const value = toBase64Url(JSON.stringify(copy))
    if (value.length <= MAX_HEADER_LENGTH) return value
    if (i < DROP_WHEN_LONG.length) delete copy[DROP_WHEN_LONG[i]]
  }
  return null
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hash(text: string): Promise<string> {
  // SubtleCrypto exists only in a secure context; plain http on the office
  // network falls back to a non-cryptographic hash, which is all a hint needs.
  if (window.isSecureContext && window.crypto?.subtle) {
    const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return fallbackHash(text)
}

/** Four FNV-1a passes with different seeds: 32 hex characters. */
function fallbackHash(text: string): string {
  return [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
    .map((seed) => {
      let h = seed >>> 0
      for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i)
        h = Math.imul(h, 0x01000193) >>> 0
      }
      return h.toString(16).padStart(8, '0')
    })
    .join('')
}

function deviceKey(): string | null {
  try {
    const saved = window.localStorage.getItem(DEVICE_KEY_STORAGE)
    if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved
    const bytes = new Uint8Array(16)
    window.crypto.getRandomValues(bytes)
    const key = toBase64Url(String.fromCharCode(...bytes))
    window.localStorage.setItem(DEVICE_KEY_STORAGE, key)
    return key
  } catch {
    return null
  }
}

function drawingTest(): string | null {
  const canvas = document.createElement('canvas')
  canvas.width = 300
  canvas.height = 70
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const text = 'TGS sign-in check, éßΩ ☺ 1.2.3'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#f60'
  ctx.fillRect(120, 2, 70, 22)
  ctx.font = '16px Arial'
  ctx.fillStyle = '#069'
  ctx.fillText(text, 2, 16)
  ctx.font = '18px "Times New Roman"'
  ctx.fillStyle = 'rgba(102, 204, 0, 0.7)'
  ctx.fillText(text, 4, 36)
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = 'rgb(255,0,255)'
  ctx.beginPath()
  ctx.arc(60, 35, 30, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgb(0,255,255)'
  ctx.beginPath()
  ctx.arc(90, 35, 30, 0, Math.PI * 2)
  ctx.fill()
  return canvas.toDataURL()
}

type WebGlResult = { pixels: string | null; gpu: string | null; vendor: string | null }

function webGlTest(): WebGlResult {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true })
  if (!gl) return { pixels: null, gpu: null, vendor: null }

  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null
  const vendor = info ? String(gl.getParameter(info.UNMASKED_VENDOR_WEBGL)) : null

  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)
    if (!s) return null
    gl.shaderSource(s, source)
    gl.compileShader(s)
    return s
  }
  const vertex = shader(
    gl.VERTEX_SHADER,
    'attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.0,1.0);}'
  )
  const fragment = shader(
    gl.FRAGMENT_SHADER,
    'precision mediump float;varying vec2 v;void main(){gl_FragColor=vec4(sin(v.x*7.3),cos(v.y*5.1),v.x*v.y,1.0);}'
  )
  const program = gl.createProgram()
  if (!vertex || !fragment || !program) return { pixels: null, gpu, vendor }
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.9, -0.8, 0.85, -0.6, -0.1, 0.9]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.clearColor(0.1, 0.2, 0.3, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  const pixels = new Uint8Array(64 * 64 * 4)
  gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  return { pixels: pixels.join(','), gpu, vendor }
}

async function audioTest(): Promise<string | null> {
  const Offline = window.OfflineAudioContext
  if (!Offline) return null
  const context = new Offline(1, 5000, 44100)
  const oscillator = context.createOscillator()
  oscillator.type = 'triangle'
  oscillator.frequency.value = 10000
  const compressor = context.createDynamicsCompressor()
  compressor.threshold.value = -50
  compressor.knee.value = 40
  compressor.ratio.value = 12
  compressor.attack.value = 0
  compressor.release.value = 0.25
  oscillator.connect(compressor)
  compressor.connect(context.destination)
  oscillator.start(0)
  const buffer = await context.startRendering()
  const samples = buffer.getChannelData(0)
  let sum = 0
  for (let i = 4500; i < samples.length; i += 1) sum += Math.abs(samples[i])
  return sum.toString()
}

function installedFonts(): string[] {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return []
  const sample = 'mmmmmmmmmmlli WwQq 0123'
  const bases = ['monospace', 'sans-serif', 'serif']
  const width = (font: string) => {
    ctx.font = `72px ${font}`
    return ctx.measureText(sample).width
  }
  const baseWidths = bases.map(width)
  return FONTS.filter((font) =>
    bases.some((base, i) => width(`"${font}", ${base}`) !== baseWidths[i])
  )
}

async function clientHints(nav: NavigatorExtras): Promise<Record<string, Scalar> | null> {
  const data = nav.userAgentData
  if (!data) return null
  const hints: Record<string, Scalar> = {
    platform: data.platform ?? null,
    mobile: data.mobile ?? null,
  }
  const more = await data.getHighEntropyValues?.([
    'platformVersion',
    'model',
    'architecture',
    'bitness',
    'fullVersionList',
  ])
  if (more) {
    const text = (key: string) => (typeof more[key] === 'string' ? (more[key] as string) : null)
    hints.platform_version = text('platformVersion')
    hints.model = text('model')
    hints.architecture = text('architecture')
    hints.bitness = text('bitness')
    const brands = Array.isArray(more.fullVersionList)
      ? (more.fullVersionList as { brand?: string; version?: string }[])
      : []
    const real = brands.find((b) => b.brand && !/not.?a.?brand|chromium/i.test(b.brand))
    hints.browser_version = real ? `${real.brand} ${real.version ?? ''}`.trim() : null
  }
  return hints
}

async function keyboardLayout(nav: NavigatorExtras): Promise<string | null> {
  const map = await nav.keyboard?.getLayoutMap?.()
  if (!map) return null
  return ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyA', 'KeyZ', 'KeyM']
    .map((key) => map.get(key) ?? '?')
    .join('')
}

function matches(query: string): boolean {
  return window.matchMedia?.(query).matches ?? false
}

function display(): Record<string, Scalar> {
  const gamut = ['rec2020', 'p3', 'srgb'].find((g) => matches(`(color-gamut: ${g})`)) ?? null
  return {
    gamut,
    hdr: matches('(dynamic-range: high)'),
    dark: matches('(prefers-color-scheme: dark)'),
    reduced_motion: matches('(prefers-reduced-motion: reduce)'),
    orientation: window.screen.orientation?.type ?? null,
  }
}

async function collect(): Promise<ClientContext> {
  const nav = navigator as NavigatorExtras

  const [canvasData, webgl, audio, fonts, hints, keyboard, quota] = await Promise.all([
    attempt(drawingTest, null),
    attempt(webGlTest, { pixels: null, gpu: null, vendor: null }),
    attempt(audioTest, null),
    attempt(installedFonts, [] as string[]),
    attempt(() => clientHints(nav), null),
    attempt(() => keyboardLayout(nav), null),
    attempt(async () => {
      const estimate = await nav.storage?.estimate?.()
      return estimate?.quota ? Math.round(estimate.quota / 1048576) : null
    }, null),
  ])

  const [canvasHash, webglHash, audioHash] = await Promise.all([
    canvasData ? hash(canvasData) : null,
    webgl.pixels ? hash(webgl.pixels) : null,
    audio ? hash(audio) : null,
  ])

  const screen = {
    w: window.screen.width,
    h: window.screen.height,
    avail_w: window.screen.availWidth,
    avail_h: window.screen.availHeight,
    dpr: window.devicePixelRatio,
    depth: window.screen.colorDepth,
  }
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
  const languages = Array.from(nav.languages ?? [nav.language]).slice(0, 10)
  const cores = nav.hardwareConcurrency ?? null
  const memory = nav.deviceMemory ?? null
  const platform = (hints?.platform as string | null) ?? nav.platform ?? null

  // Only what doesn't depend on the browser: Chrome and Edge on one PC agree.
  const hardware = {
    gpu: webgl.gpu,
    gpu_vendor: webgl.vendor,
    screen: [screen.w, screen.h, screen.dpr, screen.depth],
    cores,
    memory,
    timezone,
  }
  const fingerprint = {
    ...hardware,
    languages,
    platform,
    canvas_hash: canvasHash,
    webgl_hash: webglHash,
    audio_hash: audioHash,
    fonts,
  }
  const connection = nav.connection
    ? {
        type: nav.connection.type ?? null,
        effective_type: nav.connection.effectiveType ?? null,
        downlink: nav.connection.downlink ?? null,
        rtt: nav.connection.rtt ?? null,
        save_data: nav.connection.saveData ?? null,
      }
    : null

  const context: ClientContext = {
    device_key: deviceKey(),
    fingerprint: await hash(JSON.stringify(fingerprint)),
    hardware_hash: await hash(JSON.stringify(hardware)),
    canvas_hash: canvasHash,
    webgl_hash: webglHash,
    audio_hash: audioHash,
    fonts,
    ua_ch: hints,
    screen,
    window: { w: window.innerWidth, h: window.innerHeight },
    cores,
    memory,
    gpu: webgl.gpu,
    gpu_vendor: webgl.vendor,
    touch_points: nav.maxTouchPoints ?? null,
    timezone,
    utc_offset: -new Date().getTimezoneOffset(),
    languages,
    keyboard,
    connection,
    display: display(),
    cookies: nav.cookieEnabled,
    dnt: nav.doNotTrack === '1',
    pdf: nav.pdfViewerEnabled ?? null,
    storage_quota: quota,
    webdriver: nav.webdriver ?? false,
    page: window.location.pathname,
    referrer: document.referrer ? document.referrer.slice(0, 200) : null,
  }
  // Absent rather than null, so the header stays small.
  for (const key of Object.keys(context)) {
    if (context[key] === null) delete context[key]
  }
  return context
}
