import type { ScormSettings, ScormThemePreset } from '../types/course'

export type BuiltinScormThemePreset = Exclude<ScormThemePreset, 'custom'>

export interface ScormThemePresetMeta {
  id: BuiltinScormThemePreset
  name: string
  tagline: string
  description: string
  badge: string
  preview: {
    bg: string
    surface: string
    surfaceSoft: string
    ink: string
    primary: string
    secondary: string
    border: string
    headingFont: string
    isDark?: boolean
  }
  css: string
}

const VALID_PRESETS = new Set<ScormThemePreset>([
  'google-clean',
  'moodle-boost',
  'editorial-academic',
  'dark-tech',
  'custom',
])

export const SCORM_THEME_PRESETS: readonly ScormThemePresetMeta[] = [
  {
    id: 'google-clean',
    name: 'Google Workspace',
    tagline: 'Material 3 limpio y luminoso',
    description:
      'Superficies tonales claras, tipografía Sans legible, acentos #1A73E8 y #F98012 y tarjetas suaves.',
    badge: 'Por defecto',
    preview: {
      bg: '#F8FAFD',
      surface: '#FFFFFF',
      surfaceSoft: '#F0F4F9',
      ink: '#1F1F1F',
      primary: '#1A73E8',
      secondary: '#F98012',
      border: '#E1E3E1',
      headingFont: '"Plus Jakarta Sans", "Roboto", system-ui, sans-serif',
    },
    css: `/* Theme: Google Workspace (Material 3) */
:root {
  --bg: #F8FAFD;
  --surface: #FFFFFF;
  --surface-soft: #F0F4F9;
  --surface-topbar: rgba(255, 255, 255, 0.94);
  --ink: #1F1F1F;
  --ink-body: #303134;
  --muted: #5F6368;
  --border: #E1E3E1;
  --border-strong: #C4C7C5;
  --primary: #1A73E8;
  --primary-hover: #1557B0;
  --primary-ink: #FFFFFF;
  --primary-soft: #E8F0FE;
  --primary-soft-ink: #1967D2;
  --secondary: #F98012;
  --secondary-ink: #A84C00;
  --secondary-soft: #FEF3E6;
  --success: #137333;
  --success-soft: #E6F4EA;
  --success-ink: #137333;
  --warn-soft: #FEF7E0;
  --warn-ink: #9A5B00;
  --danger: #C5221F;
  --danger-soft: #FCE8E6;
  --danger-ink: #B31412;
  --radius: 20px;
  --font-sans: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Google Sans", "Roboto", "Segoe UI", system-ui, -apple-system, sans-serif;
  --font-heading: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Google Sans", "Roboto", "Segoe UI", system-ui, -apple-system, sans-serif;
  --font-body: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Roboto", "Segoe UI", system-ui, -apple-system, sans-serif;
  --card-shadow: 0 1px 2px rgba(60, 64, 67, 0.08), 0 8px 24px -12px rgba(60, 64, 67, 0.14);
}
.topbar {
  border-bottom: 1px solid var(--border);
}
.progress-fill {
  background: linear-gradient(90deg, #1A73E8 0%, #F98012 100%);
}
.toc {
  background: var(--surface);
  border-radius: 20px;
  padding: 12px;
}
.toc-item {
  border-radius: 999px;
  padding: 9px 12px;
}
.toc-item.active {
  background: var(--primary-soft);
  color: var(--primary-soft-ink);
}
.toc-item.active .toc-badge {
  background: var(--primary);
  border-color: var(--primary);
  color: #FFFFFF;
}
.btn {
  border-radius: 999px;
}
.toc-toggle {
  border-radius: 999px;
}
.sec-kicker {
  background: var(--secondary-soft);
  color: var(--secondary-ink);
}
.content-block.callout-block {
  background: var(--surface-soft);
  border-left: 4px solid var(--primary);
  border-radius: 0 16px 16px 0;
}
.q-card {
  background: #FAFBFD;
  border-radius: 16px;
}
.q-opt {
  border-radius: 12px;
}
`,
  },
  {
    id: 'moodle-boost',
    name: 'Moodle Boost Clásico',
    tagline: 'Estética nativa de campus Moodle',
    description:
      'Azul institucional #0F6CBF, detalles naranja #F98012, cajas académicas claras y estructura Boost familiar.',
    badge: 'Campus',
    preview: {
      bg: '#F2F4F7',
      surface: '#FFFFFF',
      surfaceSoft: '#F8F9FA',
      ink: '#1D2125',
      primary: '#0F6CBF',
      secondary: '#F98012',
      border: '#DEE2E6',
      headingFont: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    },
    css: `/* Theme: Moodle Boost Clasico */
:root {
  --bg: #F2F4F7;
  --surface: #FFFFFF;
  --surface-soft: #F8F9FA;
  --surface-topbar: #FFFFFF;
  --ink: #1D2125;
  --ink-body: #2B3035;
  --muted: #5C636A;
  --border: #DEE2E6;
  --border-strong: #CED4DA;
  --primary: #0F6CBF;
  --primary-hover: #0B5394;
  --primary-ink: #FFFFFF;
  --primary-soft: #E7F1FA;
  --primary-soft-ink: #0B5394;
  --secondary: #F98012;
  --secondary-ink: #9A4600;
  --secondary-soft: #FFF2E5;
  --success: #2A7D2E;
  --success-soft: #E9F6EA;
  --success-ink: #1E5E21;
  --warn-soft: #FFF3CD;
  --warn-ink: #7F5300;
  --danger: #CA3120;
  --danger-soft: #FBE9E7;
  --danger-ink: #9C2215;
  --radius: 8px;
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-heading: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-body: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --card-shadow: 0 1px 3px rgba(29, 33, 37, 0.06);
}
.topbar {
  border-top: 3px solid #F98012;
  border-bottom: 1px solid #DEE2E6;
  backdrop-filter: none;
}
.progress-fill {
  background: linear-gradient(90deg, #0F6CBF 0%, #F98012 100%);
}
.toc {
  border-radius: 8px;
  border-color: #DEE2E6;
}
.toc-item {
  border-radius: 6px;
  border-left: 3px solid transparent;
}
.toc-item.active {
  background: #E7F1FA;
  border-left-color: #0F6CBF;
  color: #0B5394;
}
.card {
  border-radius: 8px;
}
.sec-kicker {
  border-radius: 6px;
  background: #E7F1FA;
  color: #0B5394;
}
.btn, .toc-toggle {
  border-radius: 6px;
}
.content-block.callout-block {
  background: #F8F9FA;
  border: 1px solid #DEE2E6;
  border-left: 4px solid #F98012;
  border-radius: 6px;
}
.q-card {
  background: #F8F9FA;
  border-radius: 8px;
}
.q-opt {
  border-radius: 6px;
}
`,
  },
  {
    id: 'editorial-academic',
    name: 'Editorial Académico',
    tagline: 'Papel marfil y lectura reposada',
    description:
      'Fondo cálido #FAF8F4, encabezados Serif clásicos, interlineado generoso y ancho de lectura óptimo.',
    badge: 'Lectura',
    preview: {
      bg: '#FAF8F4',
      surface: '#FFFDF9',
      surfaceSoft: '#F2EEE6',
      ink: '#1C1917',
      primary: '#7C2D12',
      secondary: '#1E40AF',
      border: '#E5DEC9',
      headingFont: 'Georgia, "Times New Roman", serif',
    },
    css: `/* Theme: Editorial Academico */
:root {
  --bg: #FAF8F4;
  --surface: #FFFDF9;
  --surface-soft: #F2EEE6;
  --surface-topbar: rgba(250, 248, 244, 0.95);
  --ink: #1C1917;
  --ink-body: #292524;
  --muted: #57534E;
  --border: #E5DEC9;
  --border-strong: #D1C6AB;
  --primary: #7C2D12;
  --primary-hover: #5E200B;
  --primary-ink: #FFFFFF;
  --primary-soft: #F5EBE3;
  --primary-soft-ink: #6D260E;
  --secondary: #1E40AF;
  --secondary-ink: #1E3A8A;
  --secondary-soft: #EEF2F9;
  --success: #166534;
  --success-soft: #E9F3EC;
  --success-ink: #14532D;
  --warn-soft: #FBF1DC;
  --warn-ink: #854D0E;
  --danger: #991B1B;
  --danger-soft: #FBE9E9;
  --danger-ink: #7F1D1D;
  --radius: 10px;
  --font-sans: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif;
  --font-heading: Georgia, "Palatino Linotype", "Book Antiqua", "Times New Roman", serif;
  --font-body: Georgia, "Palatino Linotype", "Book Antiqua", "Times New Roman", serif;
  --card-shadow: 0 2px 6px rgba(41, 37, 36, 0.04), 0 14px 32px -18px rgba(41, 37, 36, 0.14);
}
.course-title,
.sec-title,
.content-block.heading-block,
.quiz-title {
  font-family: var(--font-heading);
}
.sec-title {
  letter-spacing: -0.01em;
  border-bottom: 1px solid var(--border);
  padding-bottom: 16px;
}
.card {
  max-width: 76ch;
}
.content-block {
  font-family: var(--font-body);
  font-size: 17px;
  line-height: 1.82;
  max-width: 66ch;
}
.content-block.callout-block {
  background: var(--surface-soft);
  border-left: 4px solid var(--primary);
  border-radius: 4px 10px 10px 4px;
}
.content-block.quote-block blockquote {
  border-left-color: var(--secondary);
  color: var(--ink-body);
}
.toc-item.active {
  background: var(--primary-soft);
  color: var(--primary-soft-ink);
}
.sec-kicker {
  background: var(--secondary-soft);
  color: var(--secondary-ink);
}
.q-card {
  background: #FAF7F0;
}
`,
  },
  {
    id: 'dark-tech',
    name: 'Modo Oscuro Tech',
    tagline: 'Alto contraste para cursos técnicos',
    description:
      'Tarjetas obsidiana #111318, resaltes cian/cobalto de alta legibilidad y bloques técnicos confortables.',
    badge: 'Oscuro',
    preview: {
      bg: '#0B0D12',
      surface: '#111318',
      surfaceSoft: '#1A1E26',
      ink: '#F1F5F9',
      primary: '#38BDF8',
      secondary: '#60A5FA',
      border: '#272D3A',
      headingFont: '"Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif',
      isDark: true,
    },
    css: `/* Theme: Modo Oscuro Tech */
:root {
  color-scheme: dark;
  --bg: #0B0D12;
  --surface: #111318;
  --surface-soft: #1A1E26;
  --surface-topbar: rgba(17, 19, 24, 0.94);
  --ink: #F1F5F9;
  --ink-body: #E2E8F0;
  --muted: #94A3B8;
  --border: #272D3A;
  --border-strong: #374151;
  --primary: #38BDF8;
  --primary-hover: #7DD3FC;
  --primary-ink: #071926;
  --primary-soft: rgba(56, 189, 248, 0.16);
  --primary-soft-ink: #7DD3FC;
  --secondary: #60A5FA;
  --secondary-ink: #93C5FD;
  --secondary-soft: rgba(96, 165, 250, 0.16);
  --success: #34D399;
  --success-soft: rgba(16, 185, 129, 0.16);
  --success-ink: #6EE7B7;
  --warn-soft: rgba(245, 158, 11, 0.16);
  --warn-ink: #FCD34D;
  --danger: #F87171;
  --danger-soft: rgba(239, 68, 68, 0.16);
  --danger-ink: #FCA5A5;
  --radius: 16px;
  --font-sans: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
  --font-heading: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
  --font-body: "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
  --card-shadow: 0 1px 0 rgba(255, 255, 255, 0.05) inset, 0 16px 36px -18px rgba(0, 0, 0, 0.7);
}
.progress-fill {
  background: linear-gradient(90deg, #38BDF8 0%, #60A5FA 100%);
}
.toc-item.active {
  background: rgba(56, 189, 248, 0.14);
  color: #F8FAFC;
}
.toc-item.active .toc-badge {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--primary-ink);
}
.content-block a {
  color: #7DD3FC;
}
.content-block pre,
.content-block code {
  background: #0F172A;
  color: #E2E8F0;
  border: 1px solid #272D3A;
  border-radius: 6px;
}
.content-block code {
  padding: 2px 6px;
  font-size: 0.9em;
}
.content-block pre {
  padding: 12px 14px;
  overflow-x: auto;
}
.content-block pre code {
  border: none;
  padding: 0;
}
.q-card {
  background: #161A22;
}
.q-opt {
  background: #111318;
  color: var(--ink-body);
}
`,
  },
] as const

export const SCORM_THEME_PRESET_MAP: Record<BuiltinScormThemePreset, ScormThemePresetMeta> = {
  'google-clean': SCORM_THEME_PRESETS[0],
  'moodle-boost': SCORM_THEME_PRESETS[1],
  'editorial-academic': SCORM_THEME_PRESETS[2],
  'dark-tech': SCORM_THEME_PRESETS[3],
}

export function getScormThemePreset(
  preset?: ScormThemePreset | string | null,
): ScormThemePresetMeta {
  if (preset && preset !== 'custom' && preset in SCORM_THEME_PRESET_MAP) {
    return SCORM_THEME_PRESET_MAP[preset as BuiltinScormThemePreset]
  }
  return SCORM_THEME_PRESET_MAP['google-clean']
}

export function normalizeScormSettings(
  settings?: Partial<ScormSettings> | null,
): ScormSettings {
  const version = settings?.version === '2004' ? '2004' : '1.2'
  const completionRule =
    settings?.completionRule === 'reading' ||
    settings?.completionRule === 'quiz' ||
    settings?.completionRule === 'hybrid'
      ? settings.completionRule
      : 'hybrid'
  const rawPassing =
    typeof settings?.passingScore === 'number' && Number.isFinite(settings.passingScore)
      ? settings.passingScore
      : 70
  const passingScore = Math.max(0, Math.min(100, Math.round(rawPassing)))
  const accentStyle =
    settings?.accentStyle === 'moodle' ||
    settings?.accentStyle === 'word' ||
    settings?.accentStyle === 'dual'
      ? settings.accentStyle
      : 'dual'
  const themePreset =
    settings?.themePreset && VALID_PRESETS.has(settings.themePreset)
      ? settings.themePreset
      : 'google-clean'
  const customCss = typeof settings?.customCss === 'string' ? settings.customCss : ''
  const customCssName =
    typeof settings?.customCssName === 'string' && settings.customCssName.trim()
      ? settings.customCssName.trim()
      : undefined

  return {
    version,
    completionRule,
    passingScore,
    showToc: settings?.showToc ?? true,
    showProgress: settings?.showProgress ?? true,
    bookmarking: settings?.bookmarking ?? true,
    accentStyle,
    themePreset,
    customCss,
    customCssName,
  }
}

function findClosingParen(input: string, openParenIdx: number): number {
  let depth = 0
  let quote: '"' | "'" | null = null
  for (let i = openParenIdx; i < input.length; i++) {
    const ch = input[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return input.length - 1
}

function decodeCssEscapes(value: string): string {
  return value
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ''
      try {
        return String.fromCodePoint(code)
      } catch {
        return ''
      }
    })
    .replace(/\\(.)/g, '$1')
}

function stripCssFunctionCalls(css: string, fnPattern: RegExp): string {
  let out = ''
  let cursor = 0
  while (cursor < css.length) {
    fnPattern.lastIndex = cursor
    const match = fnPattern.exec(css)
    if (!match) {
      out += css.slice(cursor)
      break
    }
    out += css.slice(cursor, match.index)
    const openIdx = match.index + match[0].length - 1
    const closeIdx = findClosingParen(css, openIdx)
    cursor = closeIdx + 1
  }
  return out
}

function stripControlAndWhitespace(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x20 || code === 0x7f) continue
    out += value[i]
  }
  return out
}

function decodeCssEscapesOutsideStrings(css: string): string {
  let out = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < css.length; i++) {
    const ch = css[i]
    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < css.length) {
        out += css[++i]
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
      continue
    }
    if (ch === '\\' && i + 1 < css.length) {
      const rest = css.slice(i + 1)
      const hexMatch = /^([0-9a-fA-F]{1,6})\s?/.exec(rest)
      if (hexMatch) {
        const code = Number.parseInt(hexMatch[1], 16)
        if (code >= 0x21 && code <= 0x7e) {
          out += String.fromCharCode(code)
          i += hexMatch[0].length
          continue
        }
      }
      out += ch + css[++i]
      continue
    }
    out += ch
  }
  return out
}

function sanitizeCssUrls(css: string): string {
  const urlPattern = /url\s*\(/gi
  let out = ''
  let cursor = 0

  while (cursor < css.length) {
    urlPattern.lastIndex = cursor
    const match = urlPattern.exec(css)
    if (!match) {
      out += css.slice(cursor)
      break
    }

    out += css.slice(cursor, match.index)
    const openIdx = match.index + match[0].length - 1
    const closeIdx = findClosingParen(css, openIdx)
    const rawInner = css.slice(openIdx + 1, closeIdx)
    const unquoted = rawInner.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').trim()
    const normalized = stripControlAndWhitespace(decodeCssEscapes(unquoted)).toLowerCase()

    const isUnsafe =
      normalized.startsWith('javascript:') ||
      normalized.startsWith('vbscript:') ||
      normalized.startsWith('livescript:') ||
      normalized.startsWith('mocha:') ||
      normalized.startsWith('http:') ||
      normalized.startsWith('https:') ||
      normalized.startsWith('//') ||
      normalized.startsWith('data:text/html') ||
      normalized.startsWith('data:application/') ||
      normalized.includes('</style') ||
      normalized.includes('<script')

    out += isUnsafe ? 'none' : css.slice(match.index, closeIdx + 1)
    cursor = closeIdx + 1
  }

  return out
}

/**
 * Strips potentially dangerous or external-network CSS constructs so uploaded
 * stylesheets stay 100% offline and safe both in the simulator and SCORM .zip.
 */
export function sanitizeCustomCss(css: string): string {
  if (typeof css !== 'string' || !css.trim()) return ''

  let safe = css.slice(0, 250_000)

  // Strip comments first so comment-split keywords (e.g. ex/*x*/pression) cannot bypass filters.
  safe = safe.replace(/\/\*[\s\S]*?\*\//g, '')

  // Normalize CSS escape obfuscation outside string literals (e.g. ex\70 ression).
  safe = decodeCssEscapesOutsideStrings(safe)

  // Strip HTML tag breakouts such as </style>, <script>, etc. (even unclosed fragments).
  safe = safe.replace(/<\s*\/?\s*(?:style|script|iframe|object|embed|link|meta)\b[^>]*>?/gi, '')
  safe = safe.replace(/<\/\s*style/gi, '')
  safe = safe.replace(/<\/\s*script/gi, '')

  // Strip @import rules (including external URLs and local imports) for 100% offline safety.
  safe = safe.replace(
    /@import\b(?:\s+url\s*\((?:"[^"]*"|'[^']*'|[^)]*)\)|\s+"[^"]*"|\s+'[^']*'|[^\s;{}\r\n]+)(?:[^\r\n;]*(?:;|\r?\n|$))/gi,
    '',
  )

  // Strip legacy IE expression(...) and XBL/HTC bindings.
  safe = stripCssFunctionCalls(safe, /expression\s*\(/gi)
  safe = safe.replace(/-moz-binding\s*:[^;}\n]*(?:;|$)/gi, '')
  safe = safe.replace(/behavior\s*:[^;}\n]*(?:;|$)/gi, '')

  // Neutralize dangerous or external url(...) targets.
  safe = sanitizeCssUrls(safe)

  // Catch any standalone script URI references outside url(...).
  safe = safe.replace(/(?:javascript|vbscript|livescript)\s*:[^;}\n]*/gi, '')

  return safe.trim()
}

export function resolveThemeCss(settings: Partial<ScormSettings> | ScormSettings): string {
  const normalized = normalizeScormSettings(settings)
  const basePreset = getScormThemePreset(normalized.themePreset)
  const cleanedCustom = sanitizeCustomCss(normalized.customCss)

  if (!cleanedCustom) {
    return basePreset.css
  }

  return `${basePreset.css.trimEnd()}\n\n/* Custom CSS */\n${cleanedCustom}\n`
}
