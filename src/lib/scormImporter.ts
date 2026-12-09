import type JSZip from 'jszip'
import {
  countWords,
  escapeHtmlText,
  makeId,
  recomputeSection,
  sanitizeHtml,
} from './docxAnalyzer'
import { normalizeScormSettings, sanitizeCustomCss } from './scormThemes'
import type {
  ContentBlock,
  CourseProject,
  CourseSection,
  InteractiveItem,
  MediaKind,
  ScormVersion,
} from '../types/course'

export interface ScormImportDiagnostic {
  level: 'info' | 'warning'
  message: string
}

export interface ImportedScormResult {
  project: CourseProject
  diagnostics: ScormImportDiagnostic[]
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  bmp: 'image/bmp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  weba: 'audio/webm',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
}

function normalizeZipPath(raw: string): string {
  const withoutHash = raw.split('#')[0].split('?')[0].replace(/\\/g, '/').trim()
  let decoded: string
  try {
    decoded = decodeURIComponent(withoutHash)
  } catch {
    decoded = withoutHash
  }
  const parts: string[] = []
  for (const seg of decoded.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      parts.pop()
    } else {
      parts.push(seg)
    }
  }
  return parts.join('/')
}

function dirnameOf(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx === -1 ? '' : path.slice(0, idx + 1)
}

function resolveRelativeZipPath(fromDir: string, ref: string): string {
  const cleanRef = ref.trim()
  if (/^(data:|https?:|mailto:|tel:|#|javascript:)/i.test(cleanRef)) {
    return ''
  }
  if (cleanRef.startsWith('/')) {
    return normalizeZipPath(cleanRef.slice(1))
  }
  return normalizeZipPath(`${fromDir}${cleanRef}`)
}

function guessMimeFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

async function entryToDataUri(entry: JSZip.JSZipObject, path: string): Promise<string> {
  const mime = guessMimeFromPath(path)
  if (mime === 'image/svg+xml') {
    const rawSvg = await entry.async('string')
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rawSvg)}`
  }
  const b64 = await entry.async('base64')
  return `data:${mime};base64,${b64}`
}

function buildEntryLookup(zip: JSZip): Map<string, JSZip.JSZipObject> {
  const map = new Map<string, JSZip.JSZipObject>()
  for (const [key, entry] of Object.entries(zip.files)) {
    if (entry.dir || key.startsWith('__MACOSX/') || key.includes('/.DS_Store')) continue
    map.set(normalizeZipPath(key).toLowerCase(), entry)
  }
  return map
}

function findZipEntry(
  lookup: Map<string, JSZip.JSZipObject>,
  ...candidates: string[]
): { path: string; entry: JSZip.JSZipObject } | null {
  for (const cand of candidates) {
    if (!cand) continue
    const norm = normalizeZipPath(cand).toLowerCase()
    const entry = lookup.get(norm)
    if (entry) return { path: normalizeZipPath(entry.name), entry }
  }
  return null
}

function detectMediaKindFromSrc(src: string): MediaKind {
  if (/^data:audio\//i.test(src) || /\.(mp3|wav|ogg|m4a|aac|flac|weba)(\?|$)/i.test(src)) {
    return 'audio'
  }
  if (/^data:video\//i.test(src) || /\.(mp4|webm|ogv|mov)(\?|$)/i.test(src)) {
    return 'video'
  }
  return 'image'
}

function sanitizeImageOrMediaUrl(src: string): string {
  const trimmed = src.trim()
  if (/^(data:(?:image|audio|video)\/|https?:\/\/)/i.test(trimmed)) {
    return trimmed
  }
  return ''
}

function parseTableBlock(table: HTMLElement): ContentBlock | null {
  const clean = sanitizeHtml(table.outerHTML)
  const doc = new DOMParser().parseFromString(clean, 'text/html')
  const tableEl = doc.querySelector('table')
  if (!tableEl) return null
  const text = (tableEl.textContent ?? '').replace(/\s+/g, ' ').trim()
  return {
    id: makeId('blk'),
    kind: 'table',
    html: tableEl.outerHTML,
    text,
    wordCount: countWords(text),
    tableStyle: 'bordered',
    tableAlign: 'full',
  }
}

function parseMediaOrImageNode(
  node: HTMLElement,
  resolvedMediaMap: Map<string, string>,
): ContentBlock | null {
  const tag = node.tagName.toLowerCase()
  const lookupSrc = (raw: string | null | undefined): string => {
    if (!raw) return ''
    return resolvedMediaMap.get(raw) ?? sanitizeImageOrMediaUrl(raw)
  }

  if (tag === 'audio' || tag === 'video') {
    const directSrc = node.getAttribute('src')
    const sourceSrc = node.querySelector('source')?.getAttribute('src')
    const finalSrc = lookupSrc(directSrc ?? sourceSrc)
    if (!finalSrc) return null
    const kind: MediaKind = tag === 'audio' ? 'audio' : 'video'
    return {
      id: makeId('blk'),
      kind: 'media',
      mediaKind: kind,
      mediaSrc: finalSrc,
      mediaTitle: node.getAttribute('title') || (kind === 'audio' ? 'Audio del SCORM' : 'Vídeo del SCORM'),
      html: `<p>${kind === 'audio' ? 'Audio incrustado' : 'Vídeo incrustado'}</p>`,
      text: node.getAttribute('title') || kind,
      wordCount: 2,
    }
  }

  const img = tag === 'img' ? node : node.querySelector('img')
  if (!img) return null
  const finalSrc = lookupSrc(img.getAttribute('src'))
  if (!finalSrc) return null
  const caption =
    node.querySelector('figcaption')?.textContent?.trim() ||
    img.getAttribute('alt')?.trim() ||
    'Imagen del documento'

  return {
    id: makeId('blk'),
    kind: 'image',
    imageSrc: finalSrc,
    imageAlt: caption,
    imageSize: 'full',
    textAlign: 'center',
    html: `<figure><img src="${finalSrc}" alt="${escapeHtmlText(caption)}" /></figure>`,
    text: caption,
    wordCount: 0,
  }
}

async function resolveHtmlAssetsMap(
  htmlDoc: Document,
  htmlDir: string,
  basePrefix: string,
  lookup: Map<string, JSZip.JSZipObject>,
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const mediaEls = Array.from(htmlDoc.querySelectorAll('img, audio, video, source'))
  for (const el of mediaEls) {
    const raw = el.getAttribute('src')
    if (!raw || map.has(raw)) continue
    if (/^data:(?:image|audio|video)\//i.test(raw) || /^https?:\/\//i.test(raw)) {
      map.set(raw, raw)
      continue
    }
    const candidateFromHtml = resolveRelativeZipPath(htmlDir, raw)
    const candidateFromBase = resolveRelativeZipPath(basePrefix, raw)
    const found = findZipEntry(lookup, candidateFromHtml, candidateFromBase)
    if (found) {
      map.set(raw, await entryToDataUri(found.entry, found.path))
    }
  }
  return map
}

function extractBlocksFromHtmlDocument(
  htmlText: string,
  resolvedMediaMap: Map<string, string>,
  fallbackHeading: string,
): ContentBlock[] {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html')
  doc.querySelectorAll('script, style, nav, footer, noscript').forEach((n) => n.remove())

  const root =
    (doc.querySelector('main, article, #main, #content, .iDevice_content, .node-content') as HTMLElement | null) ??
    doc.body
  // Only strip outer chrome <header> outside main content container
  if (root === doc.body) {
    doc.querySelectorAll('header').forEach((hdr) => {
      if (!hdr.querySelector('h1, h2')) hdr.remove()
    })
  }
  const blocks: ContentBlock[] = []

  const walk = (container: Element) => {
    for (const child of Array.from(container.children)) {
      const el = child as HTMLElement
      const tag = el.tagName.toLowerCase()

      if (tag === 'img' || tag === 'figure' || tag === 'audio' || tag === 'video') {
        const mediaBlock = parseMediaOrImageNode(el, resolvedMediaMap)
        if (mediaBlock) blocks.push(mediaBlock)
        continue
      }

      if (tag === 'table') {
        const tbl = parseTableBlock(el)
        if (tbl) blocks.push(tbl)
        continue
      }

      if (/^h[1-6]$/.test(tag)) {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (!text) continue
        const levelNum = Number(tag.slice(1))
        const level: 1 | 2 | 3 = levelNum <= 1 ? 1 : levelNum === 2 ? 2 : 3
        const cleanInner = sanitizeHtml(el.innerHTML)
        blocks.push({
          id: makeId('blk'),
          kind: 'heading',
          level,
          html: `<h${level === 1 ? 2 : level}>${cleanInner}</h${level === 1 ? 2 : level}>`,
          text,
          wordCount: countWords(text),
        })
        continue
      }

      if (tag === 'ul' || tag === 'ol') {
        const clean = sanitizeHtml(el.outerHTML)
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (!text) continue
        blocks.push({
          id: makeId('blk'),
          kind: 'list',
          html: clean,
          text,
          wordCount: countWords(text),
        })
        continue
      }

      if (tag === 'blockquote') {
        const clean = sanitizeHtml(el.outerHTML)
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (!text) continue
        blocks.push({
          id: makeId('blk'),
          kind: 'quote',
          html: clean,
          text,
          wordCount: countWords(text),
        })
        continue
      }

      if (tag === 'p') {
        const mediaChildren = Array.from(el.querySelectorAll('img, audio, video')) as HTMLElement[]
        for (const mediaChild of mediaChildren) {
          const mb = parseMediaOrImageNode(mediaChild, resolvedMediaMap)
          if (mb) blocks.push(mb)
        }
        const clone = el.cloneNode(true) as HTMLElement
        clone.querySelectorAll('img, audio, video').forEach((n) => n.remove())
        const text = (clone.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (!text) continue
        const clean = sanitizeHtml(clone.outerHTML)
        blocks.push({
          id: makeId('blk'),
          kind: 'paragraph',
          html: clean,
          text,
          wordCount: countWords(text),
        })
        continue
      }

      if (tag === 'pre' || tag === 'code' || tag === 'dl') {
        const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
        if (!text) continue
        blocks.push({
          id: makeId('blk'),
          kind: 'paragraph',
          html: sanitizeHtml(`<p>${el.innerHTML}</p>`),
          text,
          wordCount: countWords(text),
        })
        continue
      }

      if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main' || tag === 'header') {
        const hasBlockChildren = Array.from(el.children).some((c) =>
          /^(h[1-6]|p|ul|ol|table|blockquote|div|section|article|figure|img|audio|video)$/i.test(
            c.tagName,
          ),
        )
        if (hasBlockChildren) {
          walk(el)
        } else {
          const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
          if (text) {
            const clean = sanitizeHtml(`<p>${el.innerHTML}</p>`)
            blocks.push({
              id: makeId('blk'),
              kind: 'paragraph',
              html: clean,
              text,
              wordCount: countWords(text),
            })
          }
        }
      }
    }
  }

  if (root) walk(root)

  if (blocks.length === 0) {
    const bodyText = (doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim()
    blocks.push({
      id: makeId('blk'),
      kind: 'paragraph',
      html: `<p>${escapeHtmlText(bodyText || `Contenido importado de ${fallbackHeading}`)}</p>`,
      text: bodyText || `Contenido importado de ${fallbackHeading}`,
      wordCount: countWords(bodyText || fallbackHeading),
    })
  }

  return blocks
}

async function rehydrateSavedProject(
  rawProject: Partial<CourseProject>,
  basePrefix: string,
  lookup: Map<string, JSZip.JSZipObject>,
  fileName: string,
): Promise<CourseProject> {
  const assetCache = new Map<string, string>()

  const restoreSrc = async (src: string | undefined): Promise<string | undefined> => {
    if (!src) return src
    if (/^data:|^https?:\/\//i.test(src)) return src
    const normalized = normalizeZipPath(
      src.startsWith(basePrefix) ? src : `${basePrefix}${src}`,
    )
    const cached = assetCache.get(normalized)
    if (cached) return cached
    const found = findZipEntry(lookup, normalized, `${basePrefix}assets/${src}`, src)
    if (found) {
      const uri = await entryToDataUri(found.entry, found.path)
      assetCache.set(normalized, uri)
      return uri
    }
    return src
  }

  const restoreHtml = async (html: string): Promise<string> => {
    const matches = Array.from(html.matchAll(/src=(["'])(assets\/[^"']+)\1/gi))
    let next = html
    for (const m of matches) {
      const ref = m[2]
      const uri = await restoreSrc(ref)
      if (uri && uri !== ref) {
        next = next.split(ref).join(uri)
      }
    }
    return sanitizeHtml(next)
  }

  const rawSections = Array.isArray(rawProject.sections) ? rawProject.sections : []
  const sections: CourseSection[] = []

  for (const sec of rawSections) {
    const blocks: ContentBlock[] = []
    for (const blk of sec.blocks ?? []) {
      const restoredItems: InteractiveItem[] | undefined = blk.items
        ? await Promise.all(
            blk.items.map(async (item) => ({
              ...item,
              imageSrc: await restoreSrc(item.imageSrc),
            })),
          )
        : undefined
      const restoredImage = await restoreSrc(blk.imageSrc)
      const restoredMedia = await restoreSrc(blk.mediaSrc)
      blocks.push({
        ...blk,
        html: await restoreHtml(blk.html ?? ''),
        ...(restoredImage ? { imageSrc: restoredImage } : {}),
        ...(restoredMedia
          ? {
              mediaSrc: restoredMedia,
              mediaKind: blk.mediaKind ?? detectMediaKindFromSrc(restoredMedia),
            }
          : {}),
        ...(restoredItems ? { items: restoredItems } : {}),
      })
    }
    sections.push(
      recomputeSection({
        id: sec.id || makeId('sec'),
        title: sec.title || 'Sección',
        blocks,
        quiz: Array.isArray(sec.quiz) ? sec.quiz : [],
        wordCount: sec.wordCount ?? 0,
        estimatedMinutes: sec.estimatedMinutes ?? 1,
        autoReason: sec.autoReason ?? 'Importado de paquete SCORM',
      }),
    )
  }

  const settings = normalizeScormSettings(rawProject.settings ?? {})

  return {
    id: makeId('proj'),
    title: (rawProject.title || fileName.replace(/\.zip$/i, '')).trim() || 'Curso SCORM',
    sourceFileName: fileName,
    isSample: false,
    splitMode: rawProject.splitMode ?? 'smart',
    allBlocks: sections.flatMap((s) => s.blocks),
    sections:
      sections.length > 0
        ? sections
        : [
            recomputeSection({
              id: makeId('sec'),
              title: 'Sección 1',
              blocks: [],
              quiz: [],
              wordCount: 0,
              estimatedMinutes: 1,
            }),
          ],
    settings,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

export async function extractThemeCssFromZipFile(
  file: File,
): Promise<{ css: string; pickedFileNames: string[] }> {
  const { default: JSZipRuntime } = await import('jszip')
  const buf = await file.arrayBuffer()
  const zip = await JSZipRuntime.loadAsync(buf)
  const cssEntries: Array<{ name: string; entry: JSZip.JSZipObject; score: number }> = []

  for (const [rawName, entry] of Object.entries(zip.files)) {
    if (entry.dir || rawName.startsWith('__MACOSX/')) continue
    const lower = rawName.toLowerCase()
    if (!lower.endsWith('.css')) continue
    let score = 10
    if (/theme\.css$/i.test(lower)) score = 100
    else if (/content\.css$/i.test(lower)) score = 90
    else if (/styles?\.css$/i.test(lower)) score = 80
    else if (/nav\.css$/i.test(lower)) score = 5
    cssEntries.push({ name: rawName, entry, score })
  }

  if (cssEntries.length === 0) {
    throw new Error(
      `El archivo "${file.name}" no contiene ninguna hoja de estilos .css válida.`,
    )
  }

  cssEntries.sort((a, b) => b.score - a.score)
  const picked = cssEntries.slice(0, 2)
  const combinedParts: string[] = []
  for (const item of picked) {
    const raw = await item.entry.async('string')
    combinedParts.push(`/* Fuente: ${item.name} */\n${raw.trim()}`)
  }

  return {
    css: sanitizeCustomCss(combinedParts.join('\n\n')),
    pickedFileNames: picked.map((p) => p.name),
  }
}

export async function parseScormZipFile(file: File): Promise<ImportedScormResult> {
  if (!/\.zip$/i.test(file.name)) {
    throw new Error('Selecciona un paquete SCORM válido en formato .zip.')
  }

  const { default: JSZipRuntime } = await import('jszip')
  const buffer = await file.arrayBuffer()
  const zip = await JSZipRuntime.loadAsync(buffer)
  const lookup = buildEntryLookup(zip)
  const diagnostics: ScormImportDiagnostic[] = []

  const manifestEntries = Array.from(lookup.entries())
    .filter(([key]) => key === 'imsmanifest.xml' || key.endsWith('/imsmanifest.xml'))
    .map(([, entry]) => entry)
    .sort((a, b) => a.name.length - b.name.length)

  const manifestEntry = manifestEntries[0] ?? null
  const basePrefix = manifestEntry ? dirnameOf(normalizeZipPath(manifestEntry.name)) : ''

  if (!manifestEntry) {
    diagnostics.push({
      level: 'warning',
      message:
        'El .zip no contenía imsmanifest.xml en su raíz (Moodle lo rechazaría). Se ha recuperado el contenido HTML para regenerar un manifiesto SCORM válido al exportar.',
    })
  } else if (basePrefix) {
    diagnostics.push({
      level: 'warning',
      message: `El archivo imsmanifest.xml estaba dentro de una subcarpeta ("${basePrefix}"). Moodle exige imsmanifest.xml en la raíz del .zip; al exportar quedará corregido.`,
    })
  }

  // Fast lossless path if this ZIP includes project.json (from De Word a SCORM)
  const savedProjectEntry = findZipEntry(
    lookup,
    `${basePrefix}assets/project.json`,
    'assets/project.json',
  )
  if (savedProjectEntry) {
    try {
      const jsonText = await savedProjectEntry.entry.async('string')
      const parsed = JSON.parse(jsonText) as Partial<CourseProject>
      const project = await rehydrateSavedProject(parsed, basePrefix, lookup, file.name)
      diagnostics.push({
        level: 'info',
        message: 'Paquete SCORM reabierto con fidelidad completa (secciones, interactivos, estilos y evaluaciones).',
      })
      return { project, diagnostics }
    } catch {
      // Fall through to generic HTML/manifest parsing if project.json is corrupted
    }
  }

  // Generic manual / eXeLearning / third-party SCORM package parsing
  let detectedTitle = file.name.replace(/\.zip$/i, '').trim() || 'Curso SCORM importado'
  let detectedVersion: ScormVersion = '1.2'
  const pageRefs: Array<{ title: string; href: string }> = []
  const missingDeclaredFiles: string[] = []

  if (manifestEntry) {
    const manifestXml = await manifestEntry.async('string')
    let xmlDoc = new DOMParser().parseFromString(manifestXml, 'application/xml')
    const parseErr = xmlDoc.querySelector('parsererror')
    if (parseErr) {
      diagnostics.push({
        level: 'warning',
        message:
          'El XML de imsmanifest.xml presentaba errores de sintaxis o espacios de nombres; se recuperó la estructura para regenerarlo limpio al exportar.',
      })
      xmlDoc = new DOMParser().parseFromString(manifestXml, 'text/html')
    }

    const schemaText = xmlDoc.querySelector('schemaversion')?.textContent ?? manifestXml
    if (/2004|adlcp_v1p3|scormType=/i.test(schemaText)) {
      detectedVersion = '2004'
    }

    const orgTitle = xmlDoc.querySelector('organization > title')?.textContent?.trim()
    if (orgTitle) detectedTitle = orgTitle

    const resourceMap = new Map<string, string>()
    for (const res of Array.from(xmlDoc.getElementsByTagName('*'))) {
      if (res.localName.toLowerCase() !== 'resource') continue
      const resId = res.getAttribute('identifier')
      const resHref = res.getAttribute('href')
      if (resId && resHref) {
        resourceMap.set(resId, resHref)
      }
    }

    for (const fileTag of Array.from(xmlDoc.getElementsByTagName('*'))) {
      if (fileTag.localName.toLowerCase() !== 'file') continue
      const href = fileTag.getAttribute('href')
      if (href && !findZipEntry(lookup, `${basePrefix}${href}`, href)) {
        missingDeclaredFiles.push(href)
      }
    }

    for (const item of Array.from(xmlDoc.getElementsByTagName('*'))) {
      if (item.localName.toLowerCase() !== 'item') continue
      const idRef = item.getAttribute('identifierref')
      const href = idRef ? resourceMap.get(idRef) : undefined
      if (!href || !/\.html?$/i.test(href.split('#')[0])) continue
      const titleEl = Array.from(item.children).find(
        (c) => c.localName.toLowerCase() === 'title',
      )
      const itemTitle = titleEl?.textContent?.trim() || href
      pageRefs.push({ title: itemTitle, href: href.split('#')[0] })
    }

    if (pageRefs.length === 0) {
      for (const href of resourceMap.values()) {
        if (/\.html?$/i.test(href.split('#')[0])) {
          pageRefs.push({ title: detectedTitle, href: href.split('#')[0] })
        }
      }
    }
  }

  if (missingDeclaredFiles.length > 0) {
    diagnostics.push({
      level: 'warning',
      message: `El manifiesto declaraba ${missingDeclaredFiles.length} archivo(s) inexistente(s) en el .zip (${missingDeclaredFiles.slice(0, 3).join(', ')}).`,
    })
  }

  // Fallback to HTML files inside ZIP if manifest had none
  if (pageRefs.length === 0) {
    const htmlEntries = Array.from(lookup.values())
      .filter((entry) => /\.html?$/i.test(entry.name))
      .sort((a, b) => {
        const aIdx = /(^|\/)index\.html?$/i.test(a.name) ? 0 : 1
        const bIdx = /(^|\/)index\.html?$/i.test(b.name) ? 0 : 1
        if (aIdx !== bIdx) return aIdx - bIdx
        return a.name.localeCompare(b.name)
      })
    for (const entry of htmlEntries.slice(0, 40)) {
      pageRefs.push({
        title: entry.name.split('/').pop()?.replace(/\.html?$/i, '') || 'Sección',
        href: entry.name,
      })
    }
  }

  if (pageRefs.length === 0) {
    throw new Error(
      `No se encontró contenido HTML ni imsmanifest.xml válido dentro de "${file.name}".`,
    )
  }

  const sections: CourseSection[] = []
  const collectedCssRefs = new Set<string>()
  const visitedPaths = new Set<string>()

  for (let i = 0; i < pageRefs.length; i++) {
    const ref = pageRefs[i]
    const found = findZipEntry(lookup, `${basePrefix}${ref.href}`, ref.href)
    if (!found || visitedPaths.has(found.path)) continue
    visitedPaths.add(found.path)

    const htmlText = await found.entry.async('string')
    const htmlDoc = new DOMParser().parseFromString(htmlText, 'text/html')
    const htmlDir = dirnameOf(found.path)

    for (const linkEl of Array.from(htmlDoc.querySelectorAll('link[rel="stylesheet"]'))) {
      const cssHref = linkEl.getAttribute('href')
      if (cssHref && !/^https?:\/\//i.test(cssHref)) {
        const resolvedCss = resolveRelativeZipPath(htmlDir, cssHref)
        if (resolvedCss) collectedCssRefs.add(resolvedCss)
      }
    }

    const mediaMap = await resolveHtmlAssetsMap(htmlDoc, htmlDir, basePrefix, lookup)
    const docHeading =
      htmlDoc.querySelector('h1, h2')?.textContent?.trim() ||
      htmlDoc.querySelector('title')?.textContent?.trim() ||
      ref.title
    const blocks = extractBlocksFromHtmlDocument(htmlText, mediaMap, docHeading)

    sections.push(
      recomputeSection({
        id: makeId('sec'),
        title: ref.title === detectedTitle && i === 0 ? docHeading || ref.title : ref.title,
        blocks,
        quiz: [],
        wordCount: 0,
        estimatedMinutes: 1,
        autoReason: `Importado de ${found.path}`,
      }),
    )
  }

  if (sections.length === 0) {
    throw new Error(`No se pudieron leer páginas HTML válidas dentro de "${file.name}".`)
  }

  // Extract theme CSS cleanly if found
  let extractedCss = ''
  let extractedCssName: string | undefined
  for (const cssPath of collectedCssRefs) {
    if (/styles\.css$/i.test(cssPath)) continue
    const foundCss = findZipEntry(lookup, cssPath)
    if (foundCss) {
      const raw = await foundCss.entry.async('string')
      const cleaned = sanitizeCustomCss(raw)
      if (cleaned.trim()) {
        extractedCss += (extractedCss ? '\n\n' : '') + cleaned
        if (!extractedCssName) extractedCssName = foundCss.path.split('/').pop()
      }
    }
  }

  const baseSettings = normalizeScormSettings({})
  const settings = {
    ...baseSettings,
    version: detectedVersion,
    completionRule: 'reading' as const,
    ...(extractedCss
      ? {
          themePreset: 'custom' as const,
          customCss: extractedCss,
          customCssName: extractedCssName ?? 'estilos-importados.css',
        }
      : {}),
  }

  diagnostics.push({
    level: 'info',
    message: `Se importaron ${sections.length} ${sections.length === 1 ? 'pantalla HTML' : 'pantallas HTML'} desde "${file.name}" (${detectedVersion === '1.2' ? 'SCORM 1.2' : 'SCORM 2004'}).`,
  })

  return {
    project: {
      id: makeId('proj'),
      title: detectedTitle,
      sourceFileName: file.name,
      isSample: false,
      splitMode: 'smart',
      allBlocks: sections.flatMap((s) => s.blocks),
      sections,
      settings,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
    diagnostics,
  }
}
