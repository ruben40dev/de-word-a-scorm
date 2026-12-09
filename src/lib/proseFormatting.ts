import { countWords, escapeHtmlText, makeId, sanitizeHtml } from './docxAnalyzer'
import type { BlockKind, ContentBlock, FontSizePreset, TextAlign } from '../types/course'

const FONT_SIZE_PRESET_PX: Record<FontSizePreset, string> = {
  sm: '14px',
  base: '16px',
  lg: '18.5px',
  xl: '21.5px',
}

function getBlockAncestor(node: Node, editor: HTMLElement): HTMLElement | null {
  let curr: Node | null = node
  while (curr && curr !== editor) {
    if (curr instanceof HTMLElement && curr.dataset.blockId) {
      return curr
    }
    curr = curr.parentNode
  }
  return null
}

/**
 * Applies inline font-size safely across single or multi-paragraph selections
 * without merging sibling <p>/<h2> elements or breaking data-block-id mapping.
 */
export function applyInlineFontSizePx(editor: HTMLElement, px: number): boolean {
  const clamped = Math.max(11, Math.min(44, Math.round(px)))
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
  const range = sel.getRangeAt(0)
  if (!editor.contains(range.commonAncestorContainer)) return false

  const startBlock = getBlockAncestor(range.startContainer, editor)
  const endBlock = getBlockAncestor(range.endContainer, editor)

  // Fast clean single-block path
  if (startBlock && startBlock === endBlock) {
    const span = document.createElement('span')
    span.style.fontSize = `${clamped}px`
    try {
      const contents = range.extractContents()
      span.appendChild(contents)
      range.insertNode(span)
      span.querySelectorAll('span, font').forEach((child) => {
        if (child instanceof HTMLElement) {
          if (child.style.fontSize) child.style.fontSize = ''
          if (child.tagName === 'FONT') child.removeAttribute('size')
        }
      })
      const nextRange = document.createRange()
      nextRange.selectNodeContents(span)
      sel.removeAllRanges()
      sel.addRange(nextRange)
      return true
    } catch {
      return false
    }
  }

  // Multi-block path: wrap text slices in place without extracting parent blocks
  const walker = document.createTreeWalker(
    range.commonAncestorContainer,
    NodeFilter.SHOW_TEXT,
  )
  const slices: Array<{ node: Text; start: number; end: number }> = []
  let current = walker.nextNode()
  while (current) {
    const txt = current as Text
    if ((txt.nodeValue ?? '').length > 0 && range.intersectsNode(txt)) {
      const start = txt === range.startContainer ? range.startOffset : 0
      const end = txt === range.endContainer ? range.endOffset : txt.length
      if (end > start) {
        slices.push({ node: txt, start, end })
      }
    }
    current = walker.nextNode()
  }

  if (slices.length === 0) return false
  let firstSpan: HTMLSpanElement | null = null
  let lastSpan: HTMLSpanElement | null = null

  for (const sl of slices) {
    let targetNode = sl.node
    if (sl.end < targetNode.length) {
      targetNode.splitText(sl.end)
    }
    if (sl.start > 0) {
      targetNode = targetNode.splitText(sl.start)
    }
    const parentSpan =
      targetNode.parentElement?.tagName === 'SPAN' &&
      targetNode.parentElement.childNodes.length === 1
        ? targetNode.parentElement
        : null
    if (parentSpan && !parentSpan.dataset.blockId) {
      parentSpan.style.fontSize = `${clamped}px`
      if (!firstSpan) firstSpan = parentSpan as HTMLSpanElement
      lastSpan = parentSpan as HTMLSpanElement
    } else {
      const span = document.createElement('span')
      span.style.fontSize = `${clamped}px`
      targetNode.parentNode?.insertBefore(span, targetNode)
      span.appendChild(targetNode)
      if (!firstSpan) firstSpan = span
      lastSpan = span
    }
  }

  if (firstSpan && lastSpan) {
    const nextRange = document.createRange()
    nextRange.setStartBefore(firstSpan)
    nextRange.setEndAfter(lastSpan)
    sel.removeAllRanges()
    sel.addRange(nextRange)
  }
  return true
}

export function clearInlineRangeStyle(
  editor: HTMLElement,
  styleProp: 'color' | 'backgroundColor',
): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false
  const range = sel.getRangeAt(0)
  if (!editor.contains(range.commonAncestorContainer)) return false

  let changed = false
  editor.querySelectorAll('span, font').forEach((node) => {
    if (!(node instanceof HTMLElement)) return
    try {
      if (!range.intersectsNode(node)) return
    } catch {
      return
    }
    if (node.style[styleProp]) {
      node.style[styleProp] = ''
      changed = true
    }
    if (styleProp === 'color' && node.tagName === 'FONT' && node.hasAttribute('color')) {
      node.removeAttribute('color')
      changed = true
    }
  })

  if (range.commonAncestorContainer instanceof HTMLElement) {
    let p: HTMLElement | null = range.commonAncestorContainer
    while (p && p !== editor && !p.dataset.blockId) {
      if (p.style[styleProp]) {
        p.style[styleProp] = ''
        changed = true
      }
      p = p.parentElement
    }
  }
  return changed
}

export function readSelectionFontSizePx(range: Range, fallback = 16): number {
  let node: Node | null = range.startContainer
  if (node.nodeType === Node.TEXT_NODE) {
    node = node.parentElement
  }
  if (node instanceof HTMLElement) {
    const computed = window.getComputedStyle(node).fontSize
    const parsed = Number.parseFloat(computed)
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed)
    }
  }
  return fallback
}

export function normalizeLegacyFontTags(html: string): string {
  if (!/<font\b/i.test(html)) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const map: Record<string, string> = {
    '1': '12px',
    '2': '14px',
    '3': '16px',
    '4': '18px',
    '5': '22px',
    '6': '28px',
    '7': '34px',
  }
  doc.querySelectorAll('font').forEach((fontEl) => {
    const span = doc.createElement('span')
    const sz = fontEl.getAttribute('size')
    const col = fontEl.getAttribute('color')
    if (sz && map[sz]) span.style.fontSize = map[sz]
    if (col) span.style.color = col
    while (fontEl.firstChild) span.appendChild(fontEl.firstChild)
    fontEl.replaceWith(span)
  })
  return doc.body.innerHTML
}

export function extractInnerContent(block: ContentBlock): string {
  const clean = sanitizeHtml(normalizeLegacyFontTags(block.html || ''))
  const doc = new DOMParser().parseFromString(clean, 'text/html')
  const first = doc.body.firstElementChild
  if (
    doc.body.children.length === 1 &&
    first &&
    (block.kind === 'callout'
      ? /^(p|h[1-6]|blockquote|div)$/i.test(first.tagName)
      : /^(p|h[1-6]|blockquote|div|ul|ol)$/i.test(first.tagName))
  ) {
    return first.innerHTML || '<br />'
  }
  return doc.body.innerHTML || '<br />'
}

export function serializeBlocksToFlowHtml(blocks: ContentBlock[]): string {
  return blocks
    .map((b) => {
      const inner = extractInnerContent(b)
      const styles: string[] = []
      if (b.textAlign && b.textAlign !== 'left') {
        styles.push(`text-align: ${b.textAlign}`)
      }
      if (b.fontSize && b.fontSize !== 'base') {
        styles.push(`font-size: ${FONT_SIZE_PRESET_PX[b.fontSize]}`)
      }
      const styleAttr = styles.length > 0 ? ` style="${styles.join('; ')}"` : ''
      const sizeAttr = b.fontSize ? ` data-font-size="${b.fontSize}"` : ''

      if (b.kind === 'heading') {
        const tag = b.level === 3 ? 'h3' : 'h2'
        return `<${tag} data-block-id="${b.id}" data-level="${b.level ?? 2}"${sizeAttr}${styleAttr}>${inner}</${tag}>`
      }
      if (b.kind === 'list') {
        const cleanList = sanitizeHtml(
          normalizeLegacyFontTags(b.html || '<ul><li>Elemento</li></ul>'),
        )
        const doc = new DOMParser().parseFromString(cleanList, 'text/html')
        const listEl = doc.body.querySelector('ol, ul')
        const tag = listEl?.tagName.toLowerCase() === 'ol' ? 'ol' : 'ul'
        const listInner = listEl ? listEl.innerHTML : inner
        return `<${tag} data-block-id="${b.id}"${sizeAttr}${styleAttr}>${listInner}</${tag}>`
      }
      if (b.kind === 'quote') {
        return `<blockquote data-block-id="${b.id}"${sizeAttr}${styleAttr}>${inner}</blockquote>`
      }
      if (b.kind === 'callout') {
        const variant = b.calloutVariant ?? 'info'
        return `<div data-block-id="${b.id}" data-kind="callout" data-variant="${variant}" class="callout-flow"${sizeAttr}${styleAttr}>${inner}</div>`
      }
      return `<p data-block-id="${b.id}"${sizeAttr}${styleAttr}>${inner}</p>`
    })
    .join('')
}

function inferFontSizePreset(rawPxOrPreset: string | null): FontSizePreset | undefined {
  if (!rawPxOrPreset) return undefined
  if (
    rawPxOrPreset === 'sm' ||
    rawPxOrPreset === 'base' ||
    rawPxOrPreset === 'lg' ||
    rawPxOrPreset === 'xl'
  ) {
    return rawPxOrPreset
  }
  const px = Number.parseFloat(rawPxOrPreset)
  if (!Number.isFinite(px)) return undefined
  if (px <= 14.5) return 'sm'
  if (px >= 21) return 'xl'
  if (px >= 17.5) return 'lg'
  return 'base'
}

function parseBlockElement(
  el: HTMLElement,
  assignedId: string,
  prev: ContentBlock | undefined,
): ContentBlock {
  const tag = el.tagName.toLowerCase()
  const dataKind = el.getAttribute('data-kind')
  const rawHtml = normalizeLegacyFontTags(el.innerHTML)
  const cleanInner = sanitizeHtml(rawHtml)
  const plainText = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  const rawAlign = el.style.textAlign as TextAlign | ''
  const textAlign: TextAlign | undefined =
    rawAlign === 'left' ||
    rawAlign === 'center' ||
    rawAlign === 'right' ||
    rawAlign === 'justify'
      ? rawAlign
      : undefined

  const fontSize =
    inferFontSizePreset(el.getAttribute('data-font-size')) ??
    inferFontSizePreset(el.style.fontSize) ??
    prev?.fontSize

  let kind: BlockKind
  let level: 1 | 2 | 3 | undefined
  let html: string
  let calloutVariant = prev?.calloutVariant

  if (dataKind === 'callout' || el.classList.contains('callout-flow')) {
    kind = 'callout'
    const vAttr = el.getAttribute('data-variant')
    if (vAttr === 'info' || vAttr === 'tip' || vAttr === 'warning') {
      calloutVariant = vAttr
    } else if (!calloutVariant) {
      calloutVariant = 'info'
    }
    html =
      /^\s*<(?:ul|ol|p|blockquote)\b/i.test(cleanInner)
        ? cleanInner
        : sanitizeHtml(`<p>${cleanInner}</p>`)
  } else if (/^h[1-4]$/.test(tag)) {
    kind = 'heading'
    const lv = el.getAttribute('data-level')
    level = lv === '1' ? 1 : lv === '3' || tag === 'h3' ? 3 : 2
    html = sanitizeHtml(
      `<h${level === 1 ? 2 : level}>${cleanInner}</h${level === 1 ? 2 : level}>`,
    )
  } else if (tag === 'ul' || tag === 'ol') {
    kind = 'list'
    html = sanitizeHtml(`<${tag}>${cleanInner}</${tag}>`)
  } else if (tag === 'blockquote') {
    kind = 'quote'
    html = sanitizeHtml(`<blockquote>${cleanInner}</blockquote>`)
  } else {
    kind = 'paragraph'
    html = sanitizeHtml(`<p>${cleanInner}</p>`)
  }

  return {
    id: assignedId,
    kind,
    ...(level ? { level } : {}),
    html,
    text: plainText,
    wordCount: countWords(plainText),
    ...(textAlign ? { textAlign } : {}),
    ...(fontSize && fontSize !== 'base' ? { fontSize } : {}),
    ...(calloutVariant && kind === 'callout' ? { calloutVariant } : {}),
    ...(prev?.pageBreakBefore ? { pageBreakBefore: prev.pageBreakBefore } : {}),
    ...(prev?.splitCandidate ? { splitCandidate: prev.splitCandidate } : {}),
    ...(prev?.splitReason ? { splitReason: prev.splitReason } : {}),
  }
}

export function parseFlowDomToBlocks(
  editorEl: HTMLDivElement,
  prevBlocks: ContentBlock[],
): ContentBlock[] {
  const prevMap = new Map(prevBlocks.map((b) => [b.id, b]))
  const seenIds = new Set<string>()
  const result: ContentBlock[] = []

  const children = Array.from(editorEl.childNodes)
  for (const node of children) {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent ?? '').trim()
      if (!txt) continue
      result.push({
        id: makeId('blk'),
        kind: 'paragraph',
        html: `<p>${escapeHtmlText(txt)}</p>`,
        text: txt,
        wordCount: countWords(txt),
      })
      continue
    }

    if (!(node instanceof HTMLElement)) continue
    if (node.tagName === 'BR') continue

    const rawId = node.getAttribute('data-block-id') || ''
    let assignedId = rawId
    if (!assignedId || seenIds.has(assignedId)) {
      assignedId = makeId('blk')
      node.setAttribute('data-block-id', assignedId)
    }
    seenIds.add(assignedId)

    const block = parseBlockElement(node, assignedId, prevMap.get(assignedId))
    const hasInnerContent = block.text.length > 0 || result.length === 0
    if (hasInnerContent || children.length <= 1) {
      result.push(block)
    } else if (node.querySelector('br, img')) {
      result.push({
        ...block,
        html: '<p><br /></p>',
        text: '',
        wordCount: 0,
      })
    }
  }

  if (result.length === 0) {
    const fallbackId = prevBlocks[0]?.id ?? makeId('blk')
    result.push({
      id: fallbackId,
      kind: 'paragraph',
      html: '<p></p>',
      text: '',
      wordCount: 0,
    })
  }

  return result
}
