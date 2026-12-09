import { countWords, recomputeSection, sanitizeHtml } from './docxAnalyzer'
import { buildInteractiveHtml } from './interactiveConverter'
import type { ContentBlock, CourseSection } from '../types/course'

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function countInString(haystack: string, needle: string): number {
  if (!needle || !haystack) return 0
  const matches = haystack.match(new RegExp(escapeRegExp(needle), 'gi'))
  return matches ? matches.length : 0
}

function replaceTextOnlyInHtml(
  html: string,
  needle: string,
  replacement: string,
): { html: string; count: number; plainText: string } {
  if (!html || !needle) return { html, count: 0, plainText: '' }
  const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html')
  const re = new RegExp(escapeRegExp(needle), 'gi')
  let count = 0

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const val = node.nodeValue ?? ''
    if (re.test(val)) {
      re.lastIndex = 0
      node.nodeValue = val.replace(re, (m) => {
        count++
        // Preserve leading uppercase when replacement starts lowercase and match was capitalized
        if (
          m[0] === m[0].toUpperCase() &&
          m[0] !== m[0].toLowerCase() &&
          replacement.length > 0 &&
          replacement[0] === replacement[0].toLowerCase()
        ) {
          return replacement[0].toUpperCase() + replacement.slice(1)
        }
        return replacement
      })
    }
    node = walker.nextNode()
  }

  const nextHtml = sanitizeHtml(doc.body.innerHTML)
  const plainText = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
  return { html: nextHtml, count, plainText }
}

export interface CourseMatchSummary {
  totalMatches: number
  matchedSectionIds: string[]
}

export function countCourseMatches(
  sections: CourseSection[],
  rawQuery: string,
): CourseMatchSummary {
  const query = rawQuery.trim()
  if (!query) return { totalMatches: 0, matchedSectionIds: [] }

  let totalMatches = 0
  const matchedSectionIds: string[] = []

  for (const sec of sections) {
    let secCount = countInString(sec.title, query)
    for (const blk of sec.blocks) {
      secCount += countInString(blk.text, query)
      if (blk.items) {
        for (const item of blk.items) {
          secCount += countInString(item.title, query)
          secCount += countInString(item.body, query)
          if (item.badge) secCount += countInString(item.badge, query)
        }
      }
      if (blk.mediaTitle) secCount += countInString(blk.mediaTitle, query)
      if (blk.mediaCaption) secCount += countInString(blk.mediaCaption, query)
      if (blk.imageAlt && blk.imageAlt !== 'Imagen del documento') {
        secCount += countInString(blk.imageAlt, query)
      }
    }
    for (const q of sec.quiz) {
      secCount += countInString(q.prompt, query)
      if (q.explanation) secCount += countInString(q.explanation, query)
      for (const opt of q.options) secCount += countInString(opt.text, query)
      if (q.pairs) {
        for (const pair of q.pairs) {
          secCount += countInString(pair.left, query)
          secCount += countInString(pair.right, query)
        }
      }
    }
    if (secCount > 0) {
      totalMatches += secCount
      matchedSectionIds.push(sec.id)
    }
  }

  return { totalMatches, matchedSectionIds }
}

export function replaceAllInCourse(
  sections: CourseSection[],
  rawQuery: string,
  replacement: string,
): { nextSections: CourseSection[]; replacedCount: number; firstMatchedSectionId: string | null } {
  const query = rawQuery.trim()
  if (!query) {
    return { nextSections: sections, replacedCount: 0, firstMatchedSectionId: null }
  }

  const re = new RegExp(escapeRegExp(query), 'gi')
  let replacedCount = 0
  let firstMatchedSectionId: string | null = null

  const replacePlain = (val: string): string => {
    if (!val) return val
    return val.replace(re, () => {
      replacedCount++
      return replacement
    })
  }

  const nextSections = sections.map((sec) => {
    const beforeCount = replacedCount
    const nextTitle = replacePlain(sec.title)

    const nextBlocks: ContentBlock[] = sec.blocks.map((blk) => {
      if (blk.items && blk.items.length > 0) {
        const nextItems = blk.items.map((item) => ({
          ...item,
          title: replacePlain(item.title),
          body: replacePlain(item.body),
          ...(item.badge ? { badge: replacePlain(item.badge) } : {}),
        }))
        const nextHtml = buildInteractiveHtml(blk.kind, nextItems)
        const nextText = nextItems.map((i) => `${i.title} ${i.body}`).join(' ')
        return {
          ...blk,
          items: nextItems,
          html: nextHtml,
          text: nextText,
          wordCount: countWords(nextText),
        }
      }

      if (blk.kind === 'image') {
        const nextAlt =
          blk.imageAlt && blk.imageAlt !== 'Imagen del documento'
            ? replacePlain(blk.imageAlt)
            : blk.imageAlt
        return { ...blk, imageAlt: nextAlt, text: nextAlt ?? '' }
      }

      if (blk.kind === 'media') {
        return {
          ...blk,
          ...(blk.mediaTitle ? { mediaTitle: replacePlain(blk.mediaTitle) } : {}),
          ...(blk.mediaCaption ? { mediaCaption: replacePlain(blk.mediaCaption) } : {}),
        }
      }

      const replaced = replaceTextOnlyInHtml(blk.html, query, replacement)
      if (replaced.count > 0) {
        replacedCount += replaced.count
        return {
          ...blk,
          html: replaced.html,
          text: replaced.plainText,
          wordCount: countWords(replaced.plainText),
        }
      }
      return blk
    })

    const nextQuiz = sec.quiz.map((q) => ({
      ...q,
      prompt: replacePlain(q.prompt),
      ...(q.explanation ? { explanation: replacePlain(q.explanation) } : {}),
      options: q.options.map((opt) => ({
        ...opt,
        text: replacePlain(opt.text),
      })),
      ...(q.pairs
        ? {
            pairs: q.pairs.map((p) => ({
              ...p,
              left: replacePlain(p.left),
              right: replacePlain(p.right),
            })),
          }
        : {}),
    }))

    if (replacedCount > beforeCount) {
      if (!firstMatchedSectionId) firstMatchedSectionId = sec.id
      return recomputeSection({
        ...sec,
        title: nextTitle,
        blocks: nextBlocks,
        quiz: nextQuiz,
      })
    }
    return sec
  })

  return { nextSections, replacedCount, firstMatchedSectionId }
}
