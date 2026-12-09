import { normalizeScormSettings, resolveThemeCss } from './scormThemes'
import type {
  CourseProject,
  CourseSection,
  InteractiveItem,
  MediaKind,
  QuizQuestion,
  ScormSettings,
  ScormVersion,
} from '../types/course'

export interface ExtractedAsset {
  fileName: string
  data: string
  isBase64: boolean
}

function stripInvalidXmlChars(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const next = value.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value[i] + value[i + 1]
        i++
        continue
      }
    }
    const valid =
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    if (valid) out += value[i]
  }
  return out
}

function escapeXml(value: string): string {
  return stripInvalidXmlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function slugifyFileName(value: string): string {
  const cleaned = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'curso-scorm'
}

/**
 * Produces a strict XML NCName identifier starting with an ASCII letter or underscore,
 * safe even when the course title begins with numbers, punctuation, accents, or emojis.
 */
export function toValidXmlIdentifier(raw: string, prefix = 'DWAS_'): string {
  const cleanPrefixBase = prefix
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_]/g, '_')
  const safePrefix = /^[A-Za-z_]/.test(cleanPrefixBase)
    ? cleanPrefixBase
    : `DWAS_${cleanPrefixBase}`

  const cleanBody = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32)

  const combined = `${safePrefix}${cleanBody || 'COURSE'}`
  return /^[A-Za-z_]/.test(combined) ? combined : `DWAS_${combined}`
}

export function getSuspendDataLimit(version: ScormVersion): number {
  return version === '1.2' ? 4096 : 64000
}

/**
 * Counts visited sections from either the compact v2 bitmask format (`{ v: hex }`)
 * or the legacy `{ visited: Record<string, boolean> }` format.
 */
export function countVisitedFromSuspendData(raw: string): number {
  if (!raw || typeof raw !== 'string') return 0
  try {
    const parsed = JSON.parse(raw) as {
      v?: unknown
      visited?: Record<string, unknown>
    }
    if (!parsed || typeof parsed !== 'object') return 0

    if (typeof parsed.v === 'string') {
      let count = 0
      for (let i = 0; i < parsed.v.length; i++) {
        const nibble = Number.parseInt(parsed.v[i], 16)
        if (!Number.isFinite(nibble)) continue
        for (let b = 0; b < 4; b++) {
          if (nibble & (1 << b)) count++
        }
      }
      return count
    }

    if (Array.isArray(parsed.v)) {
      return new Set(parsed.v.filter((n) => typeof n === 'number' && n >= 0)).size
    }

    if (parsed.visited && typeof parsed.visited === 'object') {
      return Object.values(parsed.visited).filter(Boolean).length
    }
  } catch {
    return 0
  }
  return 0
}

function mimeToExt(mime: string): string {
  const m = mime.toLowerCase()
  if (m.includes('png')) return 'png'
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg'
  if (m.includes('webp')) return 'webp'
  if (m.includes('gif')) return 'gif'
  if (m.includes('svg')) return 'svg'
  if (m.includes('avif')) return 'avif'
  if (m.includes('bmp')) return 'bmp'
  if (m.includes('tiff')) return 'tiff'
  if (m.includes('icon')) return 'ico'
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3'
  if (m.includes('wav') || m.includes('wave')) return 'wav'
  if (m.includes('aac')) return 'aac'
  if (m.includes('m4a') || m === 'audio/mp4') return 'm4a'
  if (m.includes('flac')) return 'flac'
  if (m === 'audio/webm') return 'weba'
  if (m.includes('webm')) return 'webm'
  if (m === 'video/ogg') return 'ogv'
  if (m.includes('ogg')) return 'ogg'
  if (m.includes('quicktime')) return 'mov'
  if (m.includes('mp4')) return 'mp4'
  if (m.startsWith('audio/')) return 'mp3'
  if (m.startsWith('video/')) return 'mp4'
  return 'png'
}

function extractEmbeddedAssets(sections: CourseSection[]): {
  assets: ExtractedAsset[]
  rewrittenSections: CourseSection[]
} {
  const seen = new Map<string, string>()
  const assets: ExtractedAsset[] = []

  const rewriteUri = (dataUri: string): string => {
    if (!dataUri) return dataUri
    const existing = seen.get(dataUri)
    if (existing) return `assets/${existing}`

    const b64Match =
      /^data:((?:image|audio|video)\/[a-zA-Z0-9+.-]+)(?:;[^;,]+)*;base64,([\s\S]+)$/i.exec(
        dataUri,
      )
    if (b64Match) {
      const ext = mimeToExt(b64Match[1])
      const fileName = `media-${assets.length + 1}.${ext}`
      seen.set(dataUri, fileName)
      assets.push({
        fileName,
        data: b64Match[2].replace(/\s+/g, ''),
        isBase64: true,
      })
      return `assets/${fileName}`
    }

    const svgRawMatch = /^data:image\/svg\+xml(?:;charset=[^;,]+)?,(.+)$/i.exec(dataUri)
    if (svgRawMatch) {
      const fileName = `media-${assets.length + 1}.svg`
      seen.set(dataUri, fileName)
      let decoded = svgRawMatch[1]
      try {
        decoded = decodeURIComponent(decoded)
      } catch {
        // use raw if already unencoded
      }
      assets.push({ fileName, data: decoded, isBase64: false })
      return `assets/${fileName}`
    }

    return dataUri
  }

  const rewriteHtml = (html: string): string => {
    return html.replace(
      /src=(["'])(data:(?:image|audio|video)\/[^"']+)\1/gi,
      (_m, q: string, uri: string) => {
        return `src=${q}${rewriteUri(uri)}${q}`
      },
    )
  }

  const rewrittenSections = sections.map((sec) => ({
    ...sec,
    blocks: sec.blocks.map((block) => ({
      ...block,
      html: rewriteHtml(block.html),
      imageSrc: block.imageSrc ? rewriteUri(block.imageSrc) : undefined,
      mediaSrc: block.mediaSrc ? rewriteUri(block.mediaSrc) : undefined,
      items: block.items
        ? block.items.map((item) => ({
            ...item,
            imageSrc: item.imageSrc ? rewriteUri(item.imageSrc) : undefined,
          }))
        : undefined,
    })),
  }))

  return { assets, rewrittenSections }
}

function buildManifestXml(
  safeTitle: string,
  settings: ScormSettings,
  sections: CourseSection[],
  assetFileNames: string[],
): string {
  const safeId = toValidXmlIdentifier(safeTitle)
  const titleEscaped = escapeXml(safeTitle)
  const hasQuiz = sections.some((s) => s.quiz.length > 0)
  const gradeWithScore = settings.completionRule !== 'reading' && hasQuiz
  const passingScore = Math.max(0, Math.min(100, Math.round(settings.passingScore)))

  const declaredFiles = [
    'index.html',
    'assets/styles.css',
    'assets/theme.css',
    'assets/scorm-runtime.js',
    'assets/player.js',
    'assets/project.json',
    ...assetFileNames.map((name) => `assets/${name}`),
  ]
  const fileEntries = declaredFiles
    .map((href) => `      <file href="${escapeXml(href)}" />`)
    .join('\n')

  if (settings.version === '1.2') {
    const masteryLine = gradeWithScore
      ? `\n        <adlcp:masteryscore>${passingScore}</adlcp:masteryscore>`
      : ''

    return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${safeId}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="ORG_${safeId}">
    <organization identifier="ORG_${safeId}">
      <title>${titleEscaped}</title>
      <item identifier="ITEM_1" identifierref="RES_1" isvisible="true">
        <title>${titleEscaped}</title>${masteryLine}
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormtype="sco" href="index.html">
${fileEntries}
    </resource>
  </resources>
</manifest>`
  }

  const sequencingBlock = gradeWithScore
    ? `\n        <imsss:sequencing>
          <imsss:objectives>
            <imsss:primaryObjective objectiveID="PRIMARY_OBJ" satisfiedByMeasure="true">
              <imsss:minNormalizedMeasure>${(passingScore / 100).toFixed(2)}</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>`
    : ''

  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${safeId}" version="1.0"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:adlnav="http://www.adlnet.org/xsd/adlnav_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd http://www.adlnet.org/xsd/adlseq_v1p3 adlseq_v1p3.xsd http://www.adlnet.org/xsd/adlnav_v1p3 adlnav_v1p3.xsd http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>2004 3rd Edition</schemaversion>
  </metadata>
  <organizations default="ORG_${safeId}">
    <organization identifier="ORG_${safeId}">
      <title>${titleEscaped}</title>
      <item identifier="ITEM_1" identifierref="RES_1" isvisible="true">
        <title>${titleEscaped}</title>${sequencingBlock}
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormType="sco" href="index.html">
${fileEntries}
    </resource>
  </resources>
</manifest>`
}

function buildPlayerCss(accentStyle: 'dual' | 'moodle' | 'word'): string {
  const primary = accentStyle === 'word' ? '#1A73E8' : '#C85A00'
  const primaryHover = accentStyle === 'word' ? '#1557B0' : '#AD4E00'
  const secondary = accentStyle === 'moodle' ? '#C85A00' : '#1A73E8'

  return `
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
  --primary: ${primary};
  --primary-hover: ${primaryHover};
  --primary-ink: #FFFFFF;
  --primary-soft: #E8F0FE;
  --primary-soft-ink: #1967D2;
  --secondary: ${secondary};
  --secondary-ink: #185ABD;
  --secondary-soft: #EFF5FF;
  --success: #15803D;
  --success-soft: #DCFCE7;
  --success-ink: #166534;
  --warn-soft: #FEF3C7;
  --warn-ink: #92400E;
  --danger: #B91C1C;
  --danger-soft: #FEE2E2;
  --danger-ink: #991B1B;
  --radius: 16px;
  --font-sans: "Plus Jakarta Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
  --font-heading: "Plus Jakarta Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
  --font-body: "Plus Jakarta Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;
  --card-shadow: 0 1px 3px rgba(15, 23, 42, 0.04), 0 10px 30px -15px rgba(15, 23, 42, 0.08);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}
:focus-visible {
  outline: 2px solid var(--secondary);
  outline-offset: 2px;
}
.shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--surface-topbar);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.topbar-inner {
  max-width: 1180px;
  margin: 0 auto;
  padding: 12px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}
.toc-toggle {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  border-radius: 10px;
  padding: 8px 12px;
  cursor: pointer;
  font-weight: 600;
  font-size: 13px;
  min-height: 36px;
  flex-shrink: 0;
}
.course-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ink);
}
.meta-pills {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.pill {
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.pill.done {
  background: var(--success-soft);
  color: var(--success-ink);
}
.pill.warn {
  background: var(--warn-soft);
  color: var(--warn-ink);
}
.progress-track {
  height: 3px;
  width: 100%;
  background: var(--surface-soft);
}
.progress-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, var(--secondary), var(--primary));
  transition: width 280ms cubic-bezier(0.16, 1, 0.3, 1);
}
.workspace {
  flex: 1;
  max-width: 1180px;
  width: 100%;
  margin: 0 auto;
  padding: 24px 20px 80px;
  display: grid;
  grid-template-columns: 270px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}
.workspace.no-toc {
  grid-template-columns: minmax(0, 1fr);
}
.toc {
  position: sticky;
  top: 78px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  max-height: calc(100vh - 104px);
  overflow-y: auto;
}
.toc-heading {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--muted);
  margin: 2px 8px 10px;
}
.toc-item {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 10px;
  padding: 9px 10px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
  color: var(--muted);
  font-family: var(--font-sans);
  font-size: 13.5px;
  font-weight: 500;
  transition: background 150ms ease, color 150ms ease;
}
.toc-item:hover {
  background: var(--surface-soft);
  color: var(--ink);
}
.toc-item.active {
  background: var(--primary-soft);
  color: var(--ink);
  font-weight: 700;
}
.toc-badge {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  border: 1.5px solid var(--border-strong);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
  margin-top: 1px;
  font-variant-numeric: tabular-nums;
}
.toc-item.active .toc-badge {
  border-color: var(--primary);
  background: var(--primary);
  color: var(--primary-ink);
}
.toc-item.visited .toc-badge {
  border-color: var(--success);
  background: var(--success-soft);
  color: var(--success-ink);
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: clamp(18px, 3vw, 40px);
  box-shadow: var(--card-shadow);
  animation: fadeSlide 220ms cubic-bezier(0.16, 1, 0.3, 1);
  min-width: 0;
  overflow-wrap: break-word;
}
@keyframes fadeSlide {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
.sec-kicker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  color: var(--secondary-ink);
  background: var(--secondary-soft);
  padding: 4px 10px;
  border-radius: 999px;
  margin-bottom: 12px;
}
.sec-title {
  margin: 0 0 22px;
  font-family: var(--font-heading);
  font-size: clamp(1.38rem, 2.8vw, 2.05rem);
  line-height: 1.18;
  letter-spacing: -0.02em;
  color: var(--ink);
}
.content-block {
  margin: 0 0 16px;
  font-family: var(--font-body);
  font-size: 16px;
  color: var(--ink-body);
  min-width: 0;
}
.content-block.heading-block {
  margin-top: 24px;
  font-family: var(--font-heading);
  font-size: 1.2rem;
  color: var(--ink);
}
.content-block.callout-block {
  background: var(--secondary-soft);
  border-left: 4px solid var(--secondary);
  padding: 13px 16px;
  border-radius: 0 12px 12px 0;
}
.content-block.callout-block.callout-tip {
  background: var(--success-soft);
  border-left-color: var(--success);
  color: var(--success-ink);
}
.content-block.callout-block.callout-warning {
  background: var(--warn-soft);
  border-left-color: var(--secondary);
  color: var(--warn-ink);
}
.content-block.quote-block blockquote {
  margin: 0;
  padding: 10px 16px;
  border-left: 3px solid var(--primary);
  color: var(--muted);
  font-style: italic;
}
.content-block ul, .content-block ol {
  padding-left: 22px;
  margin: 8px 0;
}
.content-block li {
  margin-bottom: 6px;
}
.content-block img {
  display: block;
  max-width: 100%;
  height: auto;
  border-radius: 12px;
  margin: 18px auto;
  border: 1px solid var(--border);
}
.content-block.img-size-sm img { max-width: min(100%, 300px); }
.content-block.img-size-md img { max-width: min(100%, 520px); }
.content-block.img-size-full img { width: 100%; max-width: 100%; }
.content-block.align-left img { margin-left: 0; margin-right: auto; }
.content-block.align-right img { margin-left: auto; margin-right: 0; }
.content-block.align-center img { margin-left: auto; margin-right: auto; }
.content-block.align-left { text-align: left; }
.content-block.align-center { text-align: center; }
.content-block.align-right { text-align: right; }
.content-block.align-justify { text-align: justify; }
.content-block.size-sm { font-size: 14px; }
.content-block.size-base { font-size: 16px; }
.content-block.size-lg { font-size: 18.5px; }
.content-block.size-xl { font-size: 21px; }
.table-wrap {
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  margin: 18px 0;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  overflow-wrap: normal;
  word-break: normal;
}
.table-wrap.tbl-align-left { width: fit-content; max-width: 100%; margin-left: 0; margin-right: auto; }
.table-wrap.tbl-align-center { width: fit-content; max-width: 100%; margin-left: auto; margin-right: auto; }
.table-wrap.tbl-align-right { width: fit-content; max-width: 100%; margin-left: auto; margin-right: 0; }
.table-wrap.tbl-align-full { width: 100%; }
.table-wrap.tbl-cells-left th, .table-wrap.tbl-cells-left td { text-align: left; }
.table-wrap.tbl-cells-center th, .table-wrap.tbl-cells-center td { text-align: center; }
.table-wrap.tbl-cells-right th, .table-wrap.tbl-cells-right td { text-align: right; }
.table-wrap.tbl-style-striped tbody tr:nth-child(even) td { background: color-mix(in srgb, var(--surface-soft) 72%, var(--surface)); }
.table-wrap.tbl-style-minimal { border-left: none; border-right: none; border-radius: 0; }
.table-wrap.tbl-style-minimal th, .table-wrap.tbl-style-minimal td { border-right: none; }
.table-wrap.tbl-style-minimal th { background: transparent; border-bottom: 2px solid var(--border-strong); }
.table-wrap.tbl-style-compact th, .table-wrap.tbl-style-compact td { padding: 6px 10px; font-size: 13px; }
.content-block table {
  width: 100%;
  min-width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  color: var(--ink-body);
  overflow-wrap: normal;
  word-break: normal;
}
.content-block th, .content-block td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  border-right: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
  overflow-wrap: normal;
  word-break: normal;
}
.content-block th:last-child, .content-block td:last-child {
  border-right: none;
}
.content-block tr:last-child td {
  border-bottom: none;
}
.content-block th {
  background: var(--surface-soft);
  color: var(--ink);
  font-weight: 700;
  white-space: nowrap;
}
.quiz-box {
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--border);
}
.quiz-title {
  margin: 0 0 14px;
  font-family: var(--font-heading);
  font-size: 1.12rem;
  color: var(--ink);
  display: flex;
  align-items: center;
  gap: 8px;
}
.q-card {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
  margin-bottom: 14px;
  background: var(--surface-soft);
}
.q-prompt {
  margin: 0 0 12px;
  font-weight: 700;
  font-size: 15px;
  color: var(--ink);
}
.q-opt {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  margin-bottom: 8px;
  cursor: pointer;
  background: var(--surface);
  color: var(--ink-body);
  transition: border-color 140ms ease, background 140ms ease;
}
.q-opt:hover {
  border-color: var(--primary);
}
.q-opt.correct {
  border-color: var(--success);
  background: var(--success-soft);
  color: var(--success-ink);
}
.q-opt.wrong {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger-ink);
}
.q-feedback {
  margin-top: 8px;
  font-size: 13.5px;
  padding: 9px 12px;
  border-radius: 8px;
}
.q-feedback.ok { background: var(--success-soft); color: var(--success-ink); }
.q-feedback.bad { background: var(--danger-soft); color: var(--danger-ink); }
.nav-footer {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.btn {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  border-radius: 12px;
  padding: 11px 18px;
  font-family: var(--font-sans);
  font-weight: 700;
  font-size: 14px;
  cursor: pointer;
  min-height: 42px;
  transition: transform 120ms ease, background 150ms ease;
}
.btn:active { transform: scale(0.97); }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }
.btn-primary {
  background: var(--primary);
  color: var(--primary-ink);
  border-color: transparent;
}
.btn-primary:hover:not(:disabled) {
  background: var(--primary-hover);
}
.dwas-interactive {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-soft);
  padding: 16px;
  margin: 18px 0;
  min-width: 0;
  max-width: 100%;
}
.dwas-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--primary-soft);
  color: var(--primary-soft-ink);
  font-size: 11.5px;
  font-weight: 700;
  margin-bottom: 8px;
}
.dwas-interactive-title {
  margin: 0 0 8px;
  font-family: var(--font-heading);
  font-size: 1.05rem;
  line-height: 1.3;
  color: var(--ink);
}
.dwas-interactive-body {
  font-size: 15px;
  line-height: 1.65;
  color: var(--ink-body);
  white-space: pre-line;
  overflow-wrap: break-word;
}
.dwas-interactive-img {
  display: block;
  width: 100%;
  max-width: 100%;
  max-height: 340px;
  object-fit: contain;
  border-radius: 10px;
  margin: 12px auto;
  border: 1px solid var(--border);
  background: var(--surface);
}
.dwas-carousel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.dwas-carousel-label {
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
}
.dwas-carousel-nav {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dwas-icon-btn {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  border-radius: 999px;
  padding: 6px 12px;
  font-family: var(--font-sans);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  min-height: 36px;
  transition: background 140ms ease, border-color 140ms ease;
}
.dwas-icon-btn:hover:not(:disabled) {
  border-color: var(--primary);
  background: var(--primary-soft);
}
.dwas-icon-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.dwas-carousel-counter {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  padding: 0 4px;
}
.dwas-carousel-stage {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
  min-height: 120px;
}
.dwas-carousel-dots {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin-top: 12px;
}
.dwas-dot {
  width: 10px;
  height: 10px;
  padding: 0;
  border-radius: 999px;
  border: none;
  background: var(--border-strong);
  cursor: pointer;
  transition: width 160ms ease, background 160ms ease;
}
.dwas-dot.active {
  width: 24px;
  background: var(--primary);
}
.dwas-accordion {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0;
  border: none;
  background: transparent;
}
.dwas-acc-item {
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  overflow: hidden;
}
.dwas-acc-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border: none;
  background: transparent;
  color: var(--ink);
  font-family: var(--font-heading);
  font-size: 15px;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
}
.dwas-acc-btn:hover {
  background: var(--surface-soft);
}
.dwas-acc-chevron {
  width: 24px;
  height: 24px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  flex-shrink: 0;
}
.dwas-acc-panel {
  padding: 0 16px 16px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
.dwas-tablist {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.dwas-tab-btn {
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--muted);
  border-radius: 999px;
  padding: 8px 14px;
  font-family: var(--font-sans);
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  min-height: 36px;
  transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
}
.dwas-tab-btn:hover {
  color: var(--ink);
  border-color: var(--primary);
}
.dwas-tab-btn.active {
  background: var(--primary);
  color: var(--primary-ink);
  border-color: transparent;
}
.dwas-tabpanel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
}
.dwas-fc-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.dwas-fc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 14px;
}
.dwas-fc-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.dwas-fc-card {
  perspective: 1000px;
  cursor: pointer;
  border-radius: 14px;
  min-width: 0;
}
.dwas-fc-inner {
  display: grid;
  transform-style: preserve-3d;
  transition: transform 360ms cubic-bezier(0.16, 1, 0.3, 1);
}
.dwas-fc-card.flipped .dwas-fc-inner {
  transform: rotateY(180deg);
}
.dwas-fc-face {
  grid-area: 1 / 1;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  padding: 16px;
  min-height: 150px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
}
.dwas-fc-back {
  transform: rotateY(180deg);
  background: var(--primary-soft);
  border-color: var(--primary);
}
.dwas-fc-hint {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--muted);
}
.dwas-fc-footer {
  display: flex;
  justify-content: flex-end;
}
.dwas-fc-toggle {
  width: 100%;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  border-radius: 999px;
  padding: 7px 12px;
  font-family: var(--font-sans);
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  min-height: 36px;
}
.dwas-fc-toggle:hover {
  border-color: var(--primary);
  color: var(--primary-soft-ink);
}
.dwas-timeline {
  list-style: none;
  margin: 18px 0;
  padding: 0;
  position: relative;
}
.dwas-tl-item {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr);
  gap: 14px;
  position: relative;
  padding-bottom: 16px;
}
.dwas-tl-item:last-child {
  padding-bottom: 0;
}
.dwas-tl-item:not(:last-child)::before {
  content: "";
  position: absolute;
  left: 15px;
  top: 34px;
  bottom: 0;
  width: 2px;
  background: var(--border-strong);
}
.dwas-tl-marker {
  width: 32px;
  height: 32px;
  border-radius: 999px;
  background: var(--primary);
  color: var(--primary-ink);
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
  position: relative;
  z-index: 1;
}
.dwas-tl-card {
  background: var(--surface-soft);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 16px;
  min-width: 0;
}
.dwas-media-card {
  margin: 18px 0;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-soft);
}
.dwas-media-title {
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: 15px;
  color: var(--ink);
  margin-bottom: 10px;
}
.dwas-media-img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: 12px;
  border: 1px solid var(--border);
}
.dwas-audio {
  width: 100%;
  display: block;
}
.dwas-video {
  width: 100%;
  max-width: 100%;
  max-height: 440px;
  display: block;
  border-radius: 12px;
  background: #000000;
}
.dwas-media-caption {
  margin-top: 10px;
  font-size: 13.5px;
  color: var(--muted);
}
.dwas-media-empty {
  padding: 20px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
  text-align: center;
  color: var(--muted);
  font-size: 13.5px;
}
.q-match-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.q-match-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface);
}
.q-match-row.correct {
  border-color: var(--success);
  background: var(--success-soft);
  color: var(--success-ink);
}
.q-match-row.wrong {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger-ink);
}
.q-match-left {
  flex: 1 1 190px;
  font-weight: 600;
  font-size: 14px;
  color: var(--ink);
  min-width: 0;
}
.q-match-right {
  flex: 1 1 210px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.q-match-select {
  width: 100%;
  max-width: 100%;
  min-height: 38px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13.5px;
}
.q-match-status {
  font-size: 12px;
  font-weight: 700;
}
@media (max-width: 860px) {
  .topbar-inner {
    padding: 10px 12px;
  }
  .workspace {
    grid-template-columns: minmax(0, 1fr);
    padding: 14px 12px 64px;
  }
  .toc {
    position: static;
    display: none;
    max-height: none;
  }
  .toc.open {
    display: block;
  }
}
@media (max-width: 480px) {
  .nav-footer .btn {
    flex: 1 1 auto;
    text-align: center;
  }
  .q-match-row {
    flex-direction: column;
    align-items: stretch;
  }
  .q-match-left, .q-match-right {
    flex: 1 1 auto;
    width: 100%;
  }
  .dwas-carousel-stage, .dwas-tabpanel {
    padding: 14px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .card {
    animation: none;
  }
  .progress-fill, .btn, .toc-item, .q-opt, .dwas-icon-btn, .dwas-dot, .dwas-tab-btn, .dwas-fc-inner {
    transition: none;
  }
  .dwas-fc-card.flipped .dwas-fc-inner {
    transform: none;
  }
  .dwas-fc-card .dwas-fc-back {
    transform: none;
    display: none;
  }
  .dwas-fc-card.flipped .dwas-fc-front {
    display: none;
  }
  .dwas-fc-card.flipped .dwas-fc-back {
    display: flex;
  }
}
`
}

function buildScormRuntimeJs(version: ScormVersion): string {
  const maxSuspend = getSuspendDataLimit(version)
  return `
(function () {
  var VERSION = '${version}';
  var MAX_SUSPEND = ${maxSuspend};
  var apiHandle = null;
  var initialized = false;
  var terminated = false;
  var startTime = 0;
  var lastStatus = 'incomplete';
  var lastError = '0';

  function scanParents(win) {
    var attempts = 0;
    var key = VERSION === '1.2' ? 'API' : 'API_1484_11';
    while (win && attempts < 50) {
      try {
        if (win[key]) return win[key];
        if (win.parent && win.parent !== win) {
          win = win.parent;
        } else {
          break;
        }
      } catch (e) {
        break;
      }
      attempts++;
    }
    return null;
  }

  function findApi(win) {
    var direct = scanParents(win);
    if (direct) return direct;
    try {
      if (win && win.opener) {
        var fromOpener = scanParents(win.opener);
        if (fromOpener) return fromOpener;
      }
    } catch (e) {}
    try {
      if (window.top && window.top.opener) {
        var fromTopOpener = scanParents(window.top.opener);
        if (fromTopOpener) return fromTopOpener;
      }
    } catch (e) {}
    return null;
  }

  function call(fn12, fn2004, args) {
    if (!apiHandle) return '';
    try {
      var fn = VERSION === '1.2' ? apiHandle[fn12] : apiHandle[fn2004];
      if (typeof fn === 'function') {
        return String(fn.apply(apiHandle, args || []));
      }
    } catch (e) {}
    return '';
  }

  function readLastError() {
    if (!apiHandle) return '0';
    var code = call('LMSGetLastError', 'GetLastError', []);
    lastError = code || '0';
    return lastError;
  }

  function setSingle(key, strVal) {
    if (terminated || !initialized) return 'false';
    if (VERSION === '1.2' && key === 'cmi.suspend_data' && strVal.length > MAX_SUSPEND) {
      return 'false';
    }
    if (!apiHandle) {
      try {
        localStorage.setItem('dwas_standalone_' + VERSION + '_' + key, strVal);
      } catch (e) {}
      return 'true';
    }
    var res = call('LMSSetValue', 'SetValue', [key, strVal]);
    if (res !== 'true' && res !== '1') {
      readLastError();
    } else {
      lastError = '0';
    }
    return res;
  }

  function getSingle(key) {
    if (terminated || !initialized) return '';
    if (!apiHandle) {
      try {
        return localStorage.getItem('dwas_standalone_' + VERSION + '_' + key) || '';
      } catch (e) {
        return '';
      }
    }
    var val = call('LMSGetValue', 'GetValue', [key]);
    readLastError();
    return val;
  }

  function formatSessionTime(ms) {
    var totalSec = Math.max(0, Math.floor(ms / 1000));
    var hours = Math.floor(totalSec / 3600);
    var mins = Math.floor((totalSec % 3600) / 60);
    var secs = totalSec % 60;
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    if (VERSION === '1.2') {
      var cappedHours = Math.min(9999, hours);
      return pad(cappedHours) + ':' + pad(mins) + ':' + pad(secs);
    }
    return 'PT' + hours + 'H' + mins + 'M' + secs + 'S';
  }

  var ScormBridge = {
    init: function () {
      if (initialized && !terminated) return true;
      if (terminated) return false;
      apiHandle = findApi(window);
      if (apiHandle) {
        var res = call('LMSInitialize', 'Initialize', ['']);
        if (res === 'true' || res === '1') {
          initialized = true;
          lastError = '0';
        } else {
          var code = readLastError();
          // 101 (SCORM 1.2) or 103 (SCORM 2004): already initialized
          if (code === '101' || code === '103') {
            initialized = true;
          }
        }
      } else {
        initialized = true;
      }
      if (initialized && !startTime) {
        startTime = Date.now();
      }
      return initialized;
    },
    getLastError: function () {
      return lastError;
    },
    get: function (key12, key2004) {
      return getSingle(VERSION === '1.2' ? key12 : key2004);
    },
    set: function (key12, key2004, val) {
      return setSingle(VERSION === '1.2' ? key12 : key2004, String(val));
    },
    commit: function () {
      if (terminated || !initialized) return 'false';
      if (!apiHandle) return 'true';
      var res = call('LMSCommit', 'Commit', ['']);
      if (res !== 'true' && res !== '1') {
        readLastError();
      }
      return res;
    },
    finish: function () {
      if (terminated || !initialized) return;
      terminated = true;
      if (apiHandle) {
        var elapsed = startTime ? Date.now() - startTime : 0;
        var sessionTime = formatSessionTime(elapsed);
        var isDone = lastStatus === 'completed' || lastStatus === 'passed';
        if (VERSION === '1.2') {
          call('LMSSetValue', 'SetValue', ['cmi.core.session_time', sessionTime]);
          call('LMSSetValue', 'SetValue', ['cmi.core.exit', isDone ? '' : 'suspend']);
        } else {
          call('LMSSetValue', 'SetValue', ['cmi.session_time', sessionTime]);
          call('LMSSetValue', 'SetValue', ['cmi.exit', isDone ? 'normal' : 'suspend']);
        }
        call('LMSCommit', 'Commit', ['']);
        call('LMSFinish', 'Terminate', ['']);
        readLastError();
      }
    },
    setBookmark: function (idx) {
      return this.set('cmi.core.lesson_location', 'cmi.location', String(idx));
    },
    getBookmark: function () {
      var raw = this.get('cmi.core.lesson_location', 'cmi.location');
      var parsed = parseInt(raw, 10);
      return isNaN(parsed) ? 0 : parsed;
    },
    setSuspendData: function (objOrString) {
      try {
        var raw = typeof objOrString === 'string' ? objOrString : JSON.stringify(objOrString);
        if (raw.length > MAX_SUSPEND && typeof objOrString === 'object' && objOrString !== null) {
          var clone = {};
          if (objOrString.v !== undefined) clone.v = objOrString.v;
          if (objOrString.s !== undefined) clone.s = objOrString.s;
          raw = JSON.stringify(clone);
          if (raw.length > MAX_SUSPEND && typeof clone.v === 'string') {
            raw = JSON.stringify({ v: clone.v.slice(0, Math.max(1, MAX_SUSPEND - 10)) });
          }
        }
        if (raw.length > MAX_SUSPEND) {
          raw = raw.slice(0, MAX_SUSPEND);
        }
        return setSingle('cmi.suspend_data', raw);
      } catch (e) {
        return 'false';
      }
    },
    getSuspendData: function () {
      try {
        var raw = getSingle('cmi.suspend_data');
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },
    reportProgress: function (opts) {
      if (terminated || !initialized) return;
      lastStatus = opts.status12 || (opts.completed ? 'completed' : 'incomplete');
      if (VERSION === '1.2') {
        if (typeof opts.score === 'number') {
          setSingle('cmi.core.score.min', '0');
          setSingle('cmi.core.score.max', '100');
          setSingle('cmi.core.score.raw', String(Math.round(opts.score)));
        }
        setSingle('cmi.core.lesson_status', opts.status12);
      } else {
        setSingle('cmi.completion_status', opts.completed ? 'completed' : 'incomplete');
        if (typeof opts.score === 'number') {
          var rounded = Math.max(0, Math.min(100, Math.round(opts.score)));
          setSingle('cmi.score.min', '0');
          setSingle('cmi.score.max', '100');
          setSingle('cmi.score.raw', String(rounded));
          setSingle('cmi.score.scaled', (rounded / 100).toFixed(2));
        }
        if (opts.success2004) {
          setSingle('cmi.success_status', opts.success2004);
        }
      }
      this.commit();
    }
  };

  window.ScormBridge = ScormBridge;
  window.addEventListener('beforeunload', function () { ScormBridge.finish(); });
  window.addEventListener('pagehide', function () { ScormBridge.finish(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      ScormBridge.commit();
    }
  });
})();
`
}

interface ExportableCoursePayload {
  title: string
  version: ScormVersion
  completionRule: 'reading' | 'quiz' | 'hybrid'
  passingScore: number
  showToc: boolean
  showProgress: boolean
  bookmarking: boolean
  sections: Array<{
    id: string
    title: string
    blocks: Array<{
      kind: string
      html: string
      text: string
      imageSrc?: string
      imageAlt?: string
      imageSize?: 'sm' | 'md' | 'full'
      textAlign?: 'left' | 'center' | 'right' | 'justify'
      fontSize?: 'sm' | 'base' | 'lg' | 'xl'
      tableStyle?: 'bordered' | 'striped' | 'minimal' | 'compact'
      tableAlign?: 'left' | 'center' | 'right' | 'full'
      tableCellAlign?: 'left' | 'center' | 'right'
      items?: InteractiveItem[]
      mediaKind?: MediaKind
      mediaSrc?: string
      mediaTitle?: string
      mediaCaption?: string
      calloutVariant?: 'info' | 'tip' | 'warning'
    }>
    quiz: QuizQuestion[]
  }>
}

function buildPlayerJs(payload: ExportableCoursePayload): string {
  const maxSuspend = getSuspendDataLimit(payload.version)
  const safeJson = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

  return `
(function () {
  var COURSE = ${safeJson};
  var MAX_SUSPEND = ${maxSuspend};
  var state = {
    current: 0,
    visited: {},
    answers: {},
    submittedSections: {},
    score: null,
    status12: 'incomplete',
    tocOpen: false
  };

  var allQuestions = [];
  var secIdToIndex = {};
  (COURSE.sections || []).forEach(function (sec, sIdx) {
    secIdToIndex[sec.id] = sIdx;
    (sec.quiz || []).forEach(function (q) {
      allQuestions.push({ q: q, sIdx: sIdx, qIdx: allQuestions.length });
    });
  });

  function el(id) { return document.getElementById(id); }

  function encodeBitmask(map, len) {
    var hex = '';
    for (var i = 0; i < len; i += 4) {
      var nibble = 0;
      if (map[i]) nibble |= 1;
      if (map[i + 1]) nibble |= 2;
      if (map[i + 2]) nibble |= 4;
      if (map[i + 3]) nibble |= 8;
      hex += nibble.toString(16);
    }
    return hex.replace(/0+$/, '') || '0';
  }

  function decodeBitmask(hex, len) {
    var out = {};
    if (typeof hex !== 'string') return out;
    for (var j = 0; j < hex.length; j++) {
      var nibble = parseInt(hex.charAt(j), 16);
      if (isNaN(nibble)) continue;
      for (var b = 0; b < 4; b++) {
        var idx = j * 4 + b;
        if (idx < len && (nibble & (1 << b))) {
          out[idx] = true;
        }
      }
    }
    return out;
  }

  function buildCompactSuspendData() {
    var len = COURSE.sections.length;
    var v = encodeBitmask(state.visited, len);

    var subByIdx = {};
    Object.keys(state.submittedSections).forEach(function (secId) {
      if (state.submittedSections[secId] && secIdToIndex[secId] !== undefined) {
        subByIdx[secIdToIndex[secId]] = true;
      }
    });
    var s = encodeBitmask(subByIdx, len);

    var a = {};
    allQuestions.forEach(function (item) {
      var picked = state.answers[item.q.id];
      if (!picked || picked.length === 0) return;

      if (item.q.type === 'matching') {
        var pairs = item.q.pairs || [];
        var pairIndices = [];
        var hasAny = false;
        for (var pi = 0; pi < pairs.length; pi++) {
          var pid = picked[pi] || '';
          var foundIdx = -1;
          if (pid) {
            for (var pj = 0; pj < pairs.length; pj++) {
              if (pairs[pj].id === pid) {
                foundIdx = pj;
                hasAny = true;
                break;
              }
            }
          }
          pairIndices.push(foundIdx);
        }
        if (hasAny) {
          a[String(item.qIdx)] = pairIndices;
        }
        return;
      }

      var optIndices = [];
      picked.forEach(function (optId) {
        for (var i = 0; i < (item.q.options || []).length; i++) {
          if (item.q.options[i].id === optId) {
            optIndices.push(i);
            break;
          }
        }
      });
      if (optIndices.length > 0) {
        a[String(item.qIdx)] = item.q.type !== 'multiple' && optIndices.length === 1
          ? optIndices[0]
          : optIndices;
      }
    });

    var compact = { v: v };
    if (s !== '0') compact.s = s;
    if (Object.keys(a).length > 0) compact.a = a;

    var json = JSON.stringify(compact);
    if (json.length > MAX_SUSPEND && compact.a) {
      var keys = Object.keys(compact.a);
      while (keys.length > 0 && json.length > MAX_SUSPEND) {
        delete compact.a[keys.shift()];
        if (Object.keys(compact.a).length === 0) delete compact.a;
        json = JSON.stringify(compact);
      }
    }
    if (json.length > MAX_SUSPEND && compact.s) {
      delete compact.s;
      json = JSON.stringify(compact);
    }
    if (json.length > MAX_SUSPEND) {
      var overhead = JSON.stringify({ v: '' }).length;
      compact.v = compact.v.slice(0, Math.max(1, MAX_SUSPEND - overhead));
    }
    return compact;
  }

  function restoreSuspendData(saved) {
    if (!saved || typeof saved !== 'object') return;
    var len = COURSE.sections.length;

    if (typeof saved.v === 'string') {
      state.visited = decodeBitmask(saved.v, len);
    } else if (Array.isArray(saved.v)) {
      saved.v.forEach(function (idx) {
        if (typeof idx === 'number' && idx >= 0 && idx < len) state.visited[idx] = true;
      });
    } else if (saved.visited && typeof saved.visited === 'object') {
      state.visited = saved.visited;
    }

    if (typeof saved.s === 'string') {
      var subMap = decodeBitmask(saved.s, len);
      Object.keys(subMap).forEach(function (k) {
        var sec = COURSE.sections[Number(k)];
        if (sec) state.submittedSections[sec.id] = true;
      });
    } else if (saved.submittedSections && typeof saved.submittedSections === 'object') {
      state.submittedSections = saved.submittedSections;
    }

    if (saved.a && typeof saved.a === 'object') {
      Object.keys(saved.a).forEach(function (k) {
        var item = allQuestions[Number(k)];
        if (!item) return;
        var rawOpt = saved.a[k];
        if (item.q.type === 'matching') {
          var pairs = item.q.pairs || [];
          var pIdxs = Array.isArray(rawOpt) ? rawOpt : [rawOpt];
          var pairIds = pIdxs.map(function (pi) {
            var num = Number(pi);
            return num >= 0 && pairs[num] ? pairs[num].id : '';
          });
          if (pairIds.some(Boolean)) state.answers[item.q.id] = pairIds;
          return;
        }
        var idxs = Array.isArray(rawOpt) ? rawOpt : [rawOpt];
        var optIds = [];
        idxs.forEach(function (oi) {
          var opt = item.q.options && item.q.options[Number(oi)];
          if (opt) optIds.push(opt.id);
        });
        if (optIds.length > 0) state.answers[item.q.id] = optIds;
      });
    } else if (saved.answers && typeof saved.answers === 'object') {
      state.answers = saved.answers;
    }
  }

  function quizSections() {
    return COURSE.sections.filter(function (s) { return s.quiz && s.quiz.length > 0; });
  }

  function totalQuizCount() {
    return COURSE.sections.reduce(function (acc, s) { return acc + (s.quiz ? s.quiz.length : 0); }, 0);
  }

  function allQuizzesSubmitted() {
    var qs = quizSections();
    if (qs.length === 0) return false;
    return qs.every(function (s) { return !!state.submittedSections[s.id]; });
  }

  function isMatchingRowCorrect(q, pair, pickedVal) {
    if (!pickedVal) return false;
    if (pickedVal === pair.id) return true;
    var pairs = q.pairs || [];
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].id === pickedVal && pairs[i].right === pair.right) {
        return true;
      }
    }
    return false;
  }

  function isQuestionCorrect(q) {
    var picked = state.answers[q.id] || [];
    if (q.type === 'matching') {
      var pairs = q.pairs || [];
      if (pairs.length === 0) return false;
      for (var i = 0; i < pairs.length; i++) {
        if (!isMatchingRowCorrect(q, pairs[i], picked[i] || '')) {
          return false;
        }
      }
      return true;
    }
    var opts = q.options || [];
    var expected = opts.filter(function (o) { return o.correct; }).map(function (o) { return o.id; });
    return picked.length === expected.length && expected.every(function (id) { return picked.indexOf(id) !== -1; });
  }

  function shufflePairsDeterministic(pairs, seedStr) {
    var list = (pairs || []).slice();
    if (list.length <= 1) return list;
    var hash = 2166136261;
    for (var i = 0; i < seedStr.length; i++) {
      hash = ((hash ^ seedStr.charCodeAt(i)) * 33) >>> 0;
    }
    for (var j = list.length - 1; j > 0; j--) {
      hash = (hash * 1664525 + 1013904223) >>> 0;
      var k = hash % (j + 1);
      var tmp = list[j];
      list[j] = list[k];
      list[k] = tmp;
    }
    var sameOrder = list.every(function (p, idx) { return p.id === pairs[idx].id; });
    if (sameOrder) {
      list.push(list.shift());
    }
    return list;
  }

  function computeScore() {
    var total = 0;
    var correct = 0;
    COURSE.sections.forEach(function (sec) {
      (sec.quiz || []).forEach(function (q) {
        total++;
        if (isQuestionCorrect(q)) correct++;
      });
    });
    return total === 0 ? 100 : Math.round((correct / total) * 100);
  }

  function syncScorm() {
    var visitedCount = Object.keys(state.visited).filter(function (k) { return !!state.visited[k]; }).length;
    var allRead = COURSE.sections.length > 0 && visitedCount >= COURSE.sections.length;
    var quizCount = totalQuizCount();
    var readyToGrade = allQuizzesSubmitted();
    var score = readyToGrade ? computeScore() : null;
    state.score = score;

    var status12 = 'incomplete';
    var completed2004 = false;
    var success2004 = 'unknown';

    if (COURSE.completionRule === 'reading' || (COURSE.completionRule === 'hybrid' && quizCount === 0)) {
      status12 = allRead ? 'completed' : 'incomplete';
      completed2004 = allRead;
      success2004 = allRead ? 'passed' : 'unknown';
    } else if (COURSE.completionRule === 'quiz' && quizCount > 0) {
      if (readyToGrade && score !== null) {
        var passed = score >= COURSE.passingScore;
        status12 = passed ? 'passed' : 'failed';
        completed2004 = true;
        success2004 = passed ? 'passed' : 'failed';
      }
    } else if (COURSE.completionRule === 'hybrid' && quizCount > 0) {
      if (allRead && readyToGrade && score !== null) {
        var passHybrid = score >= COURSE.passingScore;
        status12 = passHybrid ? 'passed' : 'failed';
        completed2004 = true;
        success2004 = passHybrid ? 'passed' : 'failed';
      }
    }

    state.status12 = status12;

    if (COURSE.bookmarking) {
      window.ScormBridge.setBookmark(state.current);
      window.ScormBridge.setSuspendData(buildCompactSuspendData());
    }

    window.ScormBridge.reportProgress({
      status12: status12,
      completed: completed2004,
      success2004: success2004,
      score: score !== null ? score : undefined
    });

    updateHeaderStatus(visitedCount, status12);
  }

  function updateHeaderStatus(visitedCount, status12) {
    var total = Math.max(1, COURSE.sections.length);
    var pct = Math.min(100, Math.round((visitedCount / total) * 100));
    var fill = el('progressFill');
    if (fill) fill.style.width = pct + '%';

    var pagePill = el('pagePill');
    if (pagePill) {
      pagePill.textContent = COURSE.sections.length > 0
        ? (state.current + 1) + ' / ' + COURSE.sections.length
        : '0 / 0';
    }

    var statusPill = el('statusPill');
    if (statusPill) {
      if (status12 === 'completed' || status12 === 'passed') {
        statusPill.textContent = state.score !== null ? 'Aprobado · ' + state.score + '%' : 'Completado';
        statusPill.className = 'pill done';
      } else if (status12 === 'failed') {
        statusPill.textContent = 'Revisar · ' + state.score + '%';
        statusPill.className = 'pill warn';
      } else {
        statusPill.textContent = pct + '% visto';
        statusPill.className = 'pill';
      }
    }
  }

  function renderToc() {
    var toc = el('tocList');
    if (!toc) return;
    toc.innerHTML = '';
    COURSE.sections.forEach(function (sec, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      var isActive = idx === state.current;
      var isVisited = !!state.visited[idx];
      btn.className = 'toc-item' + (isActive ? ' active' : '') + (isVisited && !isActive ? ' visited' : '');
      if (isActive) btn.setAttribute('aria-current', 'page');

      var badge = document.createElement('span');
      badge.className = 'toc-badge';
      badge.textContent = isVisited && !isActive ? '✓' : String(idx + 1);

      var label = document.createElement('span');
      label.textContent = sec.title;

      btn.appendChild(badge);
      btn.appendChild(label);
      btn.onclick = function () {
        goTo(idx);
        state.tocOpen = false;
        var nav = el('tocPanel');
        var toggle = el('tocToggleBtn');
        if (nav) nav.classList.remove('open');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
      };
      toc.appendChild(btn);
    });
  }

  function wrapNestedTables(rootEl) {
    var tables = rootEl.querySelectorAll('table');
    for (var i = 0; i < tables.length; i++) {
      var tbl = tables[i];
      if (!tbl.parentNode || (tbl.parentNode.className || '').indexOf('table-wrap') === -1) {
        var wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        tbl.parentNode.insertBefore(wrap, tbl);
        wrap.appendChild(tbl);
      }
    }
  }

  function safeMediaUrl(url) {
    if (!url || typeof url !== 'string') return '';
    var trimmed = url.trim();
    if (!trimmed) return '';
    var lower = trimmed.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('vbscript:') === 0) {
      return '';
    }
    if (lower.indexOf('data:') === 0) {
      var slashIdx = lower.indexOf('/');
      var mediaType = slashIdx > 5 ? lower.slice(5, slashIdx) : '';
      if (mediaType === 'image' || mediaType === 'audio' || mediaType === 'video') {
        return trimmed;
      }
      return '';
    }
    if (
      lower.indexOf('assets/') === 0 ||
      lower.indexOf('https://') === 0 ||
      lower.indexOf('http://') === 0
    ) {
      return trimmed;
    }
    if (trimmed.indexOf(':') === -1) return trimmed;
    return '';
  }

  function buildInteractiveImg(src, alt) {
    var safe = safeMediaUrl(src);
    if (!safe) return null;
    var img = document.createElement('img');
    img.className = 'dwas-interactive-img';
    img.src = safe;
    img.alt = alt || 'Imagen';
    return img;
  }

  function renderCarouselBlock(blk) {
    var items = blk.items || [];
    if (items.length === 0) return null;

    var root = document.createElement('div');
    root.className = 'dwas-interactive dwas-carousel';
    root.tabIndex = 0;
    root.setAttribute('role', 'region');
    root.setAttribute('aria-roledescription', 'carrusel');
    root.setAttribute('aria-label', 'Carrusel interactivo');

    var head = document.createElement('div');
    head.className = 'dwas-carousel-head';

    var label = document.createElement('span');
    label.className = 'dwas-carousel-label';
    label.textContent = 'Carrusel interactivo';

    var nav = document.createElement('div');
    nav.className = 'dwas-carousel-nav';

    var prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'dwas-icon-btn dwas-c-prev';
    prevBtn.textContent = '← Anterior';
    prevBtn.setAttribute('aria-label', 'Diapositiva anterior');

    var counter = document.createElement('span');
    counter.className = 'dwas-carousel-counter';

    var nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'dwas-icon-btn dwas-c-next';
    nextBtn.textContent = 'Siguiente →';
    nextBtn.setAttribute('aria-label', 'Diapositiva siguiente');

    nav.appendChild(prevBtn);
    nav.appendChild(counter);
    nav.appendChild(nextBtn);
    head.appendChild(label);
    head.appendChild(nav);
    root.appendChild(head);

    var stage = document.createElement('div');
    stage.className = 'dwas-carousel-stage';
    root.appendChild(stage);

    var dotsWrap = document.createElement('div');
    dotsWrap.className = 'dwas-carousel-dots';
    root.appendChild(dotsWrap);

    var activeIdx = 0;
    var dotButtons = [];

    function renderSlide(nextIdx) {
      if (nextIdx < 0) nextIdx = 0;
      if (nextIdx >= items.length) nextIdx = items.length - 1;
      activeIdx = nextIdx;

      var item = items[activeIdx];
      stage.innerHTML = '';

      if (item.badge) {
        var badge = document.createElement('span');
        badge.className = 'dwas-badge';
        badge.textContent = item.badge;
        stage.appendChild(badge);
      }

      var title = document.createElement('h4');
      title.className = 'dwas-interactive-title';
      title.textContent = item.title || ('Diapositiva ' + (activeIdx + 1));
      stage.appendChild(title);

      var img = buildInteractiveImg(item.imageSrc, item.imageAlt || item.title);
      if (img) stage.appendChild(img);

      if (item.body) {
        var body = document.createElement('div');
        body.className = 'dwas-interactive-body';
        body.textContent = item.body;
        stage.appendChild(body);
      }

      counter.textContent = (activeIdx + 1) + ' / ' + items.length;
      prevBtn.disabled = activeIdx === 0;
      nextBtn.disabled = activeIdx === items.length - 1;

      dotButtons.forEach(function (dot, dIdx) {
        var isCurr = dIdx === activeIdx;
        dot.className = 'dwas-dot' + (isCurr ? ' active' : '');
        dot.setAttribute('aria-current', isCurr ? 'true' : 'false');
      });
    }

    items.forEach(function (_item, idx) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'dwas-dot';
      dot.setAttribute('aria-label', 'Ir a diapositiva ' + (idx + 1));
      dot.onclick = function () {
        renderSlide(idx);
      };
      dotButtons.push(dot);
      dotsWrap.appendChild(dot);
    });

    prevBtn.onclick = function () {
      renderSlide(activeIdx - 1);
    };
    nextBtn.onclick = function () {
      renderSlide(activeIdx + 1);
    };
    root.onkeydown = function (ev) {
      if (ev && ev.key === 'ArrowRight') {
        if (ev.preventDefault) ev.preventDefault();
        renderSlide(activeIdx + 1);
      } else if (ev && ev.key === 'ArrowLeft') {
        if (ev.preventDefault) ev.preventDefault();
        renderSlide(activeIdx - 1);
      }
    };

    renderSlide(0);
    return root;
  }

  function renderAccordionBlock(blk) {
    var items = blk.items || [];
    if (items.length === 0) return null;

    var root = document.createElement('div');
    root.className = 'dwas-interactive dwas-accordion';

    items.forEach(function (item, idx) {
      var isOpen = idx === 0;
      var card = document.createElement('div');
      card.className = 'dwas-acc-item';

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dwas-acc-btn';
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');

      var titleWrap = document.createElement('span');
      titleWrap.textContent = (item.badge ? item.badge + ' · ' : '') + (item.title || ('Apartado ' + (idx + 1)));

      var chevron = document.createElement('span');
      chevron.className = 'dwas-acc-chevron';
      chevron.textContent = isOpen ? '−' : '+';

      btn.appendChild(titleWrap);
      btn.appendChild(chevron);

      var panel = document.createElement('div');
      panel.className = 'dwas-acc-panel';
      panel.style.display = isOpen ? '' : 'none';
      panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');

      var img = buildInteractiveImg(item.imageSrc, item.imageAlt || item.title);
      if (img) panel.appendChild(img);

      if (item.body) {
        var body = document.createElement('div');
        body.className = 'dwas-interactive-body';
        body.textContent = item.body;
        panel.appendChild(body);
      }

      btn.onclick = function () {
        isOpen = !isOpen;
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        chevron.textContent = isOpen ? '−' : '+';
        panel.style.display = isOpen ? '' : 'none';
        panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
      };

      card.appendChild(btn);
      card.appendChild(panel);
      root.appendChild(card);
    });

    return root;
  }

  function renderTabsBlock(blk) {
    var items = blk.items || [];
    if (items.length === 0) return null;

    var root = document.createElement('div');
    root.className = 'dwas-interactive dwas-tabs';

    var tablist = document.createElement('div');
    tablist.className = 'dwas-tablist';
    tablist.setAttribute('role', 'tablist');
    root.appendChild(tablist);

    var panel = document.createElement('div');
    panel.className = 'dwas-tabpanel';
    panel.setAttribute('role', 'tabpanel');
    root.appendChild(panel);

    var tabButtons = [];
    var activeIdx = 0;

    function selectTab(nextIdx) {
      if (nextIdx < 0) nextIdx = items.length - 1;
      if (nextIdx >= items.length) nextIdx = 0;
      activeIdx = nextIdx;

      tabButtons.forEach(function (tb, tIdx) {
        var active = tIdx === activeIdx;
        tb.className = 'dwas-tab-btn' + (active ? ' active' : '');
        tb.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      var item = items[activeIdx];
      panel.innerHTML = '';

      if (item.badge) {
        var badge = document.createElement('span');
        badge.className = 'dwas-badge';
        badge.textContent = item.badge;
        panel.appendChild(badge);
      }

      var title = document.createElement('h4');
      title.className = 'dwas-interactive-title';
      title.textContent = item.title || ('Pestaña ' + (activeIdx + 1));
      panel.appendChild(title);

      var img = buildInteractiveImg(item.imageSrc, item.imageAlt || item.title);
      if (img) panel.appendChild(img);

      if (item.body) {
        var body = document.createElement('div');
        body.className = 'dwas-interactive-body';
        body.textContent = item.body;
        panel.appendChild(body);
      }
    }

    items.forEach(function (item, idx) {
      var tabBtn = document.createElement('button');
      tabBtn.type = 'button';
      tabBtn.className = 'dwas-tab-btn';
      tabBtn.setAttribute('role', 'tab');
      tabBtn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
      tabBtn.textContent = item.title || ('Pestaña ' + (idx + 1));
      tabBtn.onclick = function () {
        selectTab(idx);
      };
      tabBtn.onkeydown = function (ev) {
        if (ev && ev.key === 'ArrowRight') {
          if (ev.preventDefault) ev.preventDefault();
          selectTab(activeIdx + 1);
          tabButtons[activeIdx].focus();
        } else if (ev && ev.key === 'ArrowLeft') {
          if (ev.preventDefault) ev.preventDefault();
          selectTab(activeIdx - 1);
          tabButtons[activeIdx].focus();
        }
      };
      tabButtons.push(tabBtn);
      tablist.appendChild(tabBtn);
    });

    selectTab(0);
    return root;
  }

  function renderFlashcardsBlock(blk) {
    var items = blk.items || [];
    if (items.length === 0) return null;

    var root = document.createElement('div');
    root.className = 'dwas-interactive dwas-flashcards';

    var flippedMap = {};
    var head = document.createElement('div');
    head.className = 'dwas-fc-head';

    var label = document.createElement('span');
    label.className = 'dwas-carousel-label';
    label.textContent = 'Tarjetas de repaso';

    var statusPill = document.createElement('span');
    statusPill.className = 'pill';
    statusPill.textContent = '0 / ' + items.length + ' volteadas';

    head.appendChild(label);
    head.appendChild(statusPill);
    root.appendChild(head);

    var grid = document.createElement('div');
    grid.className = 'dwas-fc-grid';
    root.appendChild(grid);

    function refreshCounter() {
      var count = Object.keys(flippedMap).filter(function (k) { return !!flippedMap[k]; }).length;
      statusPill.textContent = count + ' / ' + items.length + ' volteadas';
      statusPill.className = count === items.length ? 'pill done' : 'pill';
    }

    items.forEach(function (item, idx) {
      var itemWrap = document.createElement('div');
      itemWrap.className = 'dwas-fc-item';

      var card = document.createElement('div');
      card.className = 'dwas-fc-card';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-pressed', 'false');
      card.setAttribute('aria-label', 'Voltear tarjeta: ' + (item.title || (idx + 1)));

      var inner = document.createElement('div');
      inner.className = 'dwas-fc-inner';

      var front = document.createElement('div');
      front.className = 'dwas-fc-face dwas-fc-front';
      var fBadge = document.createElement('span');
      fBadge.className = 'dwas-badge';
      fBadge.textContent = item.badge || 'Anverso';
      var fTitle = document.createElement('h4');
      fTitle.className = 'dwas-interactive-title';
      fTitle.textContent = item.title || ('Concepto ' + (idx + 1));
      front.appendChild(fBadge);
      front.appendChild(fTitle);
      var img = buildInteractiveImg(item.imageSrc, item.imageAlt || item.title);
      if (img) front.appendChild(img);
      var fHint = document.createElement('span');
      fHint.className = 'dwas-fc-hint';
      fHint.textContent = 'Pulsa para ver el reverso';
      front.appendChild(fHint);

      var back = document.createElement('div');
      back.className = 'dwas-fc-face dwas-fc-back';
      var bBadge = document.createElement('span');
      bBadge.className = 'dwas-badge';
      bBadge.textContent = 'Reverso';
      var bBody = document.createElement('div');
      bBody.className = 'dwas-interactive-body';
      bBody.textContent = item.body || item.title || '';
      var bHint = document.createElement('span');
      bHint.className = 'dwas-fc-hint';
      bHint.textContent = 'Pulsa para volver al anverso';
      back.appendChild(bBadge);
      back.appendChild(bBody);
      back.appendChild(bHint);

      inner.appendChild(front);
      inner.appendChild(back);
      card.appendChild(inner);

      var footer = document.createElement('div');
      footer.className = 'dwas-fc-footer';
      var toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'dwas-fc-toggle';
      toggleBtn.setAttribute('aria-pressed', 'false');
      toggleBtn.textContent = 'Ver reverso';
      footer.appendChild(toggleBtn);

      function toggleFlip() {
        var next = !flippedMap[idx];
        flippedMap[idx] = next;
        card.className = 'dwas-fc-card' + (next ? ' flipped' : '');
        card.setAttribute('aria-pressed', next ? 'true' : 'false');
        toggleBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
        toggleBtn.textContent = next ? 'Ver anverso' : 'Ver reverso';
        refreshCounter();
      }

      card.onclick = toggleFlip;
      toggleBtn.onclick = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        toggleFlip();
      };
      card.onkeydown = function (ev) {
        if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
          if (ev.preventDefault) ev.preventDefault();
          toggleFlip();
        }
      };

      itemWrap.appendChild(card);
      itemWrap.appendChild(footer);
      grid.appendChild(itemWrap);
    });

    return root;
  }

  function renderTimelineBlock(blk) {
    var items = blk.items || [];
    if (items.length === 0) return null;

    var list = document.createElement('ol');
    list.className = 'dwas-timeline';

    items.forEach(function (item, idx) {
      var li = document.createElement('li');
      li.className = 'dwas-tl-item';

      var marker = document.createElement('div');
      marker.className = 'dwas-tl-marker';
      marker.textContent = String(idx + 1);

      var card = document.createElement('div');
      card.className = 'dwas-tl-card';

      if (item.badge) {
        var badge = document.createElement('span');
        badge.className = 'dwas-badge';
        badge.textContent = item.badge;
        card.appendChild(badge);
      }

      var title = document.createElement('h4');
      title.className = 'dwas-interactive-title';
      title.textContent = item.title || ('Paso ' + (idx + 1));
      card.appendChild(title);

      var img = buildInteractiveImg(item.imageSrc, item.imageAlt || item.title);
      if (img) card.appendChild(img);

      if (item.body) {
        var body = document.createElement('div');
        body.className = 'dwas-interactive-body';
        body.textContent = item.body;
        card.appendChild(body);
      }

      li.appendChild(marker);
      li.appendChild(card);
      list.appendChild(li);
    });

    return list;
  }

  function renderMediaBlock(blk) {
    var fig = document.createElement('figure');
    fig.className = 'dwas-media-card';

    if (blk.mediaTitle) {
      var title = document.createElement('div');
      title.className = 'dwas-media-title';
      title.textContent = blk.mediaTitle;
      fig.appendChild(title);
    }

    var src = safeMediaUrl(blk.mediaSrc || blk.imageSrc || '');
    var kind = blk.mediaKind || 'image';

    if (!src) {
      var empty = document.createElement('div');
      empty.className = 'dwas-media-empty';
      empty.textContent = 'Recurso multimedia sin archivo adjunto.';
      fig.appendChild(empty);
    } else if (kind === 'audio') {
      var audio = document.createElement('audio');
      audio.className = 'dwas-audio';
      audio.controls = true;
      audio.preload = 'metadata';
      audio.src = src;
      fig.appendChild(audio);
    } else if (kind === 'video') {
      var video = document.createElement('video');
      video.className = 'dwas-video';
      video.controls = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'metadata';
      video.src = src;
      fig.appendChild(video);
    } else {
      var img = document.createElement('img');
      img.className = 'dwas-media-img';
      img.src = src;
      img.alt = blk.mediaTitle || blk.mediaCaption || blk.text || 'Imagen del curso';
      fig.appendChild(img);
    }

    if (blk.mediaCaption) {
      var cap = document.createElement('figcaption');
      cap.className = 'dwas-media-caption';
      cap.textContent = blk.mediaCaption;
      fig.appendChild(cap);
    }

    return fig;
  }

  function renderQuizNode(sec) {
    if (!sec.quiz || sec.quiz.length === 0) return null;
    var isSectionSubmitted = !!state.submittedSections[sec.id];

    var wrap = document.createElement('div');
    wrap.className = 'quiz-box';
    wrap.id = 'activeQuizBox';

    var heading = document.createElement('h3');
    heading.className = 'quiz-title';
    heading.textContent = 'Comprobación de aprendizaje';
    wrap.appendChild(heading);

    var sectionScore = 0;
    sec.quiz.forEach(function (q, qIdx) {
      var card = document.createElement('div');
      card.className = 'q-card';

      var prompt = document.createElement('p');
      prompt.className = 'q-prompt';
      prompt.textContent = (qIdx + 1) + '. ' + q.prompt;
      card.appendChild(prompt);

      var picked = state.answers[q.id] || [];
      var isQCorrect = isQuestionCorrect(q);
      if (isQCorrect) sectionScore++;

      if (q.type === 'matching') {
        var pairs = q.pairs || [];
        var shuffled = shufflePairsDeterministic(pairs, q.id);
        var matchList = document.createElement('div');
        matchList.className = 'q-match-list';

        pairs.forEach(function (pair, pIdx) {
          var currentVal = picked[pIdx] || '';
          var rowOk = isMatchingRowCorrect(q, pair, currentVal);

          var row = document.createElement('div');
          row.className = 'q-match-row' + (isSectionSubmitted ? (rowOk ? ' correct' : ' wrong') : '');

          var leftSpan = document.createElement('span');
          leftSpan.className = 'q-match-left';
          leftSpan.textContent = pair.left;

          var rightWrap = document.createElement('div');
          rightWrap.className = 'q-match-right';

          var select = document.createElement('select');
          select.className = 'q-match-select';
          select.name = q.id + '__' + pIdx;
          select.setAttribute('aria-label', pair.left);

          var placeholderOpt = document.createElement('option');
          placeholderOpt.value = '';
          placeholderOpt.textContent = 'Selecciona una correspondencia…';
          select.appendChild(placeholderOpt);

          shuffled.forEach(function (cand) {
            var optEl = document.createElement('option');
            optEl.value = cand.id;
            optEl.textContent = cand.right;
            if (currentVal === cand.id) optEl.selected = true;
            select.appendChild(optEl);
          });
          select.value = currentVal;

          select.onchange = function () {
            var nextArr = (state.answers[q.id] || []).slice(0, pairs.length);
            while (nextArr.length < pairs.length) nextArr.push('');
            nextArr[pIdx] = select.value;
            state.answers[q.id] = nextArr;

            if (state.submittedSections[sec.id]) {
              state.submittedSections[sec.id] = false;
              syncScorm();
              var existingBox = el('activeQuizBox');
              var nextBox = renderQuizNode(sec);
              if (existingBox && nextBox && existingBox.parentNode) {
                existingBox.parentNode.replaceChild(nextBox, existingBox);
                var selects = nextBox.querySelectorAll('select');
                for (var sk = 0; sk < selects.length; sk++) {
                  if (selects[sk].name === select.name) {
                    selects[sk].focus();
                    break;
                  }
                }
              }
            } else {
              syncScorm();
            }
          };

          rightWrap.appendChild(select);

          if (isSectionSubmitted) {
            var pairStatus = document.createElement('span');
            pairStatus.className = 'q-match-status';
            pairStatus.textContent = rowOk
              ? '✓ Correcto'
              : '✕ Correspondencia esperada: ' + pair.right;
            rightWrap.appendChild(pairStatus);
          }

          row.appendChild(leftSpan);
          row.appendChild(rightWrap);
          matchList.appendChild(row);
        });

        card.appendChild(matchList);
      } else {
        (q.options || []).forEach(function (opt) {
          var optRow = document.createElement('label');
          var isPicked = picked.indexOf(opt.id) !== -1;
          var cls = 'q-opt';
          if (isSectionSubmitted) {
            if (opt.correct) cls += ' correct';
            else if (isPicked) cls += ' wrong';
          }
          optRow.className = cls;

          var input = document.createElement('input');
          input.type = q.type === 'multiple' ? 'checkbox' : 'radio';
          input.name = q.id;
          input.value = opt.id;
          input.checked = isPicked;
          input.onchange = function () {
            if (q.type === 'multiple') {
              var arr = (state.answers[q.id] || []).slice();
              if (input.checked) arr.push(opt.id);
              else arr = arr.filter(function (x) { return x !== opt.id; });
              state.answers[q.id] = arr;
            } else {
              state.answers[q.id] = [opt.id];
            }
            if (state.submittedSections[sec.id]) {
              state.submittedSections[sec.id] = false;
              syncScorm();
              var existingBox = el('activeQuizBox');
              var nextBox = renderQuizNode(sec);
              if (existingBox && nextBox && existingBox.parentNode) {
                existingBox.parentNode.replaceChild(nextBox, existingBox);
                var inputs = nextBox.querySelectorAll('input');
                for (var k = 0; k < inputs.length; k++) {
                  if (inputs[k].name === q.id && inputs[k].value === opt.id) {
                    inputs[k].focus();
                    break;
                  }
                }
              }
            } else {
              syncScorm();
            }
          };

          var span = document.createElement('span');
          span.textContent = opt.text;
          optRow.appendChild(input);
          optRow.appendChild(span);
          card.appendChild(optRow);
        });
      }

      if (isSectionSubmitted) {
        var fb = document.createElement('div');
        fb.className = 'q-feedback ' + (isQCorrect ? 'ok' : 'bad');
        fb.textContent = (
          isQCorrect
            ? '¡Correcto! '
            : (q.type === 'matching' ? 'Revisa los emparejamientos marcados. ' : 'Respuesta incorrecta. ')
        ) + (q.explanation || '');
        card.appendChild(fb);
      }

      wrap.appendChild(card);
    });

    var submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'btn btn-primary';
    submitBtn.textContent = isSectionSubmitted ? 'Recalificar respuestas' : 'Comprobar respuestas';
    submitBtn.onclick = function () {
      state.submittedSections[sec.id] = true;
      syncScorm();
      var existingBox = el('activeQuizBox');
      var nextBox = renderQuizNode(sec);
      if (existingBox && nextBox && existingBox.parentNode) {
        existingBox.parentNode.replaceChild(nextBox, existingBox);
      }
    };
    wrap.appendChild(submitBtn);

    if (isSectionSubmitted) {
      var localPct = Math.round((sectionScore / Math.max(1, sec.quiz.length)) * 100);
      var summary = document.createElement('span');
      summary.className = 'pill ' + (localPct >= COURSE.passingScore ? 'done' : 'warn');
      summary.style.marginLeft = '12px';
      summary.textContent =
        allQuizzesSubmitted() && state.score !== null
          ? 'Nota global: ' + state.score + '% (mín. ' + COURSE.passingScore + '%)'
          : 'Bloque: ' + localPct + '% (' + sectionScore + '/' + sec.quiz.length + ')';
      wrap.appendChild(summary);
    }

    return wrap;
  }

  function renderSection() {
    var container = el('sectionCard');
    if (!COURSE.sections || COURSE.sections.length === 0) {
      if (container) {
        container.innerHTML = '<p class="content-block">Este curso no contiene secciones.</p>';
      }
      updateHeaderStatus(0, 'incomplete');
      return;
    }

    var sec = COURSE.sections[state.current];
    if (!sec) return;

    state.visited[state.current] = true;
    renderToc();
    syncScorm();

    container.innerHTML = '';

    var kicker = document.createElement('div');
    kicker.className = 'sec-kicker';
    kicker.textContent = 'Sección ' + (state.current + 1) + ' de ' + COURSE.sections.length;
    container.appendChild(kicker);

    var h1 = document.createElement('h2');
    h1.className = 'sec-title';
    h1.textContent = sec.title;
    container.appendChild(h1);

    sec.blocks.forEach(function (blk, idx) {
      if (
        idx === 0 &&
        blk.kind === 'heading' &&
        (blk.text || '').trim().toLowerCase() === sec.title.trim().toLowerCase()
      ) {
        return;
      }

      var interactiveNode = null;
      if (blk.kind === 'carousel') interactiveNode = renderCarouselBlock(blk);
      else if (blk.kind === 'accordion') interactiveNode = renderAccordionBlock(blk);
      else if (blk.kind === 'tabs') interactiveNode = renderTabsBlock(blk);
      else if (blk.kind === 'flashcards') interactiveNode = renderFlashcardsBlock(blk);
      else if (blk.kind === 'timeline') interactiveNode = renderTimelineBlock(blk);
      else if (blk.kind === 'media') interactiveNode = renderMediaBlock(blk);

      if (interactiveNode) {
        container.appendChild(interactiveNode);
        return;
      }

      var div = document.createElement('div');
      var extraVariant = blk.kind === 'callout' && blk.calloutVariant ? ' callout-' + blk.calloutVariant : '';
      var alignCls = blk.textAlign ? ' align-' + blk.textAlign : '';
      var sizeCls = blk.fontSize ? ' size-' + blk.fontSize : '';
      var imgSizeCls = blk.kind === 'image' && blk.imageSize ? ' img-size-' + blk.imageSize : '';
      div.className = 'content-block ' + blk.kind + '-block' + extraVariant + alignCls + sizeCls + imgSizeCls;
      if (blk.kind === 'table') {
        var wrap = document.createElement('div');
        var tStyle = ' tbl-style-' + (blk.tableStyle || 'bordered');
        var tAlign = ' tbl-align-' + (blk.tableAlign || 'full');
        var tCell = ' tbl-cells-' + (blk.tableCellAlign || 'left');
        wrap.className = 'table-wrap' + tStyle + tAlign + tCell;
        wrap.innerHTML = blk.html;
        div.appendChild(wrap);
      } else if (blk.kind === 'image' && blk.imageSrc) {
        var fig = document.createElement('figure');
        fig.style.margin = '0';
        var img = document.createElement('img');
        img.src = blk.imageSrc;
        img.alt = blk.imageAlt || 'Imagen del documento';
        img.loading = 'lazy';
        fig.appendChild(img);
        if (blk.imageAlt && blk.imageAlt !== 'Imagen del documento') {
          var cap = document.createElement('figcaption');
          cap.textContent = blk.imageAlt;
          cap.style.fontSize = '0.82rem';
          cap.style.color = 'var(--muted)';
          cap.style.marginTop = '6px';
          fig.appendChild(cap);
        }
        div.appendChild(fig);
      } else {
        div.innerHTML = blk.html;
        wrapNestedTables(div);
      }
      container.appendChild(div);
    });

    var quizNode = renderQuizNode(sec);
    if (quizNode) container.appendChild(quizNode);

    var footer = document.createElement('div');
    footer.className = 'nav-footer';

    var prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'btn';
    prevBtn.textContent = '← Anterior';
    prevBtn.disabled = state.current === 0;
    prevBtn.onclick = function () { goTo(state.current - 1); };

    var nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-primary';
    var isLast = state.current === COURSE.sections.length - 1;
    var isFinished = state.status12 === 'completed' || state.status12 === 'passed';
    if (!isLast) {
      nextBtn.textContent = 'Siguiente →';
    } else if (isFinished) {
      nextBtn.textContent = 'Curso completado ✓';
    } else if (totalQuizCount() > 0 && !allQuizzesSubmitted()) {
      nextBtn.textContent = 'Completa el cuestionario';
    } else {
      nextBtn.textContent = 'Revisar secciones';
    }
    nextBtn.onclick = function () {
      if (!isLast) goTo(state.current + 1);
      else syncScorm();
    };

    footer.appendChild(prevBtn);
    footer.appendChild(nextBtn);
    container.appendChild(footer);
  }

  function goTo(index) {
    if (index < 0 || index >= COURSE.sections.length) return;
    state.current = index;
    renderSection();
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }

  document.addEventListener('DOMContentLoaded', function () {
    window.ScormBridge.init();

    if (COURSE.bookmarking) {
      var saved = window.ScormBridge.getSuspendData();
      restoreSuspendData(saved);
      var loc = window.ScormBridge.getBookmark();
      if (loc >= 0 && loc < COURSE.sections.length) {
        state.current = loc;
      }
    }

    var toggle = el('tocToggleBtn');
    if (toggle) {
      toggle.onclick = function () {
        state.tocOpen = !state.tocOpen;
        var nav = el('tocPanel');
        if (nav) nav.classList.toggle('open', state.tocOpen);
        toggle.setAttribute('aria-expanded', state.tocOpen ? 'true' : 'false');
      };
    }

    renderSection();
  });
})();
`
}

function buildIndexHtml(
  safeTitle: string,
  settings: ScormSettings,
  sectionsCount: number,
  inlineAssets?: { css: string; themeCss: string; runtime: string; player: string },
): string {
  const escapedTitle = escapeXml(safeTitle)
  const workspaceClass = settings.showToc ? 'workspace' : 'workspace no-toc'

  const styleBlock = inlineAssets
    ? `<style>${inlineAssets.css.replace(/<\/style/gi, '<\\/style')}</style>\n    <style>${inlineAssets.themeCss.replace(/<\/style/gi, '<\\/style')}</style>`
    : `<link rel="stylesheet" href="assets/styles.css" />\n    <link rel="stylesheet" href="assets/theme.css" />`

  const scriptsBlock = inlineAssets
    ? `<script>${inlineAssets.runtime.replace(/<\/script/gi, '<\\/script')}</script>\n<script>${inlineAssets.player.replace(/<\/script/gi, '<\\/script')}</script>`
    : `<script src="assets/scorm-runtime.js"></script>\n<script src="assets/player.js"></script>`

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapedTitle}</title>
    ${styleBlock}
  </head>
  <body>
    <div class="shell">
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-row">
            ${
              settings.showToc
                ? '<button id="tocToggleBtn" type="button" class="toc-toggle" aria-expanded="false" aria-controls="tocPanel">Índice</button>'
                : ''
            }
            <h1 class="course-title">${escapedTitle}</h1>
          </div>
          <div class="meta-pills">
            <span id="pagePill" class="pill">${sectionsCount > 0 ? `1 / ${sectionsCount}` : '0 / 0'}</span>
            <span id="statusPill" class="pill">En progreso</span>
          </div>
        </div>
        ${
          settings.showProgress
            ? '<div class="progress-track"><div id="progressFill" class="progress-fill"></div></div>'
            : ''
        }
      </header>
      <main class="${workspaceClass}">
        ${
          settings.showToc
            ? '<aside id="tocPanel" class="toc"><div class="toc-heading">Contenido</div><div id="tocList"></div></aside>'
            : ''
        }
        <article id="sectionCard" class="card"></article>
      </main>
    </div>
    ${scriptsBlock}
  </body>
</html>`
}

function toPayload(
  safeTitle: string,
  settings: ScormSettings,
  sections: CourseSection[],
): ExportableCoursePayload {
  return {
    title: safeTitle,
    version: settings.version,
    completionRule: settings.completionRule,
    passingScore: settings.passingScore,
    showToc: settings.showToc,
    showProgress: settings.showProgress,
    bookmarking: settings.bookmarking,
    sections: sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      blocks: sec.blocks.map((b) => ({
        kind: b.kind,
        html: b.html,
        text: b.text,
        ...(b.imageSrc ? { imageSrc: b.imageSrc } : {}),
        ...(b.imageAlt ? { imageAlt: b.imageAlt } : {}),
        ...(b.imageSize ? { imageSize: b.imageSize } : {}),
        ...(b.textAlign ? { textAlign: b.textAlign } : {}),
        ...(b.fontSize ? { fontSize: b.fontSize } : {}),
        ...(b.tableStyle ? { tableStyle: b.tableStyle } : {}),
        ...(b.tableAlign ? { tableAlign: b.tableAlign } : {}),
        ...(b.tableCellAlign ? { tableCellAlign: b.tableCellAlign } : {}),
        ...(b.items && b.items.length > 0 ? { items: b.items } : {}),
        ...(b.mediaKind ? { mediaKind: b.mediaKind } : {}),
        ...(b.mediaSrc ? { mediaSrc: b.mediaSrc } : {}),
        ...(b.mediaTitle ? { mediaTitle: b.mediaTitle } : {}),
        ...(b.mediaCaption ? { mediaCaption: b.mediaCaption } : {}),
        ...(b.calloutVariant ? { calloutVariant: b.calloutVariant } : {}),
      })),
      quiz: sec.quiz,
    })),
  }
}

export interface InspectedScormArtifacts {
  safeTitle: string
  filename: string
  manifestXml: string
  indexHtml: string
  css: string
  themeCss: string
  runtimeJs: string
  playerJs: string
  projectJson: string
  declaredFiles: string[]
  assets: ExtractedAsset[]
  assetsCount: number
  filesCount: number
  estimatedMaxSuspendBytes: number
}

export function inspectScormArtifacts(project: CourseProject): InspectedScormArtifacts {
  const settings = normalizeScormSettings(project.settings)
  const safeTitle = (project.title || '').trim() || 'Curso SCORM'
  const { assets, rewrittenSections } = extractEmbeddedAssets(project.sections)
  const payload = toPayload(safeTitle, settings, rewrittenSections)

  const css = buildPlayerCss(settings.accentStyle)
  const themeCss = resolveThemeCss(settings)
  const runtimeJs = buildScormRuntimeJs(settings.version)
  const playerJs = buildPlayerJs(payload)
  const indexHtml = buildIndexHtml(safeTitle, settings, rewrittenSections.length)
  const assetFileNames = assets.map((a) => a.fileName)
  const manifestXml = buildManifestXml(
    safeTitle,
    settings,
    rewrittenSections,
    assetFileNames,
  )
  const declaredFiles = [
    'index.html',
    'assets/styles.css',
    'assets/theme.css',
    'assets/scorm-runtime.js',
    'assets/player.js',
    'assets/project.json',
    ...assetFileNames.map((name) => `assets/${name}`),
  ]

  // Worst-case suspend_data JSON matching buildCompactSuspendData ({ v, s, a })
  const worstCaseMask = 'f'.repeat(Math.ceil(Math.max(1, rewrittenSections.length) / 4))
  const worstCaseAns: Record<string, number | number[]> = {}
  let qCounter = 0
  rewrittenSections.forEach((sec) => {
    sec.quiz.forEach((q) => {
      if (q.type === 'matching') {
        worstCaseAns[String(qCounter)] = (q.pairs ?? []).map((_, idx) => idx)
      } else if (q.type === 'multiple') {
        worstCaseAns[String(qCounter)] = q.options.map((_, idx) => idx)
      } else {
        worstCaseAns[String(qCounter)] = 0
      }
      qCounter++
    })
  })
  const sampleSuspendObj: Record<string, unknown> = {
    v: worstCaseMask,
    s: worstCaseMask,
  }
  if (qCounter > 0) sampleSuspendObj.a = worstCaseAns
  const sampleSuspend = JSON.stringify(sampleSuspendObj)
  const estimatedMaxSuspendBytes = new TextEncoder().encode(sampleSuspend).length

  const projectSnapshot: CourseProject = {
    ...project,
    title: safeTitle,
    settings,
    allBlocks: rewrittenSections.flatMap((s) => s.blocks),
    sections: rewrittenSections,
  }
  const projectJson = JSON.stringify(projectSnapshot, null, 2)

  const versionTag = settings.version === '1.2' ? 'scorm12' : 'scorm2004'
  const filename = `${slugifyFileName(safeTitle)}-${versionTag}.zip`

  return {
    safeTitle,
    filename,
    manifestXml,
    indexHtml,
    css,
    themeCss,
    runtimeJs,
    playerJs,
    projectJson,
    declaredFiles,
    assets,
    assetsCount: assets.length,
    filesCount: 7 + assets.length,
    estimatedMaxSuspendBytes,
  }
}

export async function generateScormZip(project: CourseProject): Promise<{
  blob: Blob
  filename: string
  assetsCount: number
  filesCount: number
}> {
  const artifacts = inspectScormArtifacts(project)

  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  zip.file('imsmanifest.xml', artifacts.manifestXml)
  zip.file('index.html', artifacts.indexHtml)

  const assetsFolder = zip.folder('assets')
  if (assetsFolder) {
    assetsFolder.file('styles.css', artifacts.css)
    assetsFolder.file('theme.css', artifacts.themeCss)
    assetsFolder.file('scorm-runtime.js', artifacts.runtimeJs)
    assetsFolder.file('player.js', artifacts.playerJs)
    assetsFolder.file('project.json', artifacts.projectJson)
    for (const asset of artifacts.assets) {
      assetsFolder.file(asset.fileName, asset.data, { base64: asset.isBase64 })
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })

  return {
    blob,
    filename: artifacts.filename,
    assetsCount: artifacts.assetsCount,
    filesCount: artifacts.filesCount,
  }
}

export function buildSimulatorPlayerHtml(project: CourseProject): string {
  const settings = normalizeScormSettings(project.settings)
  const safeTitle = (project.title || '').trim() || 'Curso SCORM'
  const payload = toPayload(safeTitle, settings, project.sections)
  return buildIndexHtml(safeTitle, settings, project.sections.length, {
    css: buildPlayerCss(settings.accentStyle),
    themeCss: resolveThemeCss(settings),
    runtime: buildScormRuntimeJs(settings.version),
    player: buildPlayerJs(payload),
  })
}
