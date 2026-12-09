import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  FileAudio,
  GalleryHorizontalEnd,
  HelpCircle,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Layers2,
  List,
  ListOrdered,
  Minus,
  Palette,
  PanelTop,
  Plus,
  Redo2,
  RemoveFormatting,
  Scissors,
  Search,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  Wand2,
  ChevronsUpDown,
} from 'lucide-react'
import type { InteractiveTargetKind } from '../lib/interactiveConverter'
import type { BlockKind, TextAlign } from '../types/course'

export type DocumentInsertKind =
  | InteractiveTargetKind
  | 'paragraph'
  | 'heading'
  | 'callout'
  | 'table'
  | 'image'
  | 'media'
  | 'quiz'

interface DocumentRibbonProps {
  activeBlockId: string | null
  activeBlockKind: BlockKind | null
  activeBlockLevel?: 1 | 2 | 3
  activeAlign: TextAlign
  activeFontSizePx: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  canSplitAtActiveBlock: boolean
  canUndo?: boolean
  canRedo?: boolean
  findOpen?: boolean
  onUndo?: () => void
  onRedo?: () => void
  onToggleFind?: () => void
  onExecInline: (cmd: string, value?: string) => void
  onApplyFontSizePx: (px: number) => void
  onChangeBlockType: (style: 'paragraph' | 'h2' | 'h3' | 'quote' | 'callout') => void
  onChangeAlign: (align: TextAlign) => void
  onInsertResource: (kind: DocumentInsertKind) => void
  onSplitAtActiveBlock: () => void
  onConvertActiveBlock: (kind: InteractiveTargetKind) => void
}

const FONT_SIZE_STEPS = [12, 13, 14, 16, 18, 20, 24, 28, 34]

const COLOR_SWATCHES = [
  { label: 'Predeterminado', value: 'inherit', swatch: '#1F1F1F', mode: 'fore' as const },
  { label: 'Azul Google', value: '#1A73E8', swatch: '#1A73E8', mode: 'fore' as const },
  { label: 'Naranja Moodle', value: '#B84D00', swatch: '#B84D00', mode: 'fore' as const },
  { label: 'Verde éxito', value: '#146C2E', swatch: '#146C2E', mode: 'fore' as const },
  { label: 'Rojo énfasis', value: '#B3261E', swatch: '#B3261E', mode: 'fore' as const },
  { label: 'Resaltado amarillo', value: '#FEF08A', swatch: '#FEF08A', mode: 'hilite' as const },
  { label: 'Resaltado azul', value: '#D3E3FD', swatch: '#D3E3FD', mode: 'hilite' as const },
  { label: 'Sin resaltado', value: 'transparent', swatch: '#FFFFFF', mode: 'hilite' as const },
]

const INSERT_ITEMS: Array<{
  kind: DocumentInsertKind
  label: string
  hint: string
  icon: React.ReactNode
}> = [
  {
    kind: 'carousel',
    label: 'Carrusel',
    hint: 'Diapositivas navegables',
    icon: <GalleryHorizontalEnd className="w-4 h-4 text-[var(--word-strong)]" />,
  },
  {
    kind: 'accordion',
    label: 'Acordeón',
    hint: 'Bloques desplegables',
    icon: <ChevronsUpDown className="w-4 h-4 text-[var(--word-strong)]" />,
  },
  {
    kind: 'tabs',
    label: 'Pestañas',
    hint: 'Contenido en pestañas',
    icon: <PanelTop className="w-4 h-4 text-[var(--word-strong)]" />,
  },
  {
    kind: 'flashcards',
    label: 'Flashcards',
    hint: 'Tarjetas pregunta / reverso',
    icon: <Layers2 className="w-4 h-4 text-[var(--word-strong)]" />,
  },
  {
    kind: 'timeline',
    label: 'Línea de tiempo',
    hint: 'Fases paso a paso',
    icon: <ListOrdered className="w-4 h-4 text-[var(--moodle-strong)]" />,
  },
  {
    kind: 'quiz',
    label: 'Quiz / Evaluación',
    hint: 'Test con nota para Moodle',
    icon: <HelpCircle className="w-4 h-4 text-[var(--moodle-strong)]" />,
  },
  {
    kind: 'table',
    label: 'Tabla editable',
    hint: 'Filas y columnas editables',
    icon: <Table2 className="w-4 h-4 text-[var(--word-strong)]" />,
  },
  {
    kind: 'image',
    label: 'Imagen local',
    hint: 'Foto empaquetada en .zip',
    icon: <ImageIcon className="w-4 h-4 text-[var(--word-strong)]" />,
  },
  {
    kind: 'media',
    label: 'Audio o Vídeo',
    hint: 'MP3, WAV o MP4 offline',
    icon: <FileAudio className="w-4 h-4 text-[var(--word-strong)]" />,
  },
]

const CONVERT_ITEMS: Array<{ kind: InteractiveTargetKind; label: string }> = [
  { kind: 'carousel', label: 'Carrusel' },
  { kind: 'accordion', label: 'Acordeón' },
  { kind: 'tabs', label: 'Pestañas' },
  { kind: 'flashcards', label: 'Flashcards' },
  { kind: 'timeline', label: 'Línea de tiempo' },
]

export function DocumentRibbon({
  activeBlockId,
  activeBlockKind,
  activeBlockLevel,
  activeAlign,
  activeFontSizePx,
  bold,
  italic,
  underline,
  strike,
  canSplitAtActiveBlock,
  canUndo = false,
  canRedo = false,
  findOpen = false,
  onUndo,
  onRedo,
  onToggleFind,
  onExecInline,
  onApplyFontSizePx,
  onChangeBlockType,
  onChangeAlign,
  onInsertResource,
  onSplitAtActiveBlock,
  onConvertActiveBlock,
}: DocumentRibbonProps) {
  const [openPopover, setOpenPopover] = useState<'size' | 'color' | 'insert' | 'convert' | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!openPopover) return
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenPopover(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(null)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [openPopover])

  const currentBlockValue: 'paragraph' | 'h2' | 'h3' | 'quote' | 'callout' =
    activeBlockKind === 'heading'
      ? activeBlockLevel === 3
        ? 'h3'
        : 'h2'
      : activeBlockKind === 'quote'
        ? 'quote'
        : activeBlockKind === 'callout'
          ? 'callout'
          : 'paragraph'

  const stepSize = (delta: number) => {
    const next =
      delta < 0
        ? [...FONT_SIZE_STEPS].reverse().find((s) => s < activeFontSizePx) ??
          Math.max(12, activeFontSizePx - 2)
        : FONT_SIZE_STEPS.find((s) => s > activeFontSizePx) ??
          Math.min(34, activeFontSizePx + 2)
    onApplyFontSizePx(next)
  }

  return (
    <div
      ref={containerRef}
      role="toolbar"
      aria-label="Barra de formato del documento"
      onMouseDown={(e) => {
        const tag = (e.target as HTMLElement).tagName
        if (tag !== 'SELECT' && tag !== 'OPTION') {
          e.preventDefault()
        }
      }}
      className="sticky top-[3.75rem] z-20 rounded-2xl sm:rounded-full bg-[var(--surface-sunken)]/96 backdrop-blur-md border border-[var(--border-hairline)] px-2.5 py-1.5 flex items-center justify-between gap-1.5 flex-wrap shadow-2xs"
    >
      <div className="flex items-center gap-1 flex-wrap">
        {/* Undo / Redo / Find & Replace */}
        {onUndo && onRedo && (
          <div className="flex items-center gap-0.5 pr-1 mr-0.5 border-r border-[var(--border-hairline)]">
            <button
              type="button"
              title="Deshacer (Ctrl+Z)"
              aria-label="Deshacer"
              disabled={!canUndo}
              onClick={onUndo}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-card)] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Rehacer (Ctrl+Y)"
              aria-label="Rehacer"
              disabled={!canRedo}
              onClick={onRedo}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-card)] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            {onToggleFind && (
              <button
                type="button"
                title="Buscar y reemplazar (Ctrl+F)"
                aria-label="Buscar y reemplazar en todo el curso"
                aria-pressed={findOpen}
                onClick={onToggleFind}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  findOpen
                    ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                    : 'text-[var(--ink)] hover:bg-[var(--surface-card)]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Google Docs Style Selector */}
        <select
          aria-label="Estilo de párrafo"
          value={currentBlockValue}
          onChange={(e) =>
            onChangeBlockType(
              e.target.value as 'paragraph' | 'h2' | 'h3' | 'quote' | 'callout',
            )
          }
          className="h-8 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] cursor-pointer max-w-[136px]"
        >
          <option value="paragraph">Texto normal</option>
          <option value="h2">Subtítulo grande</option>
          <option value="h3">Subtítulo medio</option>
          <option value="quote">Cita destacada</option>
          <option value="callout">Recuadro nota</option>
        </select>

        {/* Numeric Font Size Stepper (- 16 +) */}
        <div className="relative inline-flex items-center rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] h-8">
          <button
            type="button"
            title="Reducir tamaño"
            aria-label="Reducir tamaño de letra"
            onClick={() => stepSize(-1)}
            className="w-7 h-full rounded-l-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Elegir tamaño en píxeles"
            aria-expanded={openPopover === 'size'}
            onClick={() =>
              setOpenPopover((p) => (p === 'size' ? null : 'size'))
            }
            className="px-1.5 h-full inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums text-[var(--ink)] hover:bg-[var(--surface-sunken)] cursor-pointer"
          >
            <span>{activeFontSizePx}</span>
            <ChevronDown className="w-2.5 h-2.5 text-[var(--ink-muted)]" />
          </button>
          <button
            type="button"
            title="Aumentar tamaño"
            aria-label="Aumentar tamaño de letra"
            onClick={() => stepSize(1)}
            className="w-7 h-full rounded-r-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>

          {openPopover === 'size' && (
            <div
              className="absolute left-0 top-10 w-32 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1 z-40"
              style={{ boxShadow: 'var(--shadow-float)' }}
            >
              {FONT_SIZE_STEPS.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    onApplyFontSizePx(sz)
                    setOpenPopover(null)
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between cursor-pointer tabular-nums ${
                    sz === activeFontSizePx
                      ? 'bg-[var(--word-soft)] text-[var(--word-strong)] font-semibold'
                      : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
                  }`}
                >
                  <span>{sz} px</span>
                  <span className="text-[10px] text-[var(--ink-subtle)]">
                    {sz === 16 ? 'Base' : sz >= 24 ? 'Grande' : ''}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="w-px h-5 bg-[var(--border-hairline)] mx-0.5 hidden sm:inline-block" />

        {/* B / I / U / S */}
        <button
          type="button"
          title="Negrita (Ctrl+B)"
          aria-label="Negrita"
          aria-pressed={bold}
          onClick={() => onExecInline('bold')}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            bold
              ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
              : 'text-[var(--ink)] hover:bg-[var(--surface-card)]'
          }`}
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Cursiva (Ctrl+I)"
          aria-label="Cursiva"
          aria-pressed={italic}
          onClick={() => onExecInline('italic')}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            italic
              ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
              : 'text-[var(--ink)] hover:bg-[var(--surface-card)]'
          }`}
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Subrayado (Ctrl+U)"
          aria-label="Subrayado"
          aria-pressed={underline}
          onClick={() => onExecInline('underline')}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            underline
              ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
              : 'text-[var(--ink)] hover:bg-[var(--surface-card)]'
          }`}
        >
          <Underline className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Tachado"
          aria-label="Tachado"
          aria-pressed={strike}
          onClick={() => onExecInline('strikeThrough')}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer hidden sm:flex ${
            strike
              ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
              : 'text-[var(--ink)] hover:bg-[var(--surface-card)]'
          }`}
        >
          <Strikethrough className="w-3.5 h-3.5" />
        </button>

        {/* Color & Highlight */}
        <div className="relative">
          <button
            type="button"
            title="Color de texto y resaltado"
            aria-label="Color y resaltado"
            aria-expanded={openPopover === 'color'}
            onClick={() =>
              setOpenPopover((p) => (p === 'color' ? null : 'color'))
            }
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              openPopover === 'color'
                ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                : 'text-[var(--ink)] hover:bg-[var(--surface-card)]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
          </button>

          {openPopover === 'color' && (
            <div
              className="absolute left-0 top-10 w-52 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2 z-40 space-y-1.5"
              style={{ boxShadow: 'var(--shadow-float)' }}
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)] px-1">
                Color y resaltado
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={`${c.mode}-${c.label}`}
                    type="button"
                    title={c.label}
                    onClick={() => {
                      onExecInline(
                        c.mode === 'fore' ? 'foreColor' : 'hiliteColor',
                        c.value,
                      )
                      setOpenPopover(null)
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

        <span className="w-px h-5 bg-[var(--border-hairline)] mx-0.5 hidden md:inline-block" />

        {/* Alignment & Lists */}
        <div className="inline-flex items-center gap-0.5">
          {(
            [
              { id: 'left' as TextAlign, label: 'Izquierda', icon: AlignLeft },
              { id: 'center' as TextAlign, label: 'Centro', icon: AlignCenter },
              { id: 'right' as TextAlign, label: 'Derecha', icon: AlignRight },
              { id: 'justify' as TextAlign, label: 'Justificado', icon: AlignJustify },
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
                onClick={() => onChangeAlign(al.id)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--surface-card)] text-[var(--word-strong)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            )
          })}
        </div>

        <button
          type="button"
          title="Lista con viñetas"
          aria-label="Lista con viñetas"
          onClick={() => onExecInline('insertUnorderedList')}
          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--ink)] cursor-pointer"
        >
          <List className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          title="Lista numerada"
          aria-label="Lista numerada"
          onClick={() => onExecInline('insertOrderedList')}
          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--ink)] cursor-pointer hidden md:flex"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          title="Quitar formato"
          aria-label="Quitar formato"
          onClick={() => onExecInline('removeFormat')}
          className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-card)] hover:text-[var(--ink)] cursor-pointer hidden lg:flex"
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right actions: Convertir / Dividir / + Insertar recurso SCORM */}
      <div className="flex items-center gap-1.5">
        {activeBlockId && (
          <div className="relative">
            <button
              type="button"
              aria-expanded={openPopover === 'convert'}
              onClick={() =>
                setOpenPopover((p) => (p === 'convert' ? null : 'convert'))
              }
              title="Convertir bloque actual en recurso interactivo"
              className={`h-8 px-2.5 rounded-full inline-flex items-center gap-1 text-xs font-medium border transition-colors cursor-pointer ${
                openPopover === 'convert'
                  ? 'bg-[var(--word-soft)] text-[var(--word-strong)] border-[var(--word-strong)]/40'
                  : 'bg-[var(--surface-card)] text-[var(--ink-muted)] border-[var(--border-hairline)] hover:text-[var(--word-strong)]'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Convertir</span>
            </button>

            <AnimatePresence>
              {openPopover === 'convert' && (
                <motion.div
                  initial={{ opacity: 0, y: 4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 top-10 w-52 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1.5 z-40"
                  style={{ boxShadow: 'var(--shadow-float)' }}
                >
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                    Convertir en interactivo
                  </div>
                  {CONVERT_ITEMS.map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      onClick={() => {
                        setOpenPopover(null)
                        onConvertActiveBlock(item.kind)
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-xs font-medium text-[var(--ink)] cursor-pointer"
                    >
                      {item.label}
                    </button>
                  ))}

                  {canSplitAtActiveBlock && (
                    <>
                      <div className="my-1 h-px bg-[var(--border-hairline)]" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpenPopover(null)
                          onSplitAtActiveBlock()
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-[var(--moodle-soft)] hover:text-[var(--moodle-strong)] text-xs font-medium text-[var(--ink)] flex items-center gap-2 cursor-pointer"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>Nueva pantalla SCORM aquí</span>
                      </button>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <div className="relative">
          <button
            type="button"
            aria-expanded={openPopover === 'insert'}
            aria-haspopup="menu"
            onClick={() =>
              setOpenPopover((p) => (p === 'insert' ? null : 'insert'))
            }
            className="h-8 px-3 rounded-full inline-flex items-center gap-1.5 bg-[var(--word-btn)] hover:bg-[var(--word-btn-hover)] text-white text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Insertar</span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${
                openPopover === 'insert' ? 'rotate-180' : ''
              }`}
            />
          </button>

          <AnimatePresence>
            {openPopover === 'insert' && (
              <motion.div
                role="menu"
                aria-label="Insertar elemento SCORM"
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.97 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 top-10 w-72 sm:w-80 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-2 z-40 grid grid-cols-1 gap-1 max-h-[65dvh] overflow-y-auto"
                style={{ boxShadow: 'var(--shadow-float)' }}
              >
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                  Recursos interactivos y Moodle
                </div>
                {INSERT_ITEMS.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenPopover(null)
                      onInsertResource(item.kind)
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-[var(--surface-sunken)] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--ink)]">
                        {item.label}
                      </div>
                      <div className="text-[10.5px] text-[var(--ink-subtle)] truncate">
                        {item.hint}
                      </div>
                    </div>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
