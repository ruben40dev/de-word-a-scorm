import DOMPurify from 'dompurify'
import {
  buildInteractiveHtml,
  computeInteractiveWordCount,
  summarizeInteractiveText,
} from './interactiveConverter'
import { normalizeScormSettings } from './scormThemes'
import type {
  BlockKind,
  ContentBlock,
  CourseProject,
  CourseSection,
  InteractiveItem,
  ScormSettings,
  SplitMode,
} from '../types/course'

const WORDS_PER_MINUTE = 190

export function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36).slice(-4)}`
}

export function countWords(text: string): number {
  const cleaned = text.trim()
  if (!cleaned) return 0
  return cleaned.split(/\s+/).length
}

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const SAFE_STYLE_PROP_TESTS: Record<string, (val: string) => boolean> = {
  'text-align': (v) => /^(left|center|right|justify)$/i.test(v),
  'font-size': (v) =>
    /^(0\.[7-9]\d*|1(\.\d+)?|2(\.\d+)?|3(\.\d+)?)(rem|em)$|^(1\d|[2-4]\d)px$/i.test(v),
  color: (v) =>
    /^(#[0-9a-f]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|inherit|currentcolor)$/i.test(
      v,
    ),
  'background-color': (v) =>
    /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|transparent)$/i.test(
      v,
    ),
  'text-decoration': (v) => /^(none|underline|line-through|underline line-through)$/i.test(v),
  'text-decoration-line': (v) =>
    /^(none|underline|line-through|underline line-through)$/i.test(v),
  'font-weight': (v) => /^(normal|bold|[1-9]00)$/i.test(v),
  'font-style': (v) => /^(normal|italic)$/i.test(v),
  width: (v) => /^(\d{1,3}%|\d{1,4}px|auto)$/i.test(v),
}

function sanitizeInlineStyle(rawStyle: string): string {
  const safeParts: string[] = []
  for (const decl of rawStyle.split(';')) {
    const colon = decl.indexOf(':')
    if (colon === -1) continue
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const val = decl.slice(colon + 1).trim()
    if (!prop || !val || /url\s*\(|expression|javascript:|@import/i.test(val)) continue
    const check = SAFE_STYLE_PROP_TESTS[prop]
    if (check && check(val)) {
      safeParts.push(`${prop}: ${val}`)
    }
  }
  return safeParts.join('; ')
}

let purifyHookInstalled = false

function ensureStyleSanitizeHook(): void {
  if (purifyHookInstalled || typeof DOMPurify.addHook !== 'function') return
  purifyHookInstalled = true
  DOMPurify.addHook('uponSanitizeAttribute', (_node, data) => {
    if (data.attrName === 'style' && typeof data.attrValue === 'string') {
      const cleaned = sanitizeInlineStyle(data.attrValue)
      if (!cleaned) {
        data.keepAttr = false
        data.attrValue = ''
      } else {
        data.attrValue = cleaned
      }
    }
  })
}

export function sanitizeHtml(html: string): string {
  ensureStyleSanitizeHook()
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'div',
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'strike',
      'del',
      'sub',
      'sup',
      'ul',
      'ol',
      'li',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'blockquote',
      'a',
      'img',
      'code',
      'pre',
      'hr',
      'span',
    ],
    ALLOWED_ATTR: [
      'href',
      'src',
      'alt',
      'title',
      'colspan',
      'rowspan',
      'class',
      'style',
      'target',
      'rel',
    ],
    ALLOW_DATA_ATTR: false,
  })

  // Ensure external http(s) links open safely in a new tab so Moodle's SCORM iframe isn't hijacked
  return clean.replace(/<a\b([^>]*)>/gi, (full, attrs: string) => {
    const isExternal = /href=(["'])https?:\/\//i.test(attrs)
    const hasTarget = /\btarget\s*=/i.test(attrs)
    const hasRel = /\brel\s*=/i.test(attrs)
    if (!isExternal && !hasTarget) return full
    let nextAttrs = attrs
    if (isExternal && !hasTarget) {
      nextAttrs += ' target="_blank"'
    }
    if (!hasRel) {
      nextAttrs += ' rel="noopener noreferrer"'
    }
    return `<a${nextAttrs}>`
  })
}

export function deriveTitleFromFilename(fileName: string): string {
  return fileName
    .replace(/\.(docx|doc)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function detectHeuristicHeading(
  el: Element,
): { level: 1 | 2 | 3; reason: string } | null {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  if (!text || text.length > 105) return null

  const strongNodes = Array.from(el.querySelectorAll('strong, b'))
  const strongText = strongNodes
    .map((n) => (n.textContent ?? '').trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  const mostlyBold = strongText.length > 0 && strongText.length >= text.length * 0.82

  if (/^(tema|m[oó]dulo|unidad|cap[ií]tulo|bloque)\s+(\d+|[IVXLC]+)\b/i.test(text)) {
    return { level: 1, reason: 'Patrón estructural detectado (Tema/Módulo/Unidad)' }
  }
  if (/^(lecci[oó]n|apartado|secci[oó]n)\s+(\d+|[IVXLC]+)\b/i.test(text)) {
    return { level: 2, reason: 'Patrón estructural detectado (Lección/Apartado)' }
  }
  if (/^\d+\.\d+(\.\d+)?[.)]?\s+\S+/.test(text) && !/[.!?]$/.test(text)) {
    return { level: 2, reason: 'Subtítulo numerado detectado' }
  }
  if (/^\d+[.)]\s+[A-ZÁÉÍÓÚÑÜ]/.test(text) && text.length < 85 && !/[.!?]$/.test(text)) {
    return { level: 1, reason: 'Título numerado detectado' }
  }

  if (
    mostlyBold &&
    text.length >= 4 &&
    text.length <= 78 &&
    !/[.;,!?]$/.test(text)
  ) {
    return { level: 2, reason: 'Encabezado en negrita detectado' }
  }

  const lettersOnly = text.replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü]/g, '')
  if (
    lettersOnly.length >= 5 &&
    lettersOnly.length <= 55 &&
    lettersOnly === lettersOnly.toUpperCase() &&
    !/[.;!?]$/.test(text)
  ) {
    return { level: 2, reason: 'Encabezado en mayúsculas detectado' }
  }

  return null
}

function isCalloutText(text: string): boolean {
  return /^(nota|importante|consejo|recuerda|atenci[oó]n|clave|ejemplo|tip)\s*:/i.test(
    text.trim(),
  )
}

export function extractBlocksFromHtml(rawHtml: string): ContentBlock[] {
  const cleanHtml = sanitizeHtml(rawHtml)
  const doc = new DOMParser().parseFromString(cleanHtml, 'text/html')
  const blocks: ContentBlock[] = []
  let pendingPageBreak = false

  const children = Array.from(doc.body.children)

  for (const el of children) {
    const tag = el.tagName.toLowerCase()

    if (tag === 'hr') {
      pendingPageBreak = true
      continue
    }

    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    const imgs = Array.from(el.querySelectorAll('img'))

    if (tag === 'img') {
      const src = el.getAttribute('src') ?? ''
      if (src) {
        blocks.push({
          id: makeId('blk'),
          kind: 'image',
          html: el.outerHTML,
          text: el.getAttribute('alt') ?? 'Imagen del documento',
          wordCount: 0,
          imageSrc: src,
          imageAlt: el.getAttribute('alt') ?? 'Imagen del documento',
          pageBreakBefore: pendingPageBreak,
        })
        pendingPageBreak = false
      }
      continue
    }

    if (tag === 'p' && imgs.length === 1 && text.length === 0) {
      const img = imgs[0]
      const src = img.getAttribute('src') ?? ''
      if (src) {
        blocks.push({
          id: makeId('blk'),
          kind: 'image',
          html: img.outerHTML,
          text: img.getAttribute('alt') ?? 'Imagen del documento',
          wordCount: 0,
          imageSrc: src,
          imageAlt: img.getAttribute('alt') ?? 'Imagen del documento',
          pageBreakBefore: pendingPageBreak,
        })
        pendingPageBreak = false
      }
      continue
    }

    if (!text && imgs.length === 0) {
      continue
    }

    let kind: BlockKind = 'paragraph'
    let level: 1 | 2 | 3 | undefined
    let splitCandidate = false
    let splitReason: string | undefined

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      kind = 'heading'
      level = tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3
      splitCandidate = level <= 2
      splitReason = `Estilo Título ${tag.slice(1)} de Word`
    } else if (tag === 'ul' || tag === 'ol') {
      kind = 'list'
    } else if (tag === 'table') {
      kind = 'table'
    } else if (tag === 'blockquote') {
      kind = 'quote'
    } else if (tag === 'p') {
      const heuristic = detectHeuristicHeading(el)
      if (heuristic) {
        kind = 'heading'
        level = heuristic.level
        splitCandidate = true
        splitReason = heuristic.reason
      } else if (isCalloutText(text)) {
        kind = 'callout'
      }
    }

    blocks.push({
      id: makeId('blk'),
      kind,
      level,
      html:
        kind === 'heading'
          ? `<strong>${escapeHtmlText(text)}</strong>`
          : el.outerHTML,
      text,
      wordCount: countWords(text),
      pageBreakBefore: pendingPageBreak,
      splitCandidate,
      splitReason,
    })

    pendingPageBreak = false
  }

  return blocks
}

function getBlockWordCount(block: ContentBlock): number {
  if (block.items && block.items.length > 0) {
    return computeInteractiveWordCount(block.items)
  }
  if (block.kind === 'media') {
    return computeInteractiveWordCount(
      undefined,
      [block.mediaTitle, block.mediaCaption].filter(Boolean).join(' '),
    )
  }
  return block.wordCount
}

export function recomputeSection(section: CourseSection): CourseSection {
  const normalizedBlocks = section.blocks.map((b) => {
    const wc = getBlockWordCount(b)
    return wc === b.wordCount ? b : { ...b, wordCount: wc }
  })
  const words = normalizedBlocks.reduce((acc, b) => acc + b.wordCount, 0)
  const quizBoost = section.quiz.length * 0.5
  const estimatedMinutes = Math.max(1, Math.round(words / WORDS_PER_MINUTE + quizBoost))
  return {
    ...section,
    blocks: normalizedBlocks,
    wordCount: words,
    estimatedMinutes,
  }
}

function makeSectionTitle(blocks: ContentBlock[], fallbackIndex: number): string {
  const firstHeading = blocks.find((b) => b.kind === 'heading' && b.text.trim().length > 0)
  if (firstHeading) return firstHeading.text.trim()
  const firstText = blocks.find((b) => b.text.trim().length > 0)?.text.trim() ?? ''
  if (firstText) {
    const snippet = firstText.slice(0, 48).trim()
    return firstText.length > 48 ? `${snippet}…` : snippet
  }
  return `Sección ${fallbackIndex}`
}

function splitLongSection(section: CourseSection, maxWords = 520): CourseSection[] {
  if (section.wordCount <= maxWords || section.blocks.length < 4) {
    return [section]
  }

  const parts: ContentBlock[][] = []
  let current: ContentBlock[] = []
  let currentWords = 0

  for (let i = 0; i < section.blocks.length; i++) {
    const block = section.blocks[i]
    const hasRemaining = i < section.blocks.length - 1
    const shouldBreak =
      current.length >= 2 &&
      hasRemaining &&
      ((block.kind === 'heading' && block.level === 3 && currentWords >= 180) ||
        (currentWords >= 340 && block.kind !== 'image'))

    if (shouldBreak) {
      parts.push(current)
      current = [block]
      currentWords = block.wordCount
    } else {
      current.push(block)
      currentWords += block.wordCount
    }
  }

  if (current.length > 0) {
    parts.push(current)
  }

  if (parts.length <= 1) return [section]

  return parts.map((chunk, idx) =>
    recomputeSection({
      id: idx === 0 ? section.id : makeId('sec'),
      title:
        idx === 0
          ? section.title
          : `${section.title} (Parte ${idx + 1})`,
      blocks: chunk,
      quiz: idx === parts.length - 1 ? section.quiz : [],
      wordCount: 0,
      estimatedMinutes: 1,
      autoReason:
        idx === 0
          ? section.autoReason
          : 'Subdivisión automática por extensión óptima de lectura',
    }),
  )
}

export function segmentBlocks(
  blocks: ContentBlock[],
  mode: SplitMode,
  fallbackTitle = 'Contenido del curso',
): CourseSection[] {
  if (blocks.length === 0) {
    return [
      recomputeSection({
        id: makeId('sec'),
        title: fallbackTitle,
        blocks: [],
        quiz: [],
        wordCount: 0,
        estimatedMinutes: 1,
      }),
    ]
  }

  const rawGroups: Array<{ blocks: ContentBlock[]; reason?: string }> = []
  let currentGroup: ContentBlock[] = []
  let currentReason: string | undefined

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    const isH1 = block.kind === 'heading' && block.level === 1
    const isH2 = block.kind === 'heading' && block.level === 2

    let startsNew = false
    let nextReason: string | undefined

    if (i > 0) {
      if (block.pageBreakBefore) {
        startsNew = true
        nextReason = 'Salto de página en Word'
      } else if (mode === 'h1' && isH1) {
        startsNew = true
        nextReason = block.splitReason ?? 'Título 1'
      } else if ((mode === 'h1-h2' || mode === 'smart') && (isH1 || isH2)) {
        const currentNonHeadingWords = currentGroup
          .filter((b) => b.kind !== 'heading')
          .reduce((acc, b) => acc + getBlockWordCount(b), 0)
        if (
          mode === 'smart' &&
          currentGroup.length === 1 &&
          currentGroup[0].level === 1 &&
          currentNonHeadingWords === 0 &&
          isH2
        ) {
          startsNew = false
        } else {
          startsNew = true
          nextReason = block.splitReason ?? `Título ${block.level}`
        }
      }
    }

    if (startsNew && currentGroup.length > 0) {
      rawGroups.push({ blocks: currentGroup, reason: currentReason })
      currentGroup = [block]
      currentReason = nextReason
    } else {
      if (currentGroup.length === 0 && !currentReason) {
        currentReason = block.splitReason ?? 'Inicio del documento'
      }
      currentGroup.push(block)
    }
  }

  if (currentGroup.length > 0) {
    rawGroups.push({ blocks: currentGroup, reason: currentReason })
  }

  const initialSections: CourseSection[] = rawGroups.map((group, idx) =>
    recomputeSection({
      id: makeId('sec'),
      title: makeSectionTitle(group.blocks, idx + 1),
      blocks: group.blocks,
      quiz: [],
      wordCount: 0,
      estimatedMinutes: 1,
      autoReason: group.reason,
    }),
  )

  if (mode === 'smart') {
    return initialSections.flatMap((sec) => splitLongSection(sec))
  }

  return initialSections
}

/**
 * Re-segment blocks while preserving any existing quizzes attached to sections.
 */
export function resegmentPreservingQuizzes(
  previousSections: CourseSection[],
  mode: SplitMode,
  fallbackTitle: string,
): CourseSection[] {
  const allBlocks = previousSections.flatMap((s) => s.blocks)
  const quizAnchors = previousSections
    .filter((s) => s.quiz.length > 0)
    .map((s) => ({
      anchorBlockId: s.blocks[s.blocks.length - 1]?.id ?? null,
      quiz: s.quiz,
    }))

  const nextSections = segmentBlocks(allBlocks, mode, fallbackTitle)

  for (const item of quizAnchors) {
    let targetIndex = -1
    if (item.anchorBlockId) {
      targetIndex = nextSections.findIndex((sec) =>
        sec.blocks.some((b) => b.id === item.anchorBlockId),
      )
    }
    if (targetIndex === -1) {
      targetIndex = nextSections.length - 1
    }
    nextSections[targetIndex] = recomputeSection({
      ...nextSections[targetIndex],
      quiz: [...nextSections[targetIndex].quiz, ...item.quiz],
    })
  }

  return nextSections
}

export function splitSectionAtBlock(
  sections: CourseSection[],
  sectionId: string,
  blockIndex: number,
): CourseSection[] {
  const index = sections.findIndex((s) => s.id === sectionId)
  if (index === -1) return sections
  const target = sections[index]
  if (blockIndex <= 0 || blockIndex >= target.blocks.length) return sections

  const firstBlocks = target.blocks.slice(0, blockIndex)
  const secondBlocks = target.blocks.slice(blockIndex)

  const firstSection = recomputeSection({
    ...target,
    blocks: firstBlocks,
    quiz: [],
  })

  const secondTitle = makeSectionTitle(secondBlocks, index + 2)
  const secondSection = recomputeSection({
    id: makeId('sec'),
    title: secondTitle === target.title ? `${target.title} (Cont.)` : secondTitle,
    blocks: secondBlocks,
    quiz: target.quiz,
    wordCount: 0,
    estimatedMinutes: 1,
    autoReason: 'División manual en vista previa',
  })

  const next = [...sections]
  next.splice(index, 1, firstSection, secondSection)
  return next
}

export function mergeSectionWithPrevious(
  sections: CourseSection[],
  sectionId: string,
): CourseSection[] {
  const index = sections.findIndex((s) => s.id === sectionId)
  if (index <= 0) return sections

  const prev = sections[index - 1]
  const curr = sections[index]

  const merged = recomputeSection({
    ...prev,
    blocks: [...prev.blocks, ...curr.blocks],
    quiz: [...prev.quiz, ...curr.quiz],
    autoReason: 'Secciones combinadas manualmente',
  })

  const next = [...sections]
  next.splice(index - 1, 2, merged)
  return next
}

export { normalizeScormSettings }

export function normalizeCourseProject(project: CourseProject): CourseProject {
  return {
    ...project,
    settings: normalizeScormSettings(project.settings),
  }
}

export function defaultScormSettings(): ScormSettings {
  return normalizeScormSettings({
    version: '1.2',
    completionRule: 'hybrid',
    passingScore: 70,
    showToc: true,
    showProgress: true,
    bookmarking: true,
    accentStyle: 'dual',
    themePreset: 'google-clean',
    customCss: '',
  })
}

export async function parseDocxFile(file: File): Promise<CourseProject> {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.doc') && !lower.endsWith('.docx')) {
    throw new Error(
      'El archivo tiene formato binario antiguo (.doc). Ábrelo en Word o LibreOffice y guárdalo como .docx (2 segundos) para conservar al 100% sus títulos, tablas e imágenes sin internet.',
    )
  }
  if (!lower.endsWith('.docx')) {
    throw new Error('Selecciona un documento Word válido en formato .docx.')
  }

  const [{ default: mammoth }, arrayBuffer] = await Promise.all([
    import('mammoth/mammoth.browser'),
    file.arrayBuffer(),
  ])
  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      includeDefaultStyleMap: true,
      styleMap: [
        "p[style-name='Título 1'] => h1:fresh",
        "p[style-name='Título 2'] => h2:fresh",
        "p[style-name='Título 3'] => h3:fresh",
        "p[style-name='Título'] => h1:fresh",
        "p[style-name='Subtítulo'] => h2:fresh",
        "p[style-name='Ttulo 1'] => h1:fresh",
        "p[style-name='Ttulo 2'] => h2:fresh",
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Subtitle'] => h2:fresh",
        "br[type='page'] => hr.dwas-page-break",
      ],
    },
  )

  const allBlocks = extractBlocksFromHtml(result.value)
  const docTitle =
    allBlocks.find((b) => b.kind === 'heading' && b.level === 1)?.text ||
    deriveTitleFromFilename(file.name) ||
    'Curso SCORM'

  const splitMode: SplitMode = 'smart'
  const sections = segmentBlocks(allBlocks, splitMode, docTitle)

  return {
    id: makeId('proj'),
    title: docTitle,
    sourceFileName: file.name,
    isSample: false,
    splitMode,
    allBlocks,
    sections,
    settings: defaultScormSettings(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

const SAMPLE_DIAGRAM_SVG =
  'data:image/svg+xml;base64,' +
  btoa(
    unescape(
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 220" fill="none">
  <rect width="760" height="220" rx="18" fill="#F8FAFD"/>
  <rect x="1" y="1" width="758" height="218" rx="17" stroke="#DCE3EE" stroke-width="2"/>
  <rect x="44" y="54" width="176" height="112" rx="14" fill="#185ABD"/>
  <text x="132" y="103" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,sans-serif" font-size="18" font-weight="700">1. Word (.docx)</text>
  <text x="132" y="129" text-anchor="middle" fill="#DCE9FF" font-family="system-ui,sans-serif" font-size="13">Títulos, tablas e imágenes</text>
  <path d="M236 110H284" stroke="#64748B" stroke-width="3" stroke-linecap="round"/>
  <path d="M276 102L286 110L276 118" stroke="#64748B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="298" y="54" width="176" height="112" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2"/>
  <text x="386" y="103" text-anchor="middle" fill="#0F172A" font-family="system-ui,sans-serif" font-size="18" font-weight="700">2. Auto-corte</text>
  <text x="386" y="129" text-anchor="middle" fill="#475569" font-family="system-ui,sans-serif" font-size="13">Secciones + Quizzes</text>
  <path d="M490 110H538" stroke="#64748B" stroke-width="3" stroke-linecap="round"/>
  <path d="M530 102L540 110L530 118" stroke="#64748B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="552" y="54" width="164" height="112" rx="14" fill="#C85A00"/>
  <text x="634" y="103" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,sans-serif" font-size="18" font-weight="700">3. SCORM .zip</text>
  <text x="634" y="129" text-anchor="middle" fill="#FFF3E6" font-family="system-ui,sans-serif" font-size="13">100% compatible Moodle</text>
</svg>`),
    ),
  )

export function createSampleProject(): CourseProject {
  const sampleHtml = `
    <h1>Tema 1. Fundamentos del Aprendizaje Digital</h1>
    <p>El diseño instruccional moderno divide el contenido en cápsulas breves y digeribles para evitar la fatiga cognitiva en el campus virtual.</p>
    <p><strong>Importante:</strong> Un buen paquete SCORM guarda automáticamente la última página visitada del alumnado (<em>bookmarking</em>) y reporta el progreso real a Moodle.</p>
    <img src="${SAMPLE_DIAGRAM_SVG}" alt="Flujo de conversión de documento Word a paquete SCORM compatible con Moodle" />
    <h2>1.1 Ventajas frente a un PDF tradicional</h2>
    <ul>
      <li><strong>Trazabilidad en Moodle:</strong> Permite saber exactamente quién completó cada bloque de lectura.</li>
      <li><strong>Lectura adaptativa:</strong> Se adapta al ancho de móvil, tablet o escritorio sin hacer zoom constante.</li>
      <li><strong>Evaluación integrada:</strong> Combina teoría y preguntas de comprobación en un único paquete.</li>
    </ul>
    <h1>Tema 2. Estructura y Criterios de Evaluación</h1>
    <p>Antes de exportar tu documento, puedes elegir cómo calculará Moodle la calificación y el estado de finalización del recurso.</p>
    <table>
      <thead>
        <tr>
          <th>Modo SCORM</th>
          <th>Criterio de completado</th>
          <th>Uso recomendado</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>SCORM 1.2</td>
          <td>Páginas vistas o nota mínima</td>
          <td>Estándar universal más estable en Moodle</td>
        </tr>
        <tr>
          <td>SCORM 2004</td>
          <td>Completion + Success separados</td>
          <td>Módulos con seguimiento granular</td>
        </tr>
      </tbody>
    </table>
    <p>Consejo: Si añades un cuestionario al final del último tema, activa el modo Mixto para garantizar que el alumnado lea la teoría y supere la prueba.</p>
  `

  const extractedBlocks = extractBlocksFromHtml(sampleHtml)

  const sampleCarouselItems: InteractiveItem[] = [
    {
      id: makeId('item'),
      badge: 'Diapositiva 1',
      title: 'Divide en cápsulas visuales',
      body: 'Convierte listas largas o tablas de Word en carruseles, pestañas o acordeones para reducir la carga cognitiva.',
    },
    {
      id: makeId('item'),
      badge: 'Diapositiva 2',
      title: 'Refuerza con tarjetas y multimedia',
      body: 'Añade flashcards de repaso, líneas de tiempo e incluso audio o vídeo local empaquetado sin depender de internet.',
    },
    {
      id: makeId('item'),
      badge: 'Diapositiva 3',
      title: 'Evalúa y valida en Moodle',
      body: 'Combina preguntas tipo test y de emparejamiento, y comprueba el estado «Hecho» antes de descargar el .zip.',
    },
  ]

  const sampleCarouselBlock: ContentBlock = {
    id: makeId('blk'),
    kind: 'carousel',
    items: sampleCarouselItems,
    text: summarizeInteractiveText('carousel', sampleCarouselItems),
    html: buildInteractiveHtml('carousel', sampleCarouselItems),
    wordCount: computeInteractiveWordCount(sampleCarouselItems),
  }

  const tema2Idx = extractedBlocks.findIndex(
    (b) => b.kind === 'heading' && b.level === 1 && /Tema 2/i.test(b.text),
  )
  const allBlocks = [...extractedBlocks]
  if (tema2Idx > 0) {
    allBlocks.splice(tema2Idx, 0, sampleCarouselBlock)
  } else {
    allBlocks.push(sampleCarouselBlock)
  }

  const sections = segmentBlocks(allBlocks, 'smart', 'Guía práctica: De Word a Moodle')

  if (sections.length > 0) {
    const last = sections[sections.length - 1]
    last.quiz = [
      {
        id: makeId('q'),
        type: 'single',
        prompt: '¿Qué versión de SCORM ofrece mayor compatibilidad inmediata en la mayoría de aulas Moodle?',
        options: [
          { id: makeId('opt'), text: 'SCORM 1.2', correct: true },
          { id: makeId('opt'), text: 'PDF estático sin manifiesto', correct: false },
          { id: makeId('opt'), text: 'Archivo .docx directo', correct: false },
        ],
        explanation: 'SCORM 1.2 es el estándar más probado y estable en cualquier versión de Moodle.',
      },
      {
        id: makeId('q'),
        type: 'boolean',
        prompt: 'El reproductor SCORM generado permite retomar la lectura donde la dejó el estudiante.',
        options: [
          { id: makeId('opt'), text: 'Verdadero', correct: true },
          { id: makeId('opt'), text: 'Falso', correct: false },
        ],
        explanation: 'Gracias a cmi.core.lesson_location (1.2) y cmi.location (2004), Moodle recuerda la última página.',
      },
      {
        id: makeId('q'),
        type: 'matching',
        prompt: 'Relaciona cada elemento SCORM con su función principal en Moodle:',
        options: [],
        pairs: [
          {
            id: makeId('pair'),
            left: 'cmi.core.lesson_location',
            right: 'Recuerda la última página visitada',
          },
          {
            id: makeId('pair'),
            left: 'cmi.suspend_data',
            right: 'Guarda secciones leídas y respuestas',
          },
          {
            id: makeId('pair'),
            left: 'imsmanifest.xml',
            right: 'Declara estructura y archivos del paquete',
          },
        ],
        explanation: 'Moodle lee imsmanifest.xml al importar el .zip y usa lesson_location y suspend_data para reanudar el curso.',
      },
    ]
    sections[sections.length - 1] = recomputeSection(last)
  }

  return {
    id: makeId('proj'),
    title: 'Guía práctica: De Word a Moodle',
    sourceFileName: 'Guia_Aprendizaje_Digital.docx',
    isSample: true,
    splitMode: 'smart',
    allBlocks,
    sections,
    settings: defaultScormSettings(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}
