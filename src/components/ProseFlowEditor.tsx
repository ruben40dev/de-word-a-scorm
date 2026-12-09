import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Copy,
  GripVertical,
  Scissors,
  Trash2,
  Wand2,
} from 'lucide-react'
import { sanitizeHtml } from '../lib/docxAnalyzer'
import {
  normalizeLegacyFontTags,
  parseFlowDomToBlocks,
  serializeBlocksToFlowHtml,
} from '../lib/proseFormatting'
import type { InteractiveTargetKind } from '../lib/interactiveConverter'
import type { BlockKind, ContentBlock, TextAlign } from '../types/course'

export interface ProseCaretContext {
  editorEl: HTMLDivElement
  blockId: string | null
  touchedBlockIds: string[]
  blockKind: BlockKind | null
  level?: 1 | 2 | 3
  align: TextAlign
  fontSizePx: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  calloutVariant?: 'info' | 'tip' | 'warning'
}

interface ProseFlowEditorProps {
  sectionId: string
  runKey: string
  blocks: ContentBlock[]
  firstBlockIndexInSection: number
  headingFont?: string
  bodyFont?: string
  proseMaxWidth?: string
  onSyncRun: (nextBlocks: ContentBlock[]) => void
  onCaretChange: (ctx: ProseCaretContext | null) => void
  onConvertBlock: (blockId: string, target: InteractiveTargetKind) => void
  onSplitAtBlock: (blockId: string) => void
  onDuplicateBlock: (blockId: string) => void
  onDeleteBlock: (blockId: string) => void
  onPatchSingleBlock: (blockId: string, patch: Partial<ContentBlock>, undoLabel?: string) => void
}

const CONVERT_OPTIONS: Array<{ kind: InteractiveTargetKind; label: string }> = [
  { kind: 'carousel', label: 'Carrusel' },
  { kind: 'accordion', label: 'Acordeón' },
  { kind: 'tabs', label: 'Pestañas' },
  { kind: 'flashcards', label: 'Flashcards' },
  { kind: 'timeline', label: 'Línea de tiempo' },
]

export function ProseFlowEditor({
  sectionId,
  runKey,
  blocks,
  firstBlockIndexInSection,
  headingFont,
  bodyFont,
  proseMaxWidth,
  onSyncRun,
  onCaretChange,
  onConvertBlock,
  onSplitAtBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onPatchSingleBlock,
}: ProseFlowEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const lastEmittedSigRef = useRef<string>('')
  const blocksRef = useRef<ContentBlock[]>(blocks)

  useEffect(() => {
    blocksRef.current = blocks
  }, [blocks])

  const [hoverGutter, setHoverGutter] = useState<{
    blockId: string
    top: number
    indexOffset: number
    kind: BlockKind
    calloutVariant?: 'info' | 'tip' | 'warning'
  } | null>(null)
  const [openMenuBlockId, setOpenMenuBlockId] = useState<string | null>(null)

  const canonicalHtml = useMemo(() => serializeBlocksToFlowHtml(blocks), [blocks])
  const blocksSignature = useMemo(
    () =>
      `${sectionId}::${runKey}::${blocks
        .map(
          (b) =>
            `${b.id}:${b.kind}:${b.level ?? ''}:${b.textAlign ?? ''}:${b.calloutVariant ?? ''}:${b.fontSize ?? ''}:${b.html}`,
        )
        .join('|')}`,
    [sectionId, runKey, blocks],
  )

  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    if (lastEmittedSigRef.current === blocksSignature) {
      return
    }
    el.innerHTML = canonicalHtml
    lastEmittedSigRef.current = blocksSignature
  }, [blocksSignature, canonicalHtml])

  useEffect(() => {
    if (!openMenuBlockId) return
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuBlockId(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuBlockId(null)
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [openMenuBlockId])

  const reportCaretContext = () => {
    const editor = editorRef.current
    if (!editor) return
    const sel = window.getSelection()
    if (!sel || sel.rangeCount === 0) return
    const range = sel.getRangeAt(0)
    if (!editor.contains(range.commonAncestorContainer)) return

    let activeBlockEl: HTMLElement | null = null
    let curr: Node | null = range.startContainer
    while (curr && curr !== editor) {
      if (curr instanceof HTMLElement && curr.dataset.blockId) {
        activeBlockEl = curr
        break
      }
      curr = curr.parentNode
    }

    const touchedIds: string[] = []
    for (const child of Array.from(editor.children)) {
      if (!(child instanceof HTMLElement) || !child.dataset.blockId) continue
      try {
        if (range.intersectsNode(child)) touchedIds.push(child.dataset.blockId)
      } catch {
        // ignore
      }
    }
    if (touchedIds.length === 0 && activeBlockEl?.dataset.blockId) {
      touchedIds.push(activeBlockEl.dataset.blockId)
    }

    const activeId = activeBlockEl?.dataset.blockId ?? null
    const matchedBlock = activeId
      ? blocksRef.current.find((b) => b.id === activeId)
      : undefined

    let sizeNode: Node | null = range.startContainer
    if (sizeNode.nodeType === Node.TEXT_NODE) sizeNode = sizeNode.parentElement
    let fontSizePx = 16
    if (sizeNode instanceof HTMLElement) {
      const px = Number.parseFloat(window.getComputedStyle(sizeNode).fontSize)
      if (Number.isFinite(px) && px > 0) fontSizePx = Math.round(px)
    }

    const alignAttr = (activeBlockEl?.style.textAlign || matchedBlock?.textAlign || 'left') as TextAlign
    const align: TextAlign = ['left', 'center', 'right', 'justify'].includes(alignAttr)
      ? alignAttr
      : 'left'

    let bold = false
    let italic = false
    let underline = false
    let strike = false
    try {
      bold = document.queryCommandState('bold')
      italic = document.queryCommandState('italic')
      underline = document.queryCommandState('underline')
      strike = document.queryCommandState('strikeThrough')
    } catch {
      // ignore
    }

    onCaretChange({
      editorEl: editor,
      blockId: activeId,
      touchedBlockIds: touchedIds,
      blockKind: matchedBlock?.kind ?? 'paragraph',
      level: matchedBlock?.level,
      align,
      fontSizePx,
      bold,
      italic,
      underline,
      strike,
      calloutVariant: matchedBlock?.calloutVariant,
    })
  }

  useEffect(() => {
    const onSelectionChange = () => reportCaretContext()
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const emitDomMutation = () => {
    const editor = editorRef.current
    if (!editor) return
    const nextBlocks = parseFlowDomToBlocks(editor, blocksRef.current)
    blocksRef.current = nextBlocks
    const nextSig = `${sectionId}::${runKey}::${nextBlocks
      .map(
        (b) =>
          `${b.id}:${b.kind}:${b.level ?? ''}:${b.textAlign ?? ''}:${b.calloutVariant ?? ''}:${b.fontSize ?? ''}:${b.html}`,
      )
      .join('|')}`
    lastEmittedSigRef.current = nextSig
    onSyncRun(nextBlocks)
    reportCaretContext()
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const editor = editorRef.current
    const wrap = wrapperRef.current
    if (!editor || !wrap) return
    let target: Node | null = e.target as Node
    while (target && target !== editor) {
      if (target instanceof HTMLElement && target.dataset.blockId) {
        const blockId = target.dataset.blockId
        if (hoverGutter?.blockId === blockId) return
        const wrapRect = wrap.getBoundingClientRect()
        const blkRect = target.getBoundingClientRect()
        const idx = blocksRef.current.findIndex((b) => b.id === blockId)
        const blk = idx >= 0 ? blocksRef.current[idx] : undefined
        setHoverGutter({
          blockId,
          top: Math.max(0, blkRect.top - wrapRect.top),
          indexOffset: Math.max(0, idx),
          kind: blk?.kind ?? 'paragraph',
          calloutVariant: blk?.calloutVariant,
        })
        return
      }
      target = target.parentNode
    }
  }

  const activeMenuBlock = openMenuBlockId
    ? blocks.find((b) => b.id === openMenuBlockId)
    : undefined
  const activeMenuIdx = openMenuBlockId
    ? blocks.findIndex((b) => b.id === openMenuBlockId)
    : -1

  return (
    <div
      ref={wrapperRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => {
        if (!openMenuBlockId) setHoverGutter(null)
      }}
      className="relative group/flow lg:pl-7 lg:-ml-7"
    >
      {hoverGutter && (
        <div
          ref={menuRef}
          style={{ top: `${hoverGutter.top}px` }}
          className="hidden lg:flex items-center absolute left-0 z-20 transition-all duration-100"
        >
          <button
            type="button"
            aria-label="Opciones de este párrafo"
            title="Opciones de bloque / dividir pantalla"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              setOpenMenuBlockId((curr) =>
                curr === hoverGutter.blockId ? null : hoverGutter.blockId,
              )
            }
            className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
              openMenuBlockId === hoverGutter.blockId
                ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                : 'text-[var(--ink-subtle)] hover:bg-[var(--surface-sunken)] hover:text-[var(--ink)]'
            }`}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>

          {openMenuBlockId === hoverGutter.blockId && activeMenuBlock && (
            <div
              role="menu"
              className="absolute left-7 top-0 w-56 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1.5 z-40"
              style={{ boxShadow: 'var(--shadow-float)' }}
            >
              {firstBlockIndexInSection + activeMenuIdx > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuBlockId(null)
                    onSplitAtBlock(activeMenuBlock.id)
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-[var(--moodle-soft)] hover:text-[var(--moodle-strong)] text-xs font-medium text-[var(--ink)] flex items-center gap-2 cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>Nueva pantalla SCORM aquí</span>
                </button>
              )}

              {activeMenuBlock.kind === 'callout' && (
                <div className="px-2 py-1.5 flex items-center gap-1">
                  {(
                    [
                      { id: 'info' as const, label: 'Nota' },
                      { id: 'tip' as const, label: 'Consejo' },
                      { id: 'warning' as const, label: 'Alerta' },
                    ] as const
                  ).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        onPatchSingleBlock(activeMenuBlock.id, { calloutVariant: v.id })
                        setOpenMenuBlockId(null)
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border cursor-pointer ${
                        (activeMenuBlock.calloutVariant ?? 'info') === v.id
                          ? 'bg-[var(--word-soft)] text-[var(--word-strong)] border-[var(--word-strong)]/40'
                          : 'bg-[var(--surface-base)] text-[var(--ink-muted)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)] flex items-center gap-1">
                <Wand2 className="w-3 h-3" />
                <span>Convertir en</span>
              </div>
              {CONVERT_OPTIONS.map((opt) => (
                <button
                  key={opt.kind}
                  type="button"
                  onClick={() => {
                    setOpenMenuBlockId(null)
                    onConvertBlock(activeMenuBlock.id, opt.kind)
                  }}
                  className="w-full text-left px-2.5 py-1 rounded-xl hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-xs text-[var(--ink)] flex items-center justify-between cursor-pointer"
                >
                  <span>{opt.label}</span>
                  <ChevronRight className="w-3 h-3 opacity-50" />
                </button>
              ))}

              <div className="my-1 h-px bg-[var(--border-hairline)]" />

              <button
                type="button"
                onClick={() => {
                  setOpenMenuBlockId(null)
                  onDuplicateBlock(activeMenuBlock.id)
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-[var(--surface-sunken)] text-xs text-[var(--ink)] flex items-center gap-2 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                <span>Duplicar párrafo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuBlockId(null)
                  onDeleteBlock(activeMenuBlock.id)
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-[var(--danger-soft)] text-xs text-[var(--danger)] flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-word-editable="true"
        data-run-key={runKey}
        data-placeholder="Haz clic aquí para escribir o pega texto desde Word…"
        onFocus={() => {
          try {
            document.execCommand('defaultParagraphSeparator', false, 'p')
          } catch {
            // ignore
          }
          reportCaretContext()
        }}
        onInput={emitDomMutation}
        onPaste={(e) => {
          const html = e.clipboardData?.getData('text/html')
          if (!html) return
          e.preventDefault()
          const clean = sanitizeHtml(normalizeLegacyFontTags(html))
          document.execCommand('insertHTML', false, clean)
          emitDomMutation()
        }}
        onBlur={() => emitDomMutation()}
        className="doc-preview prose-flow-editor rounded-xl py-0.5 focus-visible:outline-none"
        style={{
          fontFamily: bodyFont,
          ...(proseMaxWidth ? { maxWidth: proseMaxWidth } : {}),
          ...(headingFont ? ({ '--heading-font': headingFont } as React.CSSProperties) : {}),
        }}
      />
    </div>
  )
}
