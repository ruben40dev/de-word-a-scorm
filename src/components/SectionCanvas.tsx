import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronsUpDown,
  FileAudio,
  GalleryHorizontalEnd,
  HelpCircle,
  Image as ImageIcon,
  Layers2,
  ListOrdered,
  Merge,
  Palette,
  PanelTop,
  Play,
  Plus,
  Sparkles,
  Square,
  Table2,
  Trash2,
  X,
} from 'lucide-react'
import { makeId, sanitizeHtml } from '../lib/docxAnalyzer'
import {
  isInteractiveBlockKind,
  type InteractiveTargetKind,
} from '../lib/interactiveConverter'
import { getScormThemePreset, sanitizeCustomCss } from '../lib/scormThemes'
import { DocumentRibbon, type DocumentInsertKind } from './DocumentRibbon'
import { FindReplaceBar } from './FindReplaceBar'
import {
  applyInlineFontSizePx,
  clearInlineRangeStyle,
  extractInnerContent,
} from '../lib/proseFormatting'
import { FloatingFormatToolbar } from './FloatingFormatToolbar'
import { InteractiveBlockCard } from './InteractiveBlockCard'
import {
  ProseFlowEditor,
  type ProseCaretContext,
} from './ProseFlowEditor'
import { QuizEditor } from './QuizEditor'
import { TableBlockEditor } from './TableBlockEditor'
import { ThemeStylePicker } from './ThemeStylePicker'
import type {
  BlockKind,
  ContentBlock,
  CourseSection,
  ImageSizePreset,
  QuizQuestion,
  ScormSettings,
  SplitMode,
  TextAlign,
} from '../types/course'

export type ResourceCreateKind =
  | 'paragraph'
  | 'heading'
  | 'table'
  | 'image'
  | InteractiveTargetKind
  | 'media'
  | 'callout'
  | 'quiz'

interface SectionCanvasProps {
  projectId: string
  section: CourseSection
  sectionIndex: number
  totalSections: number
  splitMode: SplitMode
  settings: ScormSettings
  appTheme: 'light' | 'dark'
  onChangeSplitMode: (mode: SplitMode) => void
  onUpdateSettings: (patch: Partial<ScormSettings>) => void
  onOpenSimulator: () => void
  onUpdateTitle: (title: string) => void
  onSyncSectionBlocks: (nextBlocks: ContentBlock[], undoLabel?: string) => void
  onPatchBlock: (
    blockId: string,
    patch: Partial<ContentBlock>,
    undoLabel?: string,
  ) => void
  onMoveBlock: (blockId: string, direction: -1 | 1) => void
  onDuplicateBlock: (blockId: string) => void
  onReplaceBlock: (blockId: string, nextBlock: ContentBlock, undoLabel?: string) => void
  onCaptureUndoSnapshot: () => void
  onCommitUndoSnapshot: (label: string) => void
  onConvertBlock: (
    blockId: string,
    targetKind:
      | InteractiveTargetKind
      | 'callout'
      | 'paragraph'
      | 'heading'
      | 'quote',
  ) => void
  onRevertInteractiveBlock: (blockId: string) => void
  onConvertMultipleBlocks: (
    blockIds: string[],
    targetKind: InteractiveTargetKind,
  ) => void
  onDeleteBlock: (blockId: string) => void
  onAddResource: (kind: ResourceCreateKind) => void
  onSplitAtBlock: (blockIndex: number) => void
  onMergeWithPrevious: () => void
  onUpdateQuiz: (quiz: QuizQuestion[]) => void
  onDeleteQuizQuestion: (questionId: string) => void
  sectionsForSearch?: CourseSection[]
  canUndo?: boolean
  canRedo?: boolean
  onUndo?: () => void
  onRedo?: () => void
  onJumpSection?: (sectionId: string) => void
  onReplaceAllInCourse?: (find: string, replaceWith: string) => void
}

const SPLIT_MODES: Array<{ id: SplitMode; label: string; hint: string }> = [
  { id: 'smart', label: 'Inteligente', hint: 'Títulos + negritas + límite de lectura' },
  { id: 'h1', label: 'Título 1', hint: 'Solo cortes en Título 1 o saltos de página' },
  { id: 'h1-h2', label: 'Títulos 1 y 2', hint: 'Corta en cada Título 1 y Título 2' },
]

const RESOURCE_MENU_ITEMS: Array<{
  kind: ResourceCreateKind
  label: string
  hint: string
  icon: React.ReactNode
  accent: 'word' | 'moodle' | 'neutral'
}> = [
  {
    kind: 'paragraph',
    label: 'Párrafo',
    hint: 'Texto editable continuo',
    icon: <AlignLeft className="w-4 h-4" />,
    accent: 'neutral',
  },
  {
    kind: 'carousel',
    label: 'Carrusel',
    hint: 'Diapositivas con imagen',
    icon: <GalleryHorizontalEnd className="w-4 h-4" />,
    accent: 'word',
  },
  {
    kind: 'accordion',
    label: 'Acordeón',
    hint: 'Apartados desplegables',
    icon: <ChevronsUpDown className="w-4 h-4" />,
    accent: 'word',
  },
  {
    kind: 'tabs',
    label: 'Pestañas',
    hint: 'Vistas por pestaña',
    icon: <PanelTop className="w-4 h-4" />,
    accent: 'word',
  },
  {
    kind: 'flashcards',
    label: 'Flashcards',
    hint: 'Tarjetas frente / reverso',
    icon: <Layers2 className="w-4 h-4" />,
    accent: 'moodle',
  },
  {
    kind: 'timeline',
    label: 'Línea de tiempo',
    hint: 'Pasos secuenciales',
    icon: <ListOrdered className="w-4 h-4" />,
    accent: 'moodle',
  },
  {
    kind: 'table',
    label: 'Tabla',
    hint: 'Celdas editables directas',
    icon: <Table2 className="w-4 h-4" />,
    accent: 'word',
  },
  {
    kind: 'media',
    label: 'Audio / Vídeo / Imagen',
    hint: 'Archivo multimedia local',
    icon: <FileAudio className="w-4 h-4" />,
    accent: 'word',
  },
  {
    kind: 'quiz',
    label: 'Quiz / Evaluación',
    hint: 'Test, V/F o emparejar',
    icon: <HelpCircle className="w-4 h-4" />,
    accent: 'moodle',
  },
]

const INTERACTIVE_TARGETS = RESOURCE_MENU_ITEMS.filter(
  (item): item is (typeof RESOURCE_MENU_ITEMS)[number] & { kind: InteractiveTargetKind } =>
    item.kind !== 'quiz' && isInteractiveBlockKind(item.kind),
)

const PROSE_BLOCK_KINDS = new Set<BlockKind>([
  'heading',
  'paragraph',
  'list',
  'quote',
  'callout',
])

const SAFE_CSS_VAL_RE = /^[#a-zA-Z0-9(),.%+\s/"'_-]{1,120}$/

function extractCustomCssVars(rawCss: string): Record<string, string> {
  const cleaned = sanitizeCustomCss(rawCss)
  if (!cleaned) return {}
  const vars: Record<string, string> = {}
  const varPattern = /(--[a-zA-Z0-9-]+)\s*:\s*([^;}{]+?)\s*(?:;|\})/g
  let match: RegExpExecArray | null
  while ((match = varPattern.exec(cleaned)) !== null) {
    const key = match[1].trim()
    const val = match[2].trim()
    if (
      SAFE_CSS_VAL_RE.test(val) &&
      !/url\s*\(/i.test(val) &&
      !/expression/i.test(val)
    ) {
      vars[key] = val
    }
  }
  return vars
}

interface PaperPreviewTheme {
  cssVars: CSSProperties
  headingFont?: string
  bodyFont?: string
  radiusClass: string
  topStripeColor?: string
  proseMaxWidth?: string
  activeLabel: string
  dotPrimary: string
  dotSecondary: string
}

function resolvePaperPreviewTheme(
  settings: ScormSettings,
  appTheme: 'light' | 'dark',
): PaperPreviewTheme {
  const preset = getScormThemePreset(settings.themePreset)
  const customVars =
    settings.customCss.trim().length > 0
      ? extractCustomCssVars(settings.customCss)
      : {}

  let vars: Record<string, string> = {}
  let headingFont: string | undefined
  let bodyFont: string | undefined
  let radiusClass = 'rounded-[28px]'
  let topStripeColor: string | undefined
  let proseMaxWidth: string | undefined

  if (settings.themePreset === 'moodle-boost') {
    radiusClass = 'rounded-[14px]'
    topStripeColor = '#F98012'
    headingFont = preset.preview.headingFont
    vars = {
      '--surface-card': '#FFFFFF',
      '--surface-base': '#F8F9FA',
      '--surface-sunken': '#F2F4F7',
      '--ink': '#1D2125',
      '--ink-muted': '#495057',
      '--ink-subtle': '#5C636A',
      '--border-hairline': '#DEE2E6',
      '--word': '#0F6CBF',
      '--word-strong': '#0B5394',
      '--word-btn': '#0F6CBF',
      '--word-btn-hover': '#0B5394',
      '--word-soft': '#E7F1FA',
      '--moodle': '#F98012',
      '--moodle-strong': '#9A4600',
      '--moodle-soft': '#FFF2E5',
      '--success': '#2A7D2E',
      '--success-soft': '#E9F6EA',
      '--danger': '#CA3120',
      '--danger-soft': '#FBE9E7',
    }
  } else if (settings.themePreset === 'editorial-academic') {
    radiusClass = 'rounded-[16px]'
    headingFont = preset.preview.headingFont
    bodyFont = preset.preview.headingFont
    proseMaxWidth = '66ch'
    vars = {
      '--surface-card': '#FFFDF9',
      '--surface-base': '#FAF8F4',
      '--surface-sunken': '#F2EEE6',
      '--ink': '#1C1917',
      '--ink-muted': '#44403C',
      '--ink-subtle': '#57534E',
      '--border-hairline': '#E5DEC9',
      '--word': '#7C2D12',
      '--word-strong': '#6D260E',
      '--word-btn': '#7C2D12',
      '--word-btn-hover': '#5E200B',
      '--word-soft': '#F5EBE3',
      '--moodle': '#1E40AF',
      '--moodle-strong': '#1E3A8A',
      '--moodle-soft': '#EEF2F9',
      '--success': '#166534',
      '--success-soft': '#E9F3EC',
      '--danger': '#991B1B',
      '--danger-soft': '#FBE9E9',
    }
  } else if (settings.themePreset === 'dark-tech') {
    radiusClass = 'rounded-[20px]'
    headingFont = preset.preview.headingFont
    vars = {
      '--surface-card': '#111318',
      '--surface-base': '#0B0D12',
      '--surface-sunken': '#1A1E26',
      '--ink': '#F1F5F9',
      '--ink-muted': '#CBD5E1',
      '--ink-subtle': '#94A3B8',
      '--border-hairline': '#272D3A',
      '--word': '#7DD3FC',
      '--word-strong': '#7DD3FC',
      '--word-btn': '#0369A1',
      '--word-btn-hover': '#0284C7',
      '--word-soft': 'rgba(56, 189, 248, 0.16)',
      '--moodle': '#60A5FA',
      '--moodle-strong': '#93C5FD',
      '--moodle-soft': 'rgba(96, 165, 250, 0.16)',
      '--success': '#34D399',
      '--success-soft': 'rgba(16, 185, 129, 0.16)',
      '--danger': '#F87171',
      '--danger-soft': 'rgba(239, 68, 68, 0.16)',
    }
  } else if (appTheme === 'light') {
    vars = {
      '--surface-card': '#FFFFFF',
      '--surface-base': '#F8FAFD',
      '--surface-sunken': '#F0F4F9',
      '--ink': '#1F1F1F',
      '--ink-muted': '#444746',
      '--ink-subtle': '#5F6368',
      '--border-hairline': '#E1E3E1',
    }
  }

  if (customVars['--surface']) vars['--surface-card'] = customVars['--surface']
  if (customVars['--bg']) vars['--surface-base'] = customVars['--bg']
  if (customVars['--surface-soft']) vars['--surface-sunken'] = customVars['--surface-soft']
  if (customVars['--ink']) vars['--ink'] = customVars['--ink']
  if (customVars['--muted']) vars['--ink-muted'] = customVars['--muted']
  if (customVars['--border']) vars['--border-hairline'] = customVars['--border']
  if (customVars['--primary']) {
    vars['--word'] = customVars['--primary']
    vars['--word-strong'] = customVars['--primary']
  }
  if (customVars['--primary-soft']) vars['--word-soft'] = customVars['--primary-soft']
  if (customVars['--secondary']) {
    vars['--moodle'] = customVars['--secondary']
    vars['--moodle-strong'] = customVars['--secondary']
  }
  if (customVars['--secondary-soft']) vars['--moodle-soft'] = customVars['--secondary-soft']
  if (customVars['--font-heading']) headingFont = customVars['--font-heading']
  if (customVars['--font-body']) bodyFont = customVars['--font-body']

  const isCustom = settings.themePreset === 'custom'
  return {
    cssVars: vars as CSSProperties,
    headingFont,
    bodyFont,
    radiusClass,
    topStripeColor,
    proseMaxWidth,
    activeLabel: isCustom
      ? settings.customCssName
        ? settings.customCssName
        : 'CSS propio'
      : preset.name,
    dotPrimary: customVars['--primary'] ?? preset.preview.primary,
    dotSecondary: customVars['--secondary'] ?? preset.preview.secondary,
  }
}

type SectionSegment =
  | { kind: 'prose'; runKey: string; startIdx: number; endIdx: number; blocks: ContentBlock[] }
  | { kind: 'widget'; idx: number; block: ContentBlock }

function partitionSectionSegments(blocks: ContentBlock[]): SectionSegment[] {
  const segments: SectionSegment[] = []
  let i = 0
  while (i < blocks.length) {
    if (PROSE_BLOCK_KINDS.has(blocks[i].kind)) {
      const start = i
      while (i < blocks.length && PROSE_BLOCK_KINDS.has(blocks[i].kind)) {
        i++
      }
      const runBlocks = blocks.slice(start, i)
      segments.push({
        kind: 'prose',
        runKey: runBlocks[0].id,
        startIdx: start,
        endIdx: i,
        blocks: runBlocks,
      })
    } else {
      segments.push({
        kind: 'widget',
        idx: i,
        block: blocks[i],
      })
      i++
    }
  }
  return segments
}

export function SectionCanvas({
  projectId,
  section,
  sectionIndex,
  totalSections,
  splitMode,
  settings,
  appTheme,
  onChangeSplitMode,
  onUpdateSettings,
  onOpenSimulator,
  onUpdateTitle,
  onSyncSectionBlocks,
  onPatchBlock,
  onMoveBlock,
  onDuplicateBlock,
  onReplaceBlock,
  onCaptureUndoSnapshot,
  onCommitUndoSnapshot,
  onConvertBlock,
  onRevertInteractiveBlock,
  onConvertMultipleBlocks,
  onDeleteBlock,
  onAddResource,
  onSplitAtBlock,
  onMergeWithPrevious,
  onUpdateQuiz,
  onDeleteQuizQuestion,
  sectionsForSearch,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onJumpSection,
  onReplaceAllInCourse,
}: SectionCanvasProps) {
  const [styleDrawerOpen, setStyleDrawerOpen] = useState(false)
  const [resourceMenuOpen, setResourceMenuOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [selectionState, setSelectionState] = useState<{
    sectionId: string
    mode: boolean
    ids: string[]
  }>({ sectionId: section.id, mode: false, ids: [] })
  const [caretState, setCaretState] = useState<{
    sectionId: string
    ctx: ProseCaretContext | null
  }>({ sectionId: section.id, ctx: null })

  const caretCtx = caretState.sectionId === section.id ? caretState.ctx : null

  const paperRef = useRef<HTMLElement>(null)
  const titleAreaRef = useRef<HTMLTextAreaElement>(null)
  const imageUploadInputRef = useRef<HTMLInputElement>(null)
  const pendingImageBlockIdRef = useRef<string | null>(null)
  const latestBlocksRef = useRef<ContentBlock[]>(section.blocks)

  useEffect(() => {
    latestBlocksRef.current = section.blocks
  }, [section.blocks])

  useEffect(() => {
    const el = titleAreaRef.current
    if (!el) return
    let rafId = 0
    const syncHeight = () => {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
    syncHeight()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(syncHeight)
    })
    ro.observe(el.parentElement ?? el)
    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
    }
  }, [section.id, section.title])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setFindOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const selectionMode =
    selectionState.sectionId === section.id ? selectionState.mode : false
  const validBlockIds = useMemo(
    () => new Set(section.blocks.map((b) => b.id)),
    [section.blocks],
  )
  const selectedIds = useMemo(() => {
    if (selectionState.sectionId !== section.id) return []
    return selectionState.ids.filter((id) => validBlockIds.has(id))
  }, [selectionState, section.id, validBlockIds])

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const paperTheme = useMemo(
    () => resolvePaperPreviewTheme(settings, appTheme),
    [settings, appTheme],
  )

  const segments = useMemo(
    () => partitionSectionSegments(section.blocks),
    [section.blocks],
  )

  const toggleSelectionMode = () => {
    setSelectionState((prev) => {
      const sameSection = prev.sectionId === section.id
      const nextMode = sameSection ? !prev.mode : true
      return {
        sectionId: section.id,
        mode: nextMode,
        ids: nextMode && sameSection ? prev.ids : [],
      }
    })
  }

  const toggleBlockSelected = (blockId: string) => {
    setSelectionState((prev) => {
      const baseIds =
        prev.sectionId === section.id
          ? prev.ids.filter((id) => validBlockIds.has(id))
          : []
      const exists = baseIds.includes(blockId)
      const nextIds = exists
        ? baseIds.filter((id) => id !== blockId)
        : [...baseIds, blockId]
      return {
        sectionId: section.id,
        mode: true,
        ids: nextIds,
      }
    })
  }

  const selectAllBlocks = () => {
    setSelectionState({
      sectionId: section.id,
      mode: true,
      ids: section.blocks.map((b) => b.id),
    })
  }

  const clearSelection = () => {
    setSelectionState({
      sectionId: section.id,
      mode: false,
      ids: [],
    })
  }

  const handleMultiConvert = (targetKind: InteractiveTargetKind) => {
    if (selectedIds.length < 2) return
    onConvertMultipleBlocks(selectedIds, targetKind)
    clearSelection()
  }

  const syncEditorDomMutation = (editorEl: HTMLElement) => {
    editorEl.dispatchEvent(new Event('input', { bubbles: true }))
  }

  const getActiveEditableTarget = (): {
    el: HTMLElement | null
    inTable: boolean
  } => {
    const active = document.activeElement
    if (active instanceof HTMLElement && paperRef.current?.contains(active)) {
      const tblWrap = active.closest('[data-table-editable="true"]')
      if (tblWrap instanceof HTMLElement) {
        return { el: active, inTable: true }
      }
      const prose = active.closest('[data-word-editable="true"]')
      if (prose instanceof HTMLElement) {
        return { el: prose, inTable: false }
      }
    }
    if (caretCtx?.editorEl && document.contains(caretCtx.editorEl)) {
      return { el: caretCtx.editorEl, inTable: false }
    }
    const first = paperRef.current?.querySelector(
      '[data-word-editable="true"]:not([data-table-editable="true"])',
    )
    return {
      el: first instanceof HTMLDivElement ? first : null,
      inTable: false,
    }
  }

  const handleRibbonExecInline = (cmd: string, value?: string) => {
    const { el, inTable } = getActiveEditableTarget()
    if (!el) return
    el.focus({ preventScroll: true })
    if (value === 'inherit' && cmd === 'foreColor') {
      clearInlineRangeStyle(el, 'color')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    if (value === 'transparent' && cmd === 'hiliteColor') {
      clearInlineRangeStyle(el, 'backgroundColor')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    try {
      document.execCommand('styleWithCSS', false, 'true')
    } catch {
      // ignore
    }
    document.execCommand(cmd, false, value)
    if (inTable) {
      el.dispatchEvent(new Event('input', { bubbles: true }))
    } else {
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
  }

  const handleRibbonFontSizePx = (px: number) => {
    const { el } = getActiveEditableTarget()
    const sel = window.getSelection()
    if (el && sel && !sel.isCollapsed && el.contains(sel.anchorNode)) {
      if (applyInlineFontSizePx(el, px)) {
        el.dispatchEvent(new Event('input', { bubbles: true }))
        return
      }
    }
    const targetBlockId =
      caretCtx?.blockId ??
      section.blocks.find((b) => PROSE_BLOCK_KINDS.has(b.kind))?.id
    if (!targetBlockId) return
    const target = section.blocks.find((b) => b.id === targetBlockId)
    if (!target || !PROSE_BLOCK_KINDS.has(target.kind)) return
    const inner = extractInnerContent(target)
    const wrapped = sanitizeHtml(
      target.kind === 'heading'
        ? `<h${target.level === 3 ? 3 : 2}><span style="font-size: ${px}px">${inner}</span></h${target.level === 3 ? 3 : 2}>`
        : target.kind === 'quote'
          ? `<blockquote><span style="font-size: ${px}px">${inner}</span></blockquote>`
          : target.kind === 'list'
            ? target.html
            : `<p><span style="font-size: ${px}px">${inner}</span></p>`,
    )
    onPatchBlock(
      targetBlockId,
      {
        html: wrapped,
        fontSize: px <= 14 ? 'sm' : px >= 22 ? 'xl' : px >= 18 ? 'lg' : 'base',
      },
      `Tamaño de letra ${px}px`,
    )
  }

  const handleRibbonBlockType = (
    style: 'paragraph' | 'h2' | 'h3' | 'quote' | 'callout',
  ) => {
    const targetId =
      caretCtx?.blockId ??
      section.blocks.find((b) => PROSE_BLOCK_KINDS.has(b.kind))?.id
    if (!targetId) return
    const block = section.blocks.find((b) => b.id === targetId)
    if (!block || !PROSE_BLOCK_KINDS.has(block.kind)) return
    const inner = extractInnerContent(block)
    if (style === 'h2') {
      onPatchBlock(targetId, {
        kind: 'heading',
        level: 2,
        calloutVariant: undefined,
        html: sanitizeHtml(`<h2>${inner}</h2>`),
      })
    } else if (style === 'h3') {
      onPatchBlock(targetId, {
        kind: 'heading',
        level: 3,
        calloutVariant: undefined,
        html: sanitizeHtml(`<h3>${inner}</h3>`),
      })
    } else if (style === 'quote') {
      onConvertBlock(targetId, 'quote')
    } else if (style === 'callout') {
      onConvertBlock(targetId, 'callout')
    } else {
      onConvertBlock(targetId, 'paragraph')
    }
  }

  const handleRibbonAlign = (align: TextAlign) => {
    const targetIds =
      caretCtx?.touchedBlockIds && caretCtx.touchedBlockIds.length > 0
        ? caretCtx.touchedBlockIds
        : caretCtx?.blockId
          ? [caretCtx.blockId]
          : section.blocks.find((b) => PROSE_BLOCK_KINDS.has(b.kind))
            ? [section.blocks.find((b) => PROSE_BLOCK_KINDS.has(b.kind))!.id]
            : []
    if (targetIds.length === 0) return
    const idSet = new Set(targetIds)
    const next = latestBlocksRef.current.map((b) =>
      idSet.has(b.id) ? { ...b, textAlign: align } : b,
    )
    latestBlocksRef.current = next
    onSyncSectionBlocks(next)
  }

  const handleChangeTableAlign = (tableEl: HTMLElement, align: TextAlign) => {
    const tables = Array.from(
      paperRef.current?.querySelectorAll('[data-table-editable="true"]') ?? [],
    )
    const tableIdx = tables.indexOf(tableEl)
    const tableBlocks = latestBlocksRef.current.filter((b) => b.kind === 'table')
    const matched = tableBlocks[tableIdx]
    if (matched) {
      onPatchBlock(matched.id, {
        tableCellAlign: align === 'right' ? 'right' : align === 'center' ? 'center' : 'left',
      })
    }
  }

  const handleInsertFromRibbon = (kind: DocumentInsertKind) => {
    if (kind === 'image') {
      pendingImageBlockIdRef.current = null
      imageUploadInputRef.current?.click()
      return
    }
    onAddResource(kind)
  }

  const handleImageFilePicked = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!dataUrl) return
      const altText = file.name.replace(/\.[^.]+$/, '') || 'Imagen del curso'
      const imgHtml = sanitizeHtml(`<p><img src="${dataUrl}" alt="${altText}" /></p>`)
      const pendingId = pendingImageBlockIdRef.current
      pendingImageBlockIdRef.current = null
      if (pendingId) {
        onPatchBlock(
          pendingId,
          {
            imageSrc: dataUrl,
            imageAlt: altText,
            html: imgHtml,
            text: altText,
          },
          'Imagen actualizada',
        )
        return
      }
      const imgBlock: ContentBlock = {
        id: makeId('blk'),
        kind: 'image',
        html: imgHtml,
        text: altText,
        wordCount: 0,
        imageSrc: dataUrl,
        imageAlt: altText,
        imageSize: 'full',
        textAlign: 'center',
      }
      const next = [...latestBlocksRef.current, imgBlock]
      latestBlocksRef.current = next
      onSyncSectionBlocks(next, 'Imagen insertada')
    }
    reader.readAsDataURL(file)
  }

  const activeCaretIndex = caretCtx?.blockId
    ? section.blocks.findIndex((b) => b.id === caretCtx.blockId)
    : -1

  return (
    <div className="space-y-3 min-w-0">
      <input
        ref={imageUploadInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          handleImageFilePicked(file)
          e.target.value = ''
        }}
      />

      {/* Top Google Workspace Course Strip: Auto-Split + Theme + Merge */}
      <div
        className="rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-hairline)] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
        style={{ boxShadow: 'var(--shadow-card)' }}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium text-[var(--ink-muted)] pl-1">
            Auto-corte:
          </span>
          <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)]">
            {SPLIT_MODES.map((m) => {
              const active = splitMode === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  title={m.hint}
                  onClick={() => onChangeSplitMode(m.id)}
                  className={`relative px-2.5 sm:px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--word-strong)] font-semibold'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="split-mode-pill"
                      transition={{ type: 'spring', stiffness: 500, damping: 34, mass: 0.7 }}
                      className="absolute inset-0 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] shadow-2xs"
                    />
                  )}
                  <span className="relative z-10">{m.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            aria-expanded={styleDrawerOpen}
            aria-controls="studio-theme-drawer"
            onClick={() => setStyleDrawerOpen((open) => !open)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer min-h-[34px] max-w-full ${
              styleDrawerOpen
                ? 'bg-[var(--word-soft)] text-[var(--word-strong)] border-[var(--word-strong)]'
                : 'bg-[var(--surface-sunken)] text-[var(--ink)] border-[var(--border-hairline)] hover:bg-[var(--surface-tonal)]'
            }`}
          >
            <span className="inline-flex items-center -space-x-1 shrink-0" aria-hidden="true">
              <span
                className="w-2.5 h-2.5 rounded-full ring-1 ring-white/80"
                style={{ backgroundColor: paperTheme.dotPrimary }}
              />
              <span
                className="w-2.5 h-2.5 rounded-full ring-1 ring-white/80"
                style={{ backgroundColor: paperTheme.dotSecondary }}
              />
            </span>
            <Palette className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
            <span className="truncate max-w-[140px] sm:max-w-[170px]">
              Estilo: {paperTheme.activeLabel}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                styleDrawerOpen ? 'rotate-180' : ''
              }`}
            />
          </motion.button>

          {section.blocks.length >= 2 && (
            <button
              type="button"
              aria-pressed={selectionMode}
              title="Seleccionar varios bloques (incluyendo tablas o imágenes) para combinarlos en un Carrusel o Pestañas"
              onClick={toggleSelectionMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer min-h-[34px] ${
                selectionMode
                  ? 'bg-[var(--word-soft)] text-[var(--word-strong)] border-[var(--word-strong)]/40 font-semibold'
                  : 'bg-[var(--surface-sunken)] text-[var(--ink-muted)] border-[var(--border-hairline)] hover:text-[var(--ink)]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {selectionMode ? 'Salir selección' : 'Agrupar bloques'}
              </span>
            </button>
          )}

          {sectionIndex > 0 && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={onMergeWithPrevious}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-tonal)] text-xs font-medium text-[var(--ink)] transition-colors cursor-pointer min-h-[34px]"
            >
              <Merge className="w-3.5 h-3.5 text-[var(--word-strong)]" />
              <span>Unir con anterior</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Collapsible SCORM Theme & Custom CSS Drawer */}
      <AnimatePresence initial={false}>
        {styleDrawerOpen && (
          <motion.section
            id="studio-theme-drawer"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3.5"
            style={{ boxShadow: 'var(--shadow-card)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Estilo visual del paquete SCORM
                </h2>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  Personaliza colores y fuentes, elige un tema o sube tu CSS / paquete de estilo .zip.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenSimulator}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:brightness-97 text-xs font-semibold cursor-pointer min-h-[32px]"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Emular en Moodle</span>
                </button>
                <button
                  type="button"
                  aria-label="Cerrar selector de estilo SCORM"
                  onClick={() => setStyleDrawerOpen(false)}
                  className="p-1.5 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <ThemeStylePicker
              projectId={projectId}
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              compact
            />
          </motion.section>
        )}
      </AnimatePresence>

      {/* Google Docs / Word Formatting Ribbon */}
      <DocumentRibbon
        activeBlockId={caretCtx?.blockId ?? null}
        activeBlockKind={caretCtx?.blockKind ?? 'paragraph'}
        activeBlockLevel={caretCtx?.level}
        activeAlign={caretCtx?.align ?? 'left'}
        activeFontSizePx={caretCtx?.fontSizePx ?? 16}
        bold={caretCtx?.bold ?? false}
        italic={caretCtx?.italic ?? false}
        underline={caretCtx?.underline ?? false}
        strike={caretCtx?.strike ?? false}
        canSplitAtActiveBlock={activeCaretIndex > 0}
        canUndo={canUndo}
        canRedo={canRedo}
        findOpen={findOpen}
        onUndo={onUndo}
        onRedo={onRedo}
        onToggleFind={() => setFindOpen((prev) => !prev)}
        onExecInline={handleRibbonExecInline}
        onApplyFontSizePx={handleRibbonFontSizePx}
        onChangeBlockType={handleRibbonBlockType}
        onChangeAlign={handleRibbonAlign}
        onInsertResource={handleInsertFromRibbon}
        onSplitAtActiveBlock={() => {
          if (activeCaretIndex > 0) onSplitAtBlock(activeCaretIndex)
        }}
        onConvertActiveBlock={(target) => {
          if (caretCtx?.touchedBlockIds && caretCtx.touchedBlockIds.length >= 2) {
            onConvertMultipleBlocks(caretCtx.touchedBlockIds, target)
          } else if (caretCtx?.blockId) {
            onConvertBlock(caretCtx.blockId, target)
          }
        }}
      />

      <AnimatePresence initial={false}>
        {findOpen && (
          <FindReplaceBar
            sections={sectionsForSearch ?? [section]}
            activeSectionId={section.id}
            onJumpSection={(id) => onJumpSection?.(id)}
            onReplaceAll={(find, replaceWith) =>
              onReplaceAllInCourse?.(find, replaceWith)
            }
            onClose={() => setFindOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Main Word-like Paper Document Surface */}
      <motion.article
        ref={paperRef}
        key={section.id}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className={`${paperTheme.radiusClass} bg-[var(--surface-card)] border border-[var(--border-hairline)] px-5 py-6 sm:px-11 sm:py-9 transition-colors overflow-x-clip relative`}
        style={{
          ...paperTheme.cssVars,
          boxShadow: 'var(--shadow-card)',
          borderTopWidth: paperTheme.topStripeColor ? '3px' : undefined,
          borderTopColor: paperTheme.topStripeColor,
        }}
      >
        <FloatingFormatToolbar
          scopeRef={paperRef}
          onMutateEditor={syncEditorDomMutation}
          onChangeTableAlign={handleChangeTableAlign}
          onChangeBlockStyle={(blockId, styleKind) => {
            onConvertBlock(blockId, styleKind)
          }}
          onConvertSelection={(blockIds, target) => {
            if (blockIds.length >= 2) {
              onConvertMultipleBlocks(blockIds, target)
            } else if (blockIds.length === 1) {
              onConvertBlock(blockIds[0], target)
            }
          }}
        />

        {/* Quiet Metadata Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--moodle-strong)] bg-[var(--moodle-soft)] px-2.5 py-1 rounded-full tabular-nums">
              <span>
                Pantalla {sectionIndex + 1} de {totalSections}
              </span>
            </div>

            {settings.themePreset === 'custom' && (
              <button
                type="button"
                onClick={onOpenSimulator}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:brightness-97 cursor-pointer"
              >
                <Palette className="w-3 h-3" />
                <span>CSS propio · Emular Moodle</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-[var(--ink-subtle)] tabular-nums flex-wrap">
            {section.autoReason && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--surface-sunken)] text-[var(--ink-muted)]">
                <Sparkles className="w-3 h-3 text-[var(--word-strong)]" />
                {section.autoReason}
              </span>
            )}
            <span>
              {section.wordCount} pal. · {section.estimatedMinutes} min
            </span>
          </div>
        </div>

        {/* Seamless Auto-Wrapping Inline Editable Title */}
        <textarea
          ref={titleAreaRef}
          rows={1}
          value={section.title}
          onChange={(e) => onUpdateTitle(e.target.value.replace(/\r?\n/g, ' '))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
            }
          }}
          aria-label="Título de la sección SCORM"
          style={
            paperTheme.headingFont
              ? { fontFamily: paperTheme.headingFont }
              : undefined
          }
          className="w-full resize-none overflow-hidden bg-transparent border-0 border-b border-transparent hover:border-[var(--border-hairline)] focus:border-[var(--word-strong)] pb-2 text-xl sm:text-[1.75rem] leading-snug font-bold tracking-tight text-[var(--ink)] transition-colors rounded-sm"
        />

        {/* Selection Mode Banner — visible ONLY when explicitly grouping mixed blocks */}
        {selectionMode && (
          <div className="mt-3 pt-2.5 border-t border-[var(--border-hairline)]/70 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--word-strong)]">
              Marca los bloques o tablas que quieras combinar en un elemento interactivo
            </span>
            <div className="flex items-center gap-1.5">
              {selectedIds.length < section.blocks.length && (
                <button
                  type="button"
                  onClick={selectAllBlocks}
                  className="px-2.5 py-1 rounded-full bg-[var(--surface-sunken)] text-xs font-medium text-[var(--ink)] cursor-pointer"
                >
                  Seleccionar toda la pantalla
                </button>
              )}
              <button
                type="button"
                onClick={clearSelection}
                className="px-2.5 py-1 rounded-full bg-[var(--surface-sunken)] text-xs font-medium text-[var(--ink-muted)] cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Word-like Document Content Flow */}
        <div className="mt-5 space-y-4">
          {section.blocks.length === 0 ? (
            <button
              type="button"
              onClick={() => onAddResource('paragraph')}
              className="w-full rounded-2xl border border-dashed border-[var(--border-hairline)] hover:border-[var(--word-strong)] py-10 px-4 text-center cursor-pointer transition-colors"
            >
              <p className="text-sm text-[var(--ink-muted)]">
                Esta pantalla está vacía. Haz clic aquí para empezar a escribir o usa{' '}
                <strong>+ Insertar</strong>.
              </p>
            </button>
          ) : selectionMode ? (
            /* Explicit Checkbox Selection View for Multi-Block Combine */
            <div className="space-y-2">
              {section.blocks.map((block, idx) => {
                const isSelected = selectedSet.has(block.id)
                return (
                  <button
                    key={block.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    onClick={() => toggleBlockSelected(block.id)}
                    className={`w-full text-left flex items-start gap-3 rounded-2xl p-3 border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[var(--word-strong)] bg-[var(--word-soft)]/35'
                        : 'border-[var(--border-hairline)] bg-[var(--surface-base)]/40 hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-[var(--word-btn)] border-[var(--word-btn)] text-white'
                          : 'bg-[var(--surface-card)] border-[var(--border-strong)]'
                      }`}
                    >
                      {isSelected ? (
                        <Check className="w-3 h-3 stroke-[3]" />
                      ) : (
                        <Square className="w-3 h-3 opacity-0" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-[var(--ink-subtle)] uppercase tracking-wider">
                        Bloque {idx + 1} · {block.kind}
                      </div>
                      <div className="text-sm text-[var(--ink)] line-clamp-2 mt-0.5">
                        {block.text || block.mediaTitle || block.imageAlt || 'Elemento visual'}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          ) : (
            /* Continuous Google Docs Flow: Seamless Prose + Inline Widgets */
            segments.map((seg) => {
              if (seg.kind === 'prose') {
                return (
                  <ProseFlowEditor
                    key={seg.runKey}
                    sectionId={section.id}
                    runKey={seg.runKey}
                    blocks={seg.blocks}
                    firstBlockIndexInSection={seg.startIdx}
                    headingFont={paperTheme.headingFont}
                    bodyFont={paperTheme.bodyFont}
                    proseMaxWidth={paperTheme.proseMaxWidth}
                    onSyncRun={(updatedRunBlocks) => {
                      const before = latestBlocksRef.current.slice(0, seg.startIdx)
                      const after = latestBlocksRef.current.slice(seg.endIdx)
                      const merged = [...before, ...updatedRunBlocks, ...after]
                      latestBlocksRef.current = merged
                      onSyncSectionBlocks(merged)
                    }}
                    onCaretChange={(nextCtx) =>
                      setCaretState({ sectionId: section.id, ctx: nextCtx })
                    }
                    onConvertBlock={(blockId, target) => onConvertBlock(blockId, target)}
                    onSplitAtBlock={(blockId) => {
                      const index = latestBlocksRef.current.findIndex(
                        (b) => b.id === blockId,
                      )
                      if (index > 0) onSplitAtBlock(index)
                    }}
                    onDuplicateBlock={onDuplicateBlock}
                    onDeleteBlock={onDeleteBlock}
                    onPatchSingleBlock={onPatchBlock}
                  />
                )
              }

              const { block, idx } = seg
              if (block.kind === 'table') {
                return (
                  <TableBlockEditor
                    key={block.id}
                    block={block}
                    bodyFont={paperTheme.bodyFont}
                    onChangeBlock={(patch, undoLabel) =>
                      onPatchBlock(block.id, patch, undoLabel)
                    }
                    onConvert={(target) => onConvertBlock(block.id, target)}
                    onDelete={() => onDeleteBlock(block.id)}
                  />
                )
              }

              if (block.kind === 'image') {
                const imgSize = block.imageSize ?? 'full'
                const imgAlign = block.textAlign ?? 'center'
                return (
                  <div key={block.id} className="group/img relative my-3 space-y-1.5">
                    {!block.imageSrc ? (
                      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-sunken)]/50 p-6 text-center space-y-2">
                        <ImageIcon className="w-7 h-7 mx-auto text-[var(--word-strong)]" />
                        <div className="text-xs font-medium text-[var(--ink-muted)]">
                          Selecciona una imagen desde tu equipo (.png, .jpg, .webp, .svg)
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            pendingImageBlockIdRef.current = block.id
                            imageUploadInputRef.current?.click()
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--word-btn)] text-white text-xs font-semibold cursor-pointer"
                        >
                          Elegir imagen
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* Floating image bar revealed calmly on hover/focus */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--surface-sunken)]/90 border border-[var(--border-hairline)] px-2.5 py-1.5 opacity-100 lg:opacity-0 lg:group-hover/img:opacity-100 lg:group-focus-within/img:opacity-100 transition-opacity">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                              {(
                                [
                                  { id: 'left' as TextAlign, label: 'Imagen izquierda', icon: AlignLeft },
                                  { id: 'center' as TextAlign, label: 'Imagen centrada', icon: AlignCenter },
                                  { id: 'right' as TextAlign, label: 'Imagen derecha', icon: AlignRight },
                                ] as const
                              ).map((opt) => {
                                const Icon = opt.icon
                                const active = imgAlign === opt.id
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    title={opt.label}
                                    aria-label={opt.label}
                                    aria-pressed={active}
                                    onClick={() => onPatchBlock(block.id, { textAlign: opt.id })}
                                    className={`p-1 rounded-full transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    <Icon className="w-3 h-3" />
                                  </button>
                                )
                              })}
                            </div>

                            <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)]">
                              {(
                                [
                                  { id: 'sm' as ImageSizePreset, label: 'Pequeña' },
                                  { id: 'md' as ImageSizePreset, label: 'Mediana' },
                                  { id: 'full' as ImageSizePreset, label: 'Completa' },
                                ] as const
                              ).map((sz) => {
                                const active = imgSize === sz.id
                                return (
                                  <button
                                    key={sz.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => onPatchBlock(block.id, { imageSize: sz.id })}
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                                      active
                                        ? 'bg-[var(--word-soft)] text-[var(--word-strong)] font-semibold'
                                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                                    }`}
                                  >
                                    {sz.label}
                                  </button>
                                )
                              })}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <input
                              type="text"
                              value={
                                block.imageAlt === 'Imagen del documento'
                                  ? ''
                                  : (block.imageAlt ?? '')
                              }
                              onChange={(e) =>
                                onPatchBlock(block.id, {
                                  imageAlt: e.target.value || 'Imagen del documento',
                                })
                              }
                              placeholder="Pie de foto o texto alt…"
                              aria-label="Pie de foto de la imagen"
                              className="w-40 sm:w-48 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2.5 py-1 text-xs text-[var(--ink)]"
                            />
                            <button
                              type="button"
                              title="Subir otra imagen"
                              onClick={() => {
                                pendingImageBlockIdRef.current = block.id
                                imageUploadInputRef.current?.click()
                              }}
                              className="px-2 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--ink)] cursor-pointer"
                            >
                              Cambiar
                            </button>
                            <button
                              type="button"
                              aria-label="Eliminar imagen"
                              onClick={() => onDeleteBlock(block.id)}
                              className="p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <figure className={`doc-preview my-1 img-size-${imgSize} align-${imgAlign}`}>
                          <img
                            src={block.imageSrc}
                            alt={block.imageAlt ?? 'Imagen del documento'}
                            loading="lazy"
                            decoding="async"
                            className="max-w-full h-auto rounded-xl border border-[var(--border-hairline)]"
                          />
                          {block.imageAlt && block.imageAlt !== 'Imagen del documento' && (
                            <figcaption className="mt-1.5 text-xs text-[var(--ink-subtle)]">
                              {block.imageAlt}
                            </figcaption>
                          )}
                        </figure>
                      </>
                    )}
                  </div>
                )
              }

              if (isInteractiveBlockKind(block.kind) || block.kind === 'media') {
                return (
                  <div key={block.id} className="group/wid relative">
                    <div className="mb-1 flex items-center justify-end gap-1 opacity-100 lg:opacity-0 lg:group-hover/wid:opacity-100 transition-opacity">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveBlock(block.id, -1)}
                        title="Mover arriba"
                        className="p-1 rounded-full bg-[var(--surface-sunken)] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === section.blocks.length - 1}
                        onClick={() => onMoveBlock(block.id, 1)}
                        title="Mover abajo"
                        className="p-1 rounded-full bg-[var(--surface-sunken)] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                    <InteractiveBlockCard
                      block={block}
                      headingFont={paperTheme.headingFont}
                      bodyFont={paperTheme.bodyFont}
                      onUpdateBlock={(nextBlock, undoLabel) =>
                        onReplaceBlock(block.id, nextBlock, undoLabel)
                      }
                      onCaptureUndoSnapshot={onCaptureUndoSnapshot}
                      onCommitUndoSnapshot={onCommitUndoSnapshot}
                      onConvertToInteractive={(targetKind) =>
                        onConvertBlock(block.id, targetKind)
                      }
                      onRevertToBlocks={() => onRevertInteractiveBlock(block.id)}
                      onDeleteBlock={() => onDeleteBlock(block.id)}
                      onSplitHere={idx > 0 ? () => onSplitAtBlock(idx) : undefined}
                    />
                  </div>
                )
              }

              return null
            })
          )}

          {/* Floating Sticky Action Bar for Grouping Selected Blocks */}
          <AnimatePresence>
            {selectedIds.length >= 2 && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                role="region"
                aria-label="Convertir bloques seleccionados"
                className="sticky bottom-3 z-30 rounded-[24px] bg-[var(--surface-card)]/96 backdrop-blur-md border border-[var(--word-strong)]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                style={{ boxShadow: 'var(--shadow-float)' }}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                  <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[var(--word-btn)] text-white tabular-nums">
                    {selectedIds.length}
                  </span>
                  <span>bloques seleccionados · Convertir en:</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {INTERACTIVE_TARGETS.map((opt) => (
                    <button
                      key={opt.kind}
                      type="button"
                      onClick={() => handleMultiConvert(opt.kind)}
                      className="inline-flex items-center px-3 py-1.5 rounded-full bg-[var(--word-soft)] hover:bg-[var(--word-btn)] text-[var(--word-strong)] hover:text-white text-xs font-semibold transition-colors cursor-pointer min-h-[32px]"
                    >
                      {opt.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-label="Cancelar selección múltiple"
                    onClick={clearSelection}
                    className="p-1.5 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom "+ Añadir recurso" Menu for Quick Discoverability */}
          <div className="pt-4 space-y-2.5 border-t border-[var(--border-hairline)]/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={resourceMenuOpen}
                onClick={() => setResourceMenuOpen((open) => !open)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer min-h-[36px] border ${
                  resourceMenuOpen
                    ? 'bg-[var(--word-btn)] text-white border-transparent shadow-2xs'
                    : 'bg-[var(--word-soft)] text-[var(--word-strong)] hover:bg-[var(--word-container)] border-[color-mix(in_srgb,var(--word)_18%,var(--border-hairline))]'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Añadir recurso</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    resourceMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <span className="text-[11px] text-[var(--ink-subtle)]">
                Haz clic en cualquier frase para editarla o selecciónala con el ratón
              </span>
            </div>

            <AnimatePresence initial={false}>
              {resourceMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="rounded-[24px] bg-[var(--surface-sunken)]/75 border border-[var(--border-hairline)] p-3 sm:p-3.5"
                >
                  <div className="flex items-center justify-between gap-2 px-1 pb-2.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                      Elementos para Moodle y SCORM
                    </span>
                    <button
                      type="button"
                      aria-label="Cerrar menú de recursos"
                      onClick={() => setResourceMenuOpen(false)}
                      className="p-1 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-card)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {RESOURCE_MENU_ITEMS.map((item) => {
                      const iconBadge =
                        item.accent === 'moodle'
                          ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)]'
                          : item.accent === 'word'
                            ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                            : 'bg-[var(--surface-sunken)] text-[var(--ink-muted)]'
                      return (
                        <button
                          key={item.kind}
                          type="button"
                          onClick={() => {
                            setResourceMenuOpen(false)
                            handleInsertFromRibbon(item.kind)
                          }}
                          className="text-left rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:border-[var(--word-strong)] hover:bg-[var(--word-soft)]/25 p-2.5 flex items-center gap-2.5 transition-colors cursor-pointer min-h-[54px]"
                        >
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${iconBadge}`}
                          >
                            {item.icon}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--ink)] truncate">
                              {item.label}
                            </div>
                            <div className="text-[11px] text-[var(--ink-subtle)] truncate">
                              {item.hint}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Quiz Editor */}
        {section.quiz.length > 0 && (
          <QuizEditor
            questions={section.quiz}
            onChange={onUpdateQuiz}
            onDeleteQuestionWithUndo={onDeleteQuizQuestion}
          />
        )}
      </motion.article>
    </div>
  )
}
