import type {
  BlockKind,
  ContentBlock,
  InteractiveItem,
} from '../types/course'

export type InteractiveTargetKind =
  | 'carousel'
  | 'accordion'
  | 'tabs'
  | 'flashcards'
  | 'timeline'

const INTERACTIVE_TARGET_SET = new Set<BlockKind>([
  'carousel',
  'accordion',
  'tabs',
  'flashcards',
  'timeline',
])

export function isInteractiveBlockKind(kind: BlockKind): kind is InteractiveTargetKind {
  return INTERACTIVE_TARGET_SET.has(kind)
}

function makeConverterId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

function countWordsInText(text: string): number {
  const cleaned = text.trim()
  if (!cleaned) return 0
  return cleaned.split(/\s+/).length
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
}

function stripTags(html: string, preserveLineBreaks = false): string {
  let out = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')

  if (preserveLineBreaks) {
    out = out
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
  }

  out = out.replace(/<[^>]+>/g, ' ')
  out = decodeEntities(out)

  if (preserveLineBreaks) {
    return out
      .split(/\r?\n/)
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
  }

  return out.replace(/\s+/g, ' ').trim()
}

function extractFirstImg(html: string): { imageSrc?: string; imageAlt?: string } {
  const imgMatch = /<img\b([^>]*)>/i.exec(html)
  if (!imgMatch) return {}
  const attrs = imgMatch[1]
  const srcMatch = /\bsrc=(?:"([^"]+)"|'([^']+)')/i.exec(attrs)
  const altMatch = /\balt=(?:"([^"]*)"|'([^']*)')/i.exec(attrs)
  const imageSrc = srcMatch?.[1] ?? srcMatch?.[2]
  const imageAlt = altMatch?.[1] ?? altMatch?.[2]
  if (!imageSrc) return {}
  return {
    imageSrc,
    imageAlt: imageAlt ? decodeEntities(imageAlt).trim() : undefined,
  }
}

function defaultItemLabel(kind: BlockKind, index: number): string {
  const n = index + 1
  switch (kind) {
    case 'carousel':
      return `Diapositiva ${n}`
    case 'accordion':
      return `Apartado ${n}`
    case 'tabs':
      return `Pestaña ${n}`
    case 'flashcards':
      return `Concepto ${n}`
    case 'timeline':
      return `Paso ${n}`
    default:
      return `Elemento ${n}`
  }
}

function kindLabel(kind: BlockKind): string {
  switch (kind) {
    case 'carousel':
      return 'Carrusel'
    case 'accordion':
      return 'Acordeón'
    case 'tabs':
      return 'Pestañas'
    case 'flashcards':
      return 'Flashcards'
    case 'timeline':
      return 'Línea de tiempo'
    case 'media':
      return 'Multimedia'
    case 'callout':
      return 'Aviso destacado'
    default:
      return 'Bloque'
  }
}

function splitTitleAndBodyFromText(
  text: string,
  fallbackTitle: string,
): { title: string; body: string } {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) {
    return { title: fallbackTitle, body: '' }
  }

  const colonMatch = /^([^:\n]{2,68}):\s+([\s\S]+)$/.exec(clean)
  if (colonMatch) {
    return {
      title: colonMatch[1].trim(),
      body: colonMatch[2].trim(),
    }
  }

  const dashMatch = /^([^—–\n]{2,68})\s+[—–]\s+([\s\S]+)$/.exec(clean)
  if (dashMatch) {
    return {
      title: dashMatch[1].trim(),
      body: dashMatch[2].trim(),
    }
  }

  const sentences = clean
    .split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑÜ0-9"«¿¡])/)
    .map((s) => s.trim())
    .filter(Boolean)

  if (sentences.length >= 2) {
    const first = sentences[0].replace(/\.$/, '').trim()
    if (first.length <= 80) {
      return {
        title: first,
        body: sentences.slice(1).join(' ').trim(),
      }
    }
  }

  return {
    title: fallbackTitle,
    body: clean,
  }
}

function extractListItems(
  html: string,
  targetKind: InteractiveTargetKind,
): InteractiveItem[] {
  const items: InteractiveItem[] = []
  const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi
  let match: RegExpExecArray | null

  while ((match = liRegex.exec(html)) !== null) {
    const inner = match[1]
    const imgMeta = extractFirstImg(inner)
    const fallbackTitle = defaultItemLabel(targetKind, items.length)

    const strongPrefix =
      /^\s*(?:<p[^>]*>\s*)?<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>\s*([\s\S]*)$/i.exec(
        inner,
      )

    if (strongPrefix) {
      const strongText = stripTags(strongPrefix[2])
        .replace(/[:\-—–]+\s*$/, '')
        .trim()
      const restText = stripTags(strongPrefix[3], true)
        .replace(/^[:\-—–]\s*/, '')
        .trim()

      if (strongText && restText) {
        items.push({
          id: makeConverterId('item'),
          title: strongText,
          body: restText,
          ...imgMeta,
        })
        continue
      }
    }

    const plain = stripTags(inner)
    if (!plain && !imgMeta.imageSrc) continue

    const split = splitTitleAndBodyFromText(plain, fallbackTitle)
    items.push({
      id: makeConverterId('item'),
      title: split.title,
      body: split.body || plain,
      ...imgMeta,
    })
  }

  return items
}

function extractTableItems(
  html: string,
  targetKind: InteractiveTargetKind,
): InteractiveItem[] {
  const items: InteractiveItem[] = []
  const theadMatch = /<thead\b[^>]*>([\s\S]*?)<\/thead>/i.exec(html)
  const tbodyMatch = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i.exec(html)

  const extractCells = (rowHtml: string): string[] => {
    const cells: string[] = []
    const cellRegex = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi
    let cm: RegExpExecArray | null
    while ((cm = cellRegex.exec(rowHtml)) !== null) {
      cells.push(stripTags(cm[1]))
    }
    return cells
  }

  let headers: string[] = []
  if (theadMatch) {
    const firstHeaderRow = /<tr\b[^>]*>([\s\S]*?)<\/tr>/i.exec(theadMatch[1])
    if (firstHeaderRow) {
      headers = extractCells(firstHeaderRow[1])
    }
  }

  const rowsSource = tbodyMatch ? tbodyMatch[1] : html
  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
  const rawRows: Array<{ cells: string[]; imgMeta: { imageSrc?: string; imageAlt?: string } }> = []
  let rm: RegExpExecArray | null

  while ((rm = rowRegex.exec(rowsSource)) !== null) {
    const rowHtml = rm[1]
    if (!tbodyMatch && theadMatch && theadMatch[1].includes(rowHtml)) {
      continue
    }
    const cells = extractCells(rowHtml)
    const imgMeta = extractFirstImg(rowHtml)
    if (cells.some(Boolean) || imgMeta.imageSrc) {
      rawRows.push({ cells, imgMeta })
    }
  }

  let startIndex = 0
  if (
    headers.length === 0 &&
    !tbodyMatch &&
    rawRows.length > 1 &&
    /<th\b/i.test(html)
  ) {
    headers = rawRows[0].cells
    startIndex = 1
  }

  for (let i = startIndex; i < rawRows.length; i++) {
    const { cells, imgMeta } = rawRows[i]
    const title = cells[0]?.trim() || defaultItemLabel(targetKind, items.length)
    const restParts: string[] = []

    for (let c = 1; c < cells.length; c++) {
      const val = cells[c]?.trim()
      if (!val) continue
      const header = headers[c]?.trim()
      restParts.push(header ? `${header}: ${val}` : val)
    }

    const body =
      restParts.length > 0
        ? restParts.join('\n')
        : cells[0]?.trim() || ''

    items.push({
      id: makeConverterId('item'),
      title,
      body,
      ...imgMeta,
    })
  }

  return items
}

function splitSingleLongTextToItems(
  rawText: string,
  rawHtml: string,
  targetKind: InteractiveTargetKind,
): InteractiveItem[] {
  const imgMeta = extractFirstImg(rawHtml)
  const multiline = stripTags(rawHtml, true) || rawText.trim()
  const lines = multiline
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean)

  const units: string[] = []
  if (lines.length >= 2) {
    if (lines.length <= 6) {
      units.push(...lines)
    } else {
      const groupCount = 4
      const perGroup = Math.ceil(lines.length / groupCount)
      for (let i = 0; i < lines.length; i += perGroup) {
        units.push(lines.slice(i, i + perGroup).join('\n'))
      }
    }
  } else {
    const single = (rawText || multiline).replace(/\s+/g, ' ').trim()
    const sentences = single
      .split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑÜ0-9"«¿¡])/)
      .map((s) => s.trim())
      .filter(Boolean)

    if (sentences.length >= 2) {
      if (sentences.length <= 5) {
        units.push(...sentences)
      } else {
        const groupCount = 4
        const perGroup = Math.ceil(sentences.length / groupCount)
        for (let i = 0; i < sentences.length; i += perGroup) {
          units.push(sentences.slice(i, i + perGroup).join(' '))
        }
      }
    } else if (single) {
      const semicolonParts = single
        .split(/\s*;\s*/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 4)

      if (semicolonParts.length >= 2) {
        units.push(...semicolonParts)
      } else {
        const words = single.split(/\s+/).filter(Boolean)
        if (words.length >= 12) {
          // Try splitting on a comma near the midpoint so clauses remain natural
          const commaIndices: number[] = []
          for (let i = 0; i < single.length; i++) {
            if (single[i] === ',' && single[i + 1] === ' ') {
              commaIndices.push(i)
            }
          }
          const midChar = Math.floor(single.length / 2)
          let bestComma = -1
          let bestDist = Number.POSITIVE_INFINITY
          for (const ci of commaIndices) {
            const left = single.slice(0, ci).trim()
            const right = single.slice(ci + 1).trim()
            if (countWordsInText(left) >= 4 && countWordsInText(right) >= 4) {
              const dist = Math.abs(ci - midChar)
              if (dist < bestDist) {
                bestDist = dist
                bestComma = ci
              }
            }
          }
          if (bestComma !== -1) {
            units.push(single.slice(0, bestComma).trim())
            units.push(single.slice(bestComma + 1).trim())
          } else {
            const midWord = Math.ceil(words.length / 2)
            units.push(words.slice(0, midWord).join(' '))
            units.push(words.slice(midWord).join(' '))
          }
        } else {
          units.push(single)
        }
      }
    }
  }

  if (units.length === 0) {
    return []
  }

  return units.map((unit, idx) => {
    const parsed = splitTitleAndBodyFromText(
      unit,
      defaultItemLabel(targetKind, idx),
    )
    return {
      id: makeConverterId('item'),
      title: parsed.title,
      body: parsed.body,
      ...(idx === 0 ? imgMeta : {}),
    }
  })
}

function finalizeItemsForTarget(
  items: InteractiveItem[],
  targetKind: InteractiveTargetKind,
): InteractiveItem[] {
  return items.map((item, idx) => ({
    ...item,
    id: item.id || makeConverterId('item'),
    title: item.title.trim() || defaultItemLabel(targetKind, idx),
    body: item.body.trim(),
    badge:
      targetKind === 'timeline'
        ? item.badge?.trim() || `Paso ${idx + 1}`
        : item.badge?.trim() || undefined,
  }))
}

export function computeInteractiveWordCount(
  items?: InteractiveItem[],
  extraText?: string,
): number {
  let total = 0
  if (items && items.length > 0) {
    for (const item of items) {
      total += countWordsInText(item.title ?? '')
      total += countWordsInText(item.body ?? '')
      if (item.badge) total += countWordsInText(item.badge)
    }
  }
  if (extraText) {
    total += countWordsInText(extraText)
  }
  return total
}

export function summarizeInteractiveText(
  kind: BlockKind,
  items?: InteractiveItem[],
  fallback = '',
): string {
  if (!items || items.length === 0) {
    return fallback.trim() || kindLabel(kind)
  }
  const titles = items
    .map((item) => item.title.trim())
    .filter(Boolean)
    .slice(0, 4)

  if (titles.length > 0) {
    return titles.join(' · ')
  }

  const bodies = items
    .map((item) => item.body.trim())
    .filter(Boolean)
    .slice(0, 2)

  return bodies.length > 0 ? bodies.join(' · ') : fallback.trim() || kindLabel(kind)
}

export function buildInteractiveHtml(
  kind: BlockKind,
  items?: InteractiveItem[],
  fallbackText = '',
): string {
  if (!items || items.length === 0) {
    return `<p>${escapeHtml(fallbackText || kindLabel(kind))}</p>`
  }
  const listItems = items
    .map((item) => {
      const badgePart = item.badge
        ? `<span>[${escapeHtml(item.badge)}]</span> `
        : ''
      const titlePart = `<strong>${escapeHtml(item.title)}</strong>`
      const bodyPart = item.body ? `: ${escapeHtml(item.body)}` : ''
      const imgPart = item.imageSrc
        ? `<br/><img src="${escapeHtml(item.imageSrc)}" alt="${escapeHtml(item.imageAlt || item.title)}" />`
        : ''
      return `<li>${badgePart}${titlePart}${bodyPart}${imgPart}</li>`
    })
    .join('')

  const tag = kind === 'timeline' ? 'ol' : 'ul'
  return `<${tag}>${listItems}</${tag}>`
}

export function createInteractiveBlock(
  kind: InteractiveTargetKind | 'media' | 'callout',
): ContentBlock {
  if (kind === 'callout') {
    const text =
      'Nota: Destaca aquí una idea clave, advertencia o recomendación práctica para el alumnado.'
    return {
      id: makeConverterId('blk'),
      kind: 'callout',
      calloutVariant: 'info',
      text,
      html: `<p><strong>Nota:</strong> Destaca aquí una idea clave, advertencia o recomendación práctica para el alumnado.</p>`,
      wordCount: countWordsInText(text),
    }
  }

  if (kind === 'media') {
    const mediaTitle = 'Recurso multimedia'
    const mediaCaption =
      'Sube una imagen, audio (.mp3/.wav/.ogg) o vídeo (.mp4/.webm) para reproducirlo directamente dentro del SCORM.'
    const text = `${mediaTitle} — ${mediaCaption}`
    return {
      id: makeConverterId('blk'),
      kind: 'media',
      mediaKind: 'image',
      mediaSrc: '',
      mediaTitle,
      mediaCaption,
      text,
      html: `<p><strong>${escapeHtml(mediaTitle)}</strong>: ${escapeHtml(mediaCaption)}</p>`,
      wordCount: countWordsInText(text),
    }
  }

  let items: InteractiveItem[]
  switch (kind) {
    case 'carousel':
      items = [
        {
          id: makeConverterId('item'),
          badge: 'Paso 1',
          title: 'Explora los conceptos clave',
          body: 'Presenta una idea principal en cada diapositiva para reducir la carga visual y facilitar la lectura en Moodle.',
        },
        {
          id: makeConverterId('item'),
          badge: 'Paso 2',
          title: 'Combina texto e imagen',
          body: 'Puedes adjuntar una captura o esquema distinto por diapositiva y navegar con flechas o teclado.',
        },
        {
          id: makeConverterId('item'),
          badge: 'Paso 3',
          title: 'Refuerza la retención',
          body: 'Resume la conclusión práctica antes de pasar a la siguiente sección o cuestionario.',
        },
      ]
      break
    case 'accordion':
      items = [
        {
          id: makeConverterId('item'),
          title: '¿Cuándo conviene usar un acordeón?',
          body: 'Es ideal para preguntas frecuentes, definiciones detalladas o comparativas que el estudiante abre bajo demanda.',
        },
        {
          id: makeConverterId('item'),
          title: 'Accesibilidad en Moodle y móvil',
          body: 'Cada panel usa atributos ARIA estándar y se adapta automáticamente a pantallas de 390px sin desbordamientos.',
        },
        {
          id: makeConverterId('item'),
          title: 'Lectura progresiva sin saturación',
          body: 'Mantén los títulos breves y agrupa las explicaciones en bloques cortos y escaneables.',
        },
      ]
      break
    case 'tabs':
      items = [
        {
          id: makeConverterId('item'),
          title: 'Fundamento',
          body: 'Resume la definición esencial o el marco teórico del apartado de forma directa y clara.',
        },
        {
          id: makeConverterId('item'),
          title: 'Ejemplo práctico',
          body: 'Muestra un caso aplicado real para que el alumnado conecte la teoría con su entorno de trabajo.',
        },
        {
          id: makeConverterId('item'),
          title: 'Puntos de control',
          body: 'Enumera los criterios que debe verificar el estudiante antes de completar la lección.',
        },
      ]
      break
    case 'flashcards':
      items = [
        {
          id: makeConverterId('item'),
          badge: 'Tarjeta 1',
          title: 'cmi.core.lesson_location',
          body: 'Campo SCORM 1.2 donde Moodle recuerda la última página visitada para retomar el curso al reingresar.',
        },
        {
          id: makeConverterId('item'),
          badge: 'Tarjeta 2',
          title: 'cmi.suspend_data',
          body: 'Almacena el progreso de secciones leídas y respuestas guardadas con un límite estricto de 4096 bytes en SCORM 1.2.',
        },
        {
          id: makeConverterId('item'),
          badge: 'Tarjeta 3',
          title: 'Modo Mixto (Lectura + Quiz)',
          body: 'Exige visitar todas las pantallas del tema y superar el porcentaje mínimo de aciertos en el cuestionario.',
        },
      ]
      break
    case 'timeline':
      items = [
        {
          id: makeConverterId('item'),
          badge: 'Fase 1',
          title: 'Preparar el documento Word',
          body: 'Estructura los apartados con estilos Título 1 y Título 2 para detectar cortes automáticos limpios.',
        },
        {
          id: makeConverterId('item'),
          badge: 'Fase 2',
          title: 'Añadir bloques interactivos',
          body: 'Convierte listas largas o tablas en carruseles, pestañas, tarjetas o preguntas de emparejamiento.',
        },
        {
          id: makeConverterId('item'),
          badge: 'Fase 3',
          title: 'Simular y exportar para Moodle',
          body: 'Verifica la finalización en escritorio y móvil antes de descargar el paquete SCORM .zip.',
        },
      ]
      break
  }

  const normalized = finalizeItemsForTarget(items, kind)
  return {
    id: makeConverterId('blk'),
    kind,
    items: normalized,
    text: summarizeInteractiveText(kind, normalized),
    html: buildInteractiveHtml(kind, normalized),
    wordCount: computeInteractiveWordCount(normalized),
  }
}

export function convertBlocksToInteractive(
  blocks: ContentBlock[],
  targetKind: InteractiveTargetKind,
): ContentBlock {
  if (blocks.length === 0) {
    return createInteractiveBlock(targetKind)
  }

  if (blocks.length === 1) {
    const single = blocks[0]

    if (single.items && single.items.length > 0) {
      const cloned = finalizeItemsForTarget(
        single.items.map((it) => ({ ...it })),
        targetKind,
      )
      return {
        id: single.id,
        kind: targetKind,
        items: cloned,
        text: summarizeInteractiveText(targetKind, cloned, single.text),
        html: buildInteractiveHtml(targetKind, cloned, single.text),
        wordCount: computeInteractiveWordCount(cloned),
        pageBreakBefore: single.pageBreakBefore,
      }
    }

    let extracted: InteractiveItem[]
    if (single.kind === 'list') {
      extracted = extractListItems(single.html, targetKind)
    } else if (single.kind === 'table') {
      extracted = extractTableItems(single.html, targetKind)
    } else if (single.kind === 'image') {
      extracted = [
        {
          id: makeConverterId('item'),
          title: single.imageAlt?.trim() || single.text.trim() || 'Recurso visual',
          body:
            single.text.trim() && single.text.trim() !== single.imageAlt?.trim()
              ? single.text.trim()
              : 'Elemento visual del documento.',
          imageSrc: single.imageSrc,
          imageAlt: single.imageAlt || single.text,
        },
      ]
    } else if (single.kind === 'media') {
      const src = single.mediaSrc || single.imageSrc
      extracted = [
        {
          id: makeConverterId('item'),
          title: single.mediaTitle?.trim() || 'Recurso multimedia',
          body: single.mediaCaption?.trim() || single.text.trim() || 'Elemento multimedia.',
          ...(single.mediaKind === 'image' && src
            ? { imageSrc: src, imageAlt: single.mediaTitle || single.mediaCaption }
            : {}),
        },
      ]
    } else {
      extracted = splitSingleLongTextToItems(single.text, single.html, targetKind)
    }

    if (extracted.length === 0) {
      extracted = [
        {
          id: makeConverterId('item'),
          title: defaultItemLabel(targetKind, 0),
          body: single.text.trim() || 'Contenido del apartado.',
        },
      ]
    }

    const finalItems = finalizeItemsForTarget(extracted, targetKind)
    return {
      id: single.id,
      kind: targetKind,
      items: finalItems,
      text: summarizeInteractiveText(targetKind, finalItems, single.text),
      html: buildInteractiveHtml(targetKind, finalItems, single.text),
      wordCount: computeInteractiveWordCount(finalItems),
      pageBreakBefore: single.pageBreakBefore,
    }
  }

  // Multi-block intelligent conversion
  const headingCount = blocks.filter((b) => b.kind === 'heading').length
  const items: InteractiveItem[] = []
  let current: InteractiveItem | null = null
  let pendingImage: { src: string; alt?: string } | null = null

  const flushCurrent = () => {
    if (!current) return
    if (current.title || current.body || current.imageSrc) {
      items.push(current)
    }
    current = null
  }

  const pushPendingImageAsItem = () => {
    if (!pendingImage) return
    items.push({
      id: makeConverterId('item'),
      title: pendingImage.alt?.trim() || defaultItemLabel(targetKind, items.length),
      body: 'Recurso visual integrado en la secuencia.',
      imageSrc: pendingImage.src,
      imageAlt: pendingImage.alt,
    })
    pendingImage = null
  }

  for (const b of blocks) {
    if (b.kind === 'image' || (b.kind === 'media' && b.mediaKind === 'image')) {
      const src = b.imageSrc || b.mediaSrc || ''
      const alt = b.imageAlt || b.mediaTitle || b.text || 'Imagen del documento'
      if (!src) continue

      if (current && !current.imageSrc) {
        current.imageSrc = src
        current.imageAlt = alt
      } else {
        if (pendingImage) {
          pushPendingImageAsItem()
        }
        pendingImage = { src, alt }
      }
      continue
    }

    if (b.kind === 'heading') {
      flushCurrent()
      current = {
        id: makeConverterId('item'),
        title: b.text.trim() || defaultItemLabel(targetKind, items.length),
        body: '',
      }
      if (pendingImage) {
        current.imageSrc = pendingImage.src
        current.imageAlt = pendingImage.alt
        pendingImage = null
      }
      continue
    }

    if (b.kind === 'list') {
      const listItems = extractListItems(b.html, targetKind)
      if (current && !current.body.trim() && listItems.length > 0) {
        if (current.title && !listItems[0].badge) {
          listItems[0].badge = current.title
        }
        if (current.imageSrc && !listItems[0].imageSrc) {
          listItems[0].imageSrc = current.imageSrc
          listItems[0].imageAlt = current.imageAlt
        }
        current = null
        for (const li of listItems) {
          if (pendingImage && !li.imageSrc) {
            li.imageSrc = pendingImage.src
            li.imageAlt = pendingImage.alt
            pendingImage = null
          }
          items.push(li)
        }
      } else if (headingCount >= 2 && current && listItems.length > 0) {
        const lines = listItems
          .map((li) =>
            li.title && li.title !== li.body && !/^(?:Diapositiva|Apartado|Pestaña|Concepto|Paso|Elemento) \d+$/.test(li.title)
              ? `• ${li.title}: ${li.body}`
              : `• ${li.body}`,
          )
          .join('\n')
        current.body = current.body ? `${current.body}\n${lines}` : lines
      } else {
        flushCurrent()
        for (const li of listItems) {
          if (pendingImage && !li.imageSrc) {
            li.imageSrc = pendingImage.src
            li.imageAlt = pendingImage.alt
            pendingImage = null
          }
          items.push(li)
        }
      }
      continue
    }

    if (b.kind === 'table') {
      const tableItems = extractTableItems(b.html, targetKind)
      if (current && !current.body.trim() && tableItems.length > 0) {
        if (current.title && !tableItems[0].badge) {
          tableItems[0].badge = current.title
        }
        if (current.imageSrc && !tableItems[0].imageSrc) {
          tableItems[0].imageSrc = current.imageSrc
          tableItems[0].imageAlt = current.imageAlt
        }
        current = null
      } else {
        flushCurrent()
      }
      for (const ti of tableItems) {
        if (pendingImage && !ti.imageSrc) {
          ti.imageSrc = pendingImage.src
          ti.imageAlt = pendingImage.alt
          pendingImage = null
        }
        items.push(ti)
      }
      continue
    }

    if (b.items && b.items.length > 0) {
      flushCurrent()
      for (const existing of b.items) {
        const cloned: InteractiveItem = {
          ...existing,
          id: existing.id || makeConverterId('item'),
        }
        if (pendingImage && !cloned.imageSrc) {
          cloned.imageSrc = pendingImage.src
          cloned.imageAlt = pendingImage.alt
          pendingImage = null
        }
        items.push(cloned)
      }
      continue
    }

    const blockText = (
      b.kind === 'media'
        ? [b.mediaTitle, b.mediaCaption].filter(Boolean).join(': ') || b.text
        : b.text
    ).trim()

    if (!blockText) continue

    if (current && !current.body.trim()) {
      current.body = blockText
    } else if (headingCount >= 2 && current) {
      current.body = current.body ? `${current.body}\n${blockText}` : blockText
    } else {
      flushCurrent()
      const split = splitTitleAndBodyFromText(
        blockText,
        defaultItemLabel(targetKind, items.length),
      )
      current = {
        id: makeConverterId('item'),
        title: split.title,
        body: split.body,
      }
      if (pendingImage) {
        current.imageSrc = pendingImage.src
        current.imageAlt = pendingImage.alt
        pendingImage = null
      }
    }
  }

  flushCurrent()

  if (pendingImage) {
    const last = items[items.length - 1]
    if (last && !last.imageSrc) {
      last.imageSrc = pendingImage.src
      last.imageAlt = pendingImage.alt
      pendingImage = null
    } else {
      pushPendingImageAsItem()
    }
  }

  const finalItems = finalizeItemsForTarget(
    items.length > 0 ? items : createInteractiveBlock(targetKind).items ?? [],
    targetKind,
  )

  return {
    id: makeConverterId('blk'),
    kind: targetKind,
    items: finalItems,
    text: summarizeInteractiveText(targetKind, finalItems),
    html: buildInteractiveHtml(targetKind, finalItems),
    wordCount: computeInteractiveWordCount(finalItems),
    pageBreakBefore: blocks.some((b) => Boolean(b.pageBreakBefore)),
  }
}

export function revertInteractiveToBlocks(block: ContentBlock): ContentBlock[] {
  if (block.kind === 'media') {
    if (block.mediaKind === 'image' && block.mediaSrc) {
      const alt = block.mediaTitle?.trim() || block.mediaCaption?.trim() || 'Imagen'
      return [
        {
          id: makeConverterId('blk'),
          kind: 'image',
          imageSrc: block.mediaSrc,
          imageAlt: alt,
          text: block.mediaCaption?.trim() || alt,
          html: `<img src="${escapeHtml(block.mediaSrc)}" alt="${escapeHtml(alt)}" />`,
          wordCount: countWordsInText(block.mediaCaption || ''),
          pageBreakBefore: block.pageBreakBefore,
        },
      ]
    }
    const text =
      [block.mediaTitle, block.mediaCaption].filter(Boolean).join(': ').trim() ||
      block.text.trim() ||
      'Recurso multimedia'
    return [
      {
        id: makeConverterId('blk'),
        kind: 'paragraph',
        text,
        html: `<p>${escapeHtml(text)}</p>`,
        wordCount: countWordsInText(text),
        pageBreakBefore: block.pageBreakBefore,
      },
    ]
  }

  if (!block.items || block.items.length === 0) {
    if (!isInteractiveBlockKind(block.kind)) {
      return [block]
    }
    const fallback = block.text.trim() || 'Contenido del bloque'
    return [
      {
        id: makeConverterId('blk'),
        kind: 'paragraph',
        text: fallback,
        html: `<p>${escapeHtml(fallback)}</p>`,
        wordCount: countWordsInText(fallback),
        pageBreakBefore: block.pageBreakBefore,
      },
    ]
  }

  const out: ContentBlock[] = []

  for (const item of block.items) {
    const titleText = item.badge
      ? `${item.badge.trim()} — ${item.title.trim()}`.trim()
      : item.title.trim()

    if (titleText) {
      out.push({
        id: makeConverterId('blk'),
        kind: 'heading',
        level: 3,
        text: titleText,
        html: `<strong>${escapeHtml(titleText)}</strong>`,
        wordCount: countWordsInText(titleText),
      })
    }

    const bodyText = item.body.trim()
    if (bodyText) {
      const paragraphs = bodyText
        .split(/\r?\n+/)
        .map((p) => p.trim())
        .filter(Boolean)
      out.push({
        id: makeConverterId('blk'),
        kind: 'paragraph',
        text: bodyText,
        html: paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join(''),
        wordCount: countWordsInText(bodyText),
      })
    }

    if (item.imageSrc) {
      const alt = item.imageAlt?.trim() || item.title.trim() || 'Imagen'
      out.push({
        id: makeConverterId('blk'),
        kind: 'image',
        imageSrc: item.imageSrc,
        imageAlt: alt,
        text: alt,
        html: `<img src="${escapeHtml(item.imageSrc)}" alt="${escapeHtml(alt)}" />`,
        wordCount: 0,
      })
    }
  }

  if (out.length === 0) {
    const fallback = block.text.trim() || 'Contenido convertido'
    out.push({
      id: makeConverterId('blk'),
      kind: 'paragraph',
      text: fallback,
      html: `<p>${escapeHtml(fallback)}</p>`,
      wordCount: countWordsInText(fallback),
    })
  }

  if (block.pageBreakBefore) {
    out[0] = { ...out[0], pageBreakBefore: true }
  }

  return out
}
