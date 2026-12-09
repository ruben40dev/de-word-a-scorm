import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Palette,
  Plus,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Wand2,
} from 'lucide-react'
import {
  applyInlineFontSizePx,
  clearInlineRangeStyle,
  readSelectionFontSizePx,
} from '../lib/proseFormatting'
import type { InteractiveTargetKind } from '../lib/interactiveConverter'
import type { TextAlign } from '../types/course'

interface FloatingFormatToolbarProps {
  scopeRef: React.RefObject<HTMLElement | null>
  onMutateEditor: (editorEl: HTMLElement) => void
  onChangeTableAlign?: (tableEl: HTMLElement, align: TextAlign) => void
  onChangeBlockStyle?: (
    blockId: string,
    kind: 'paragraph' | 'heading' | 'quote' | 'callout',
  ) => void
  onConvertSelection?: (blockIds: string[], targetKind: InteractiveTargetKind) => void
}

interface ToolbarCoords {
  x: number
  y: number
  openDown: boolean
}

const FONT_SIZE_STEPS = [12, 13, 14, 16, 18, 20, 24, 28, 34]

const COLOR_OPTIONS = [
  { label: 'Predeterminado', value: 'inherit', swatch: '#1F1F1F', mode: 'fore' as const },
  { label: 'Azul Google', value: '#1A73E8', swatch: '#1A73E8', mode: 'fore' as const },
  { label: 'Naranja Moodle', value: '#B84D00', swatch: '#B84D00', mode: 'fore' as const },
  { label: 'Verde éxito', value: '#146C2E', swatch: '#146C2E', mode: 'fore' as const },
  { label: 'Rojo énfasis', value: '#B3261E', swatch: '#B3261E', mode: 'fore' as const },
  { label: 'Resaltado amarillo', value: '#FEF08A', swatch: '#FEF08A', mode: 'hilite' as const },
  { label: 'Resaltado azul suave', value: '#D3E3FD', swatch: '#D3E3FD', mode: 'hilite' as const },
  { label: 'Quitar resaltado', value: 'transparent', swatch: '#FFFFFF', mode: 'hilite' as const },
]

const CONVERT_OPTIONS: Array<{ kind: InteractiveTargetKind; label: string }> = [
  { kind: 'carousel', label: 'Carrusel' },
  { kind: 'accordion', label: 'Acordeón' },
  { kind: 'tabs', label: 'Pestañas' },
  { kind: 'flashcards', label: 'Flashcards' },
  { kind: 'timeline', label: 'Línea de tiempo' },
]

function getEditableAncestor(node: Node | null, scope: HTMLElement): HTMLElement | null {
  let curr: Node | null = node
  while (curr && curr !== scope) {
    if (curr instanceof HTMLElement && curr.dataset.wordEditable === 'true') {
      return curr
    }
    curr = curr.parentNode
  }
  return null
}

function getTableCellAncestor(node: Node | null, editorEl: HTMLElement): HTMLElement | null {
  let curr: Node | null = node
  while (curr && curr !== editorEl) {
    if (curr instanceof HTMLElement && (curr.tagName === 'TD' || curr.tagName === 'TH')) {
      return curr
    }
    curr = curr.parentNode
  }
  return null
}

function collectTouchedBlockIds(editor: HTMLElement, range: Range): string[] {
  const ids: string[] = []
  const directBlocks = Array.from(editor.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && Boolean(el.dataset.blockId),
  )
  for (const el of directBlocks) {
    try {
      if (range.intersectsNode(el) && el.dataset.blockId) {
        ids.push(el.dataset.blockId)
      }
    } catch {
      // Fallback via ancestor
    }
  }
  if (ids.length === 0) {
    let curr: Node | null = range.startContainer
    while (curr && curr !== editor) {
      if (curr instanceof HTMLElement && curr.dataset.blockId) {
        ids.push(curr.dataset.blockId)
        break
      }
      curr = curr.parentNode
    }
  }
  return ids
}

export function FloatingFormatToolbar({
  scopeRef,
  onMutateEditor,
  onChangeTableAlign,
  onChangeBlockStyle,
  onConvertSelection,
}: FloatingFormatToolbarProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const savedRangeRef = useRef<Range | null>(null)
  const savedEditorRef = useRef<HTMLElement | null>(null)
  const savedCellRef = useRef<HTMLElement | null>(null)

  const [coords, setCoords] = useState<ToolbarCoords | null>(null)
  const [openMenu, setOpenMenu] = useState<'size' | 'color' | 'link' | 'convert' | null>(null)
  const [linkUrl, setLinkUrl] = useState('https://')
  const [touchedBlockIds, setTouchedBlockIds] = useState<string[]>([])
  const [isTableContext, setIsTableContext] = useState(false)
  const [activeAlign, setActiveAlign] = useState<TextAlign>('left')
  const [fontSizePx, setFontSizePx] = useState<number>(16)
  const [formats, setFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
  })

  const refreshToolbarFromSelection = useCallback(() => {
    const scope = scopeRef.current
    if (!scope) {
      setCoords(null)
      return
    }
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      if (openMenu !== 'link') {
        setCoords(null)
        setOpenMenu(null)
      }
      return
    }
    const range = sel.getRangeAt(0)
    const editorEl = getEditableAncestor(range.commonAncestorContainer, scope)
    if (!editorEl) {
      if (openMenu !== 'link') {
        setCoords(null)
        setOpenMenu(null)
      }
      return
    }
    if (!sel.toString().trim()) {
      if (openMenu !== 'link') {
        setCoords(null)
        setOpenMenu(null)
      }
      return
    }

    savedRangeRef.current = range.cloneRange()
    savedEditorRef.current = editorEl
    const inTable = editorEl.dataset.tableEditable === 'true'
    savedCellRef.current = inTable
      ? getTableCellAncestor(range.startContainer, editorEl)
      : null

    const rect = range.getBoundingClientRect()
    const vw = window.innerWidth
    const halfMax = Math.min(265, vw / 2 - 12)
    const centerX = rect.left + rect.width / 2
    const clampedX = Math.max(halfMax + 10, Math.min(vw - halfMax - 10, centerX))
    const rawY = rect.top - 52
    const openDown = rawY < 70
    const clampedY = openDown ? rect.bottom + 10 : rawY

    setIsTableContext(inTable)
    const blockIds = inTable ? [] : collectTouchedBlockIds(editorEl, range)
    setTouchedBlockIds(blockIds)
    setFontSizePx(readSelectionFontSizePx(range, 16))

    if (inTable) {
      if (editorEl.classList.contains('tbl-cells-center')) setActiveAlign('center')
      else if (editorEl.classList.contains('tbl-cells-right')) setActiveAlign('right')
      else setActiveAlign('left')
    } else if (blockIds.length > 0) {
      const firstBlockEl = editorEl.querySelector(
        `[data-block-id="${CSS.escape(blockIds[0])}"]`,
      ) as HTMLElement | null
      const ta = (firstBlockEl?.style.textAlign || 'left') as TextAlign
      setActiveAlign(['left', 'center', 'right', 'justify'].includes(ta) ? ta : 'left')
    } else {
      setActiveAlign('left')
    }

    setCoords({ x: clampedX, y: clampedY, openDown })
    try {
      setFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strike: document.queryCommandState('strikeThrough'),
      })
    } catch {
      // Ignore queryCommandState issues on detached nodes
    }
  }, [scopeRef, openMenu])

  useEffect(() => {
    const onSelectionChange = () => refreshToolbarFromSelection()
    document.addEventListener('selectionchange', onSelectionChange)
    window.addEventListener('scroll', onSelectionChange, true)
    window.addEventListener('resize', onSelectionChange)
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange)
      window.removeEventListener('scroll', onSelectionChange, true)
      window.removeEventListener('resize', onSelectionChange)
    }
  }, [refreshToolbarFromSelection])

  // Prevent stuck toolbar/popover on Escape or outside click (especially link input)
  useEffect(() => {
    if (!coords) return
    const onPointerDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpenMenu(null)
        const sel = window.getSelection()
        if (!sel || sel.isCollapsed) {
          setCoords(null)
        }
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null)
        setCoords(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [coords])

  const restoreRange = () => {
    const sel = window.getSelection()
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges()
      sel.addRange(savedRangeRef.current)
    }
  }

  const syncRangeNow = () => {
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange()
    }
  }

  const focusSavedTarget = () => {
    const focusEl = savedCellRef.current ?? savedEditorRef.current
    focusEl?.focus({ preventScroll: true })
  }

  const execFormat = (cmd: string, value?: string) => {
    const editor = savedEditorRef.current
    if (!editor) return
    focusSavedTarget()
    restoreRange()
    if (value === 'inherit' && cmd === 'foreColor') {
      clearInlineRangeStyle(editor, 'color')
      syncRangeNow()
      onMutateEditor(editor)
      return
    }
    if (value === 'transparent' && cmd === 'hiliteColor') {
      clearInlineRangeStyle(editor, 'backgroundColor')
      syncRangeNow()
      onMutateEditor(editor)
      return
    }
    try {
      document.execCommand('styleWithCSS', false, 'true')
    } catch {
      // Ignore if unsupported
    }
    document.execCommand(cmd, false, value)
    syncRangeNow()
    onMutateEditor(editor)
    window.requestAnimationFrame(() => refreshToolbarFromSelection())
  }

  const handleApplyFontSizePx = (px: number) => {
    const editor = savedEditorRef.current
    if (!editor) return
    focusSavedTarget()
    restoreRange()
    if (applyInlineFontSizePx(editor, px)) {
      syncRangeNow()
      setFontSizePx(px)
      onMutateEditor(editor)
      setOpenMenu(null)
      window.requestAnimationFrame(() => refreshToolbarFromSelection())
    }
  }

  const stepFontSize = (delta: number) => {
    if (delta < 0) {
      const smaller =
        [...FONT_SIZE_STEPS].reverse().find((s) => s < fontSizePx) ??
        Math.max(12, fontSizePx - 2)
      handleApplyFontSizePx(smaller)
    } else {
      const larger =
        FONT_SIZE_STEPS.find((s) => s > fontSizePx) ?? Math.min(36, fontSizePx + 2)
      handleApplyFontSizePx(larger)
    }
  }

  const handleApplyAlign = (align: TextAlign) => {
    const editor = savedEditorRef.current
    if (!editor) return
    if (isTableContext) {
      onChangeTableAlign?.(editor, align)
      setActiveAlign(align)
      return
    }
    focusSavedTarget()
    restoreRange()
    for (const id of touchedBlockIds) {
      const el = editor.querySelector(
        `[data-block-id="${CSS.escape(id)}"]`,
      ) as HTMLElement | null
      if (el) el.style.textAlign = align
    }
    setActiveAlign(align)
    syncRangeNow()
    onMutateEditor(editor)
  }

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanUrl = linkUrl.trim()
    const editor = savedEditorRef.current
    if (!cleanUrl || cleanUrl === 'https://' || !editor) {
      setOpenMenu(null)
      return
    }
    const safeHref = /^(https?:\/\/|mailto:|#)/i.test(cleanUrl)
      ? cleanUrl
      : `https://${cleanUrl}`
    focusSavedTarget()
    restoreRange()
    document.execCommand('createLink', false, safeHref)
    if (/^https?:\/\//i.test(safeHref)) {
      editor.querySelectorAll('a').forEach((a) => {
        if (a.getAttribute('href') === safeHref) {
          a.setAttribute('target', '_blank')
          a.setAttribute('rel', 'noopener noreferrer')
        }
      })
    }
    syncRangeNow()
    onMutateEditor(editor)
    setOpenMenu(null)
  }

  const dropdownPlacementClass = coords?.openDown
    ? 'top-9'
    : 'top-9'

  return (
    <AnimatePresence>
      {coords && (
        <div
          ref={boxRef}
          style={{
            position: 'fixed',
            left: coords.x,
            top: coords.y,
            transform: 'translateX(-50%)',
            zIndex: 60,
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            style={{ boxShadow: 'var(--shadow-float)' }}
            role="toolbar"
            aria-label="Formato de texto seleccionado"
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).tagName !== 'INPUT') {
                e.preventDefault()
              }
            }}
            className="max-w-[calc(100vw-16px)] rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] px-1.5 py-1 flex items-center gap-0.5 flex-wrap justify-center"
          >
            <button
              type="button"
              title="Negrita (Ctrl+B)"
              aria-label="Negrita"
              aria-pressed={formats.bold}
              onClick={() => execFormat('bold')}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                formats.bold
                  ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title="Cursiva (Ctrl+I)"
              aria-label="Cursiva"
              aria-pressed={formats.italic}
              onClick={() => execFormat('italic')}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                formats.italic
                  ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
              }`}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title="Subrayado (Ctrl+U)"
              aria-label="Subrayado"
              aria-pressed={formats.underline}
              onClick={() => execFormat('underline')}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                formats.underline
                  ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
              }`}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title="Tachado"
              aria-label="Tachado"
              aria-pressed={formats.strike}
              onClick={() => execFormat('strikeThrough')}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                formats.strike
                  ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
              }`}
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-[var(--border-hairline)] mx-0.5" aria-hidden="true" />

            {/* Font Size Stepper + Select */}
            <div className="relative inline-flex items-center">
              <button
                type="button"
                title="Reducir tamaño de letra"
                aria-label="Reducir tamaño de letra"
                onClick={() => stepFontSize(-1)}
                className="w-6 h-7 rounded-l-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Elegir tamaño exacto"
                aria-expanded={openMenu === 'size'}
                onClick={() => setOpenMenu((m) => (m === 'size' ? null : 'size'))}
                className={`h-7 px-1.5 inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                  openMenu === 'size'
                    ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                    : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
                }`}
              >
                <span>{fontSizePx}</span>
                <ChevronDown className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                title="Aumentar tamaño de letra"
                aria-label="Aumentar tamaño de letra"
                onClick={() => stepFontSize(1)}
                className="w-6 h-7 rounded-r-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>

              {openMenu === 'size' && (
                <div
                  className={`absolute left-1/2 -translate-x-1/2 ${dropdownPlacementClass} w-32 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1 z-50 max-h-60 overflow-y-auto`}
                  style={{ boxShadow: 'var(--shadow-float)' }}
                >
                  {FONT_SIZE_STEPS.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => handleApplyFontSizePx(sz)}
                      className={`w-full text-left px-2.5 py-1 rounded-xl text-xs flex items-center justify-between cursor-pointer tabular-nums ${
                        sz === fontSizePx
                          ? 'bg-[var(--word-soft)] text-[var(--word-strong)] font-semibold'
                          : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
                      }`}
                    >
                      <span>{sz} px</span>
                      <span className="text-[10px] text-[var(--ink-subtle)]">
                        {sz <= 13 ? 'Pequeña' : sz === 16 ? 'Normal' : sz >= 24 ? 'Título' : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Color & Highlight Popover */}
            <div className="relative">
              <button
                type="button"
                title="Color y resaltado"
                aria-expanded={openMenu === 'color'}
                onClick={() => setOpenMenu((m) => (m === 'color' ? null : 'color'))}
                className={`h-7 px-2 rounded-full inline-flex items-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  openMenu === 'color'
                    ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                    : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <ChevronDown className="w-3 h-3" />
              </button>

              {openMenu === 'color' && (
                <div
                  className={`absolute left-1/2 -translate-x-1/2 ${dropdownPlacementClass} w-52 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2 z-50 space-y-1.5`}
                  style={{ boxShadow: 'var(--shadow-float)' }}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)] px-1">
                    Color de texto y resaltado
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {COLOR_OPTIONS.map((c) => (
                      <button
                        key={`${c.mode}-${c.label}`}
                        type="button"
                        title={c.label}
                        aria-label={c.label}
                        onClick={() => {
                          execFormat(
                            c.mode === 'fore' ? 'foreColor' : 'hiliteColor',
                            c.value,
                          )
                          setOpenMenu(null)
                        }}
                        className="h-7 rounded-lg border border-[var(--border-hairline)] flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
                        style={{ backgroundColor: c.swatch }}
                      >
                        {c.mode === 'hilite' ? (
                          <Highlighter className="w-3 h-3 text-[#1F1F1F]" />
                        ) : (
                          <span
                            className={`text-[11px] font-bold ${
                              c.swatch === '#1F1F1F' ||
                              c.swatch === '#1A73E8' ||
                              c.swatch === '#B84D00' ||
                              c.swatch === '#146C2E' ||
                              c.swatch === '#B3261E'
                                ? 'text-white'
                                : 'text-[#1F1F1F]'
                            }`}
                          >
                            A
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <span className="w-px h-4 bg-[var(--border-hairline)] mx-0.5" aria-hidden="true" />

            {(
              [
                { id: 'left' as TextAlign, label: 'Alinear izquierda', icon: AlignLeft },
                { id: 'center' as TextAlign, label: 'Centrar texto', icon: AlignCenter },
                { id: 'right' as TextAlign, label: 'Alinear derecha', icon: AlignRight },
                ...(!isTableContext
                  ? [{ id: 'justify' as TextAlign, label: 'Justificar texto', icon: AlignJustify }]
                  : []),
              ] as const
            ).map((al) => {
              const Icon = al.icon
              const active = activeAlign === al.id
              return (
                <button
                  key={al.id}
                  type="button"
                  title={al.label}
                  aria-label={al.label}
                  aria-pressed={active}
                  onClick={() => handleApplyAlign(al.id)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              )
            })}

            {!isTableContext && (
              <>
                <button
                  type="button"
                  title="Lista con viñetas"
                  aria-label="Lista con viñetas"
                  onClick={() => execFormat('insertUnorderedList')}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Lista numerada"
                  aria-label="Lista numerada"
                  onClick={() => execFormat('insertOrderedList')}
                  className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <span className="w-px h-4 bg-[var(--border-hairline)] mx-0.5" aria-hidden="true" />

            <div className="relative">
              <button
                type="button"
                title="Insertar enlace"
                aria-label="Insertar enlace"
                aria-expanded={openMenu === 'link'}
                onClick={() => setOpenMenu((m) => (m === 'link' ? null : 'link'))}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  openMenu === 'link'
                    ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)]'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>

              {openMenu === 'link' && (
                <form
                  onSubmit={handleApplyLink}
                  className={`absolute right-0 ${dropdownPlacementClass} w-64 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2 z-50 flex items-center gap-1.5`}
                  style={{ boxShadow: 'var(--shadow-float)' }}
                >
                  <input
                    type="url"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border-hairline)] px-2.5 py-1 text-xs text-[var(--ink)]"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-full bg-[var(--word-btn)] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    OK
                  </button>
                </form>
              )}
            </div>

            <button
              type="button"
              title="Quitar formato al texto seleccionado"
              aria-label="Limpiar formato"
              onClick={() => execFormat('removeFormat')}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)] cursor-pointer"
            >
              <RemoveFormatting className="w-3.5 h-3.5" />
            </button>

            {!isTableContext && touchedBlockIds.length >= 1 && onConvertSelection && (
              <>
                <span className="w-px h-4 bg-[var(--border-hairline)] mx-0.5" aria-hidden="true" />
                <div className="relative">
                  <button
                    type="button"
                    aria-expanded={openMenu === 'convert'}
                    onClick={() =>
                      setOpenMenu((m) => (m === 'convert' ? null : 'convert'))
                    }
                    className={`h-7 px-2 rounded-full inline-flex items-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      openMenu === 'convert'
                        ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)]'
                        : 'text-[var(--word-strong)] bg-[var(--word-soft)]/70 hover:bg-[var(--word-soft)]'
                    }`}
                  >
                    <Wand2 className="w-3 h-3" />
                    <span className="hidden sm:inline">Convertir…</span>
                  </button>

                  {openMenu === 'convert' && (
                    <div
                      className={`absolute right-0 ${dropdownPlacementClass} w-48 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1 z-50`}
                      style={{ boxShadow: 'var(--shadow-float)' }}
                    >
                      {onChangeBlockStyle && touchedBlockIds.length === 1 && (
                        <>
                          <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                            Estilo de párrafo
                          </div>
                          {(
                            [
                              { id: 'paragraph' as const, label: 'Texto normal' },
                              { id: 'heading' as const, label: 'Subtítulo' },
                              { id: 'quote' as const, label: 'Cita destacada' },
                              { id: 'callout' as const, label: 'Recuadro nota' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                onChangeBlockStyle(touchedBlockIds[0], st.id)
                                setOpenMenu(null)
                                setCoords(null)
                              }}
                              className="w-full text-left px-2.5 py-1 rounded-xl hover:bg-[var(--surface-sunken)] text-xs text-[var(--ink)] cursor-pointer"
                            >
                              {st.label}
                            </button>
                          ))}
                          <div className="my-1 h-px bg-[var(--border-hairline)]" />
                        </>
                      )}

                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                        Convertir a interactivo
                      </div>
                      {CONVERT_OPTIONS.map((opt) => (
                        <button
                          key={opt.kind}
                          type="button"
                          onClick={() => {
                            onConvertSelection(touchedBlockIds, opt.kind)
                            setOpenMenu(null)
                            setCoords(null)
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-xs font-medium text-[var(--ink)] cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
