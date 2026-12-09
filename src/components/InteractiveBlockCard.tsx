import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  GalleryHorizontalEnd,
  ImagePlus,
  Layers2,
  ListOrdered,
  PanelTop,
  Pencil,
  Plus,
  RotateCw,
  Scissors,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  buildInteractiveHtml,
  computeInteractiveWordCount,
  summarizeInteractiveText,
  type InteractiveTargetKind,
} from '../lib/interactiveConverter'
import { escapeHtmlText, makeId } from '../lib/docxAnalyzer'
import type { ContentBlock, InteractiveItem, MediaKind } from '../types/course'

interface InteractiveBlockCardProps {
  block: ContentBlock
  headingFont?: string
  bodyFont?: string
  onUpdateBlock: (nextBlock: ContentBlock, undoLabel?: string) => void
  onCaptureUndoSnapshot: () => void
  onCommitUndoSnapshot: (label: string) => void
  onConvertToInteractive: (targetKind: InteractiveTargetKind) => void
  onRevertToBlocks: () => void
  onDeleteBlock: () => void
  onSplitHere?: () => void
}

const MAX_MEDIA_BYTES = 20 * 1024 * 1024 // 20 MB browser/SCORM safe ceiling
const MAX_SLIDE_IMG_BYTES = 10 * 1024 * 1024

const INTERACTIVE_TARGET_OPTIONS: Array<{
  kind: InteractiveTargetKind
  label: string
  description: string
}> = [
  { kind: 'carousel', label: 'Carrusel', description: 'Diapositivas con navegación' },
  { kind: 'accordion', label: 'Acordeón', description: 'Apartados desplegables' },
  { kind: 'tabs', label: 'Pestañas', description: 'Contenido organizado en tabs' },
  { kind: 'flashcards', label: 'Flashcards', description: 'Tarjetas frente / reverso' },
  { kind: 'timeline', label: 'Línea de tiempo', description: 'Secuencia paso a paso' },
]

function getKindMeta(block: ContentBlock): {
  label: string
  unitSingular: string
  unitPlural: string
  icon: React.ReactNode
} {
  switch (block.kind) {
    case 'carousel':
      return {
        label: 'Carrusel',
        unitSingular: 'diapositiva',
        unitPlural: 'diapositivas',
        icon: <GalleryHorizontalEnd className="w-3.5 h-3.5" />,
      }
    case 'accordion':
      return {
        label: 'Acordeón',
        unitSingular: 'apartado',
        unitPlural: 'apartados',
        icon: <ChevronsUpDown className="w-3.5 h-3.5" />,
      }
    case 'tabs':
      return {
        label: 'Pestañas',
        unitSingular: 'pestaña',
        unitPlural: 'pestañas',
        icon: <PanelTop className="w-3.5 h-3.5" />,
      }
    case 'flashcards':
      return {
        label: 'Flashcards',
        unitSingular: 'tarjeta',
        unitPlural: 'tarjetas',
        icon: <Layers2 className="w-3.5 h-3.5" />,
      }
    case 'timeline':
      return {
        label: 'Línea de tiempo',
        unitSingular: 'paso',
        unitPlural: 'pasos',
        icon: <ListOrdered className="w-3.5 h-3.5" />,
      }
    case 'media': {
      const mIcon =
        block.mediaKind === 'audio' ? (
          <FileAudio className="w-3.5 h-3.5" />
        ) : block.mediaKind === 'video' ? (
          <FileVideo className="w-3.5 h-3.5" />
        ) : (
          <FileImage className="w-3.5 h-3.5" />
        )
      return {
        label: 'Multimedia',
        unitSingular: 'archivo',
        unitPlural: 'archivos',
        icon: mIcon,
      }
    }
    default:
      return {
        label: 'Bloque',
        unitSingular: 'elemento',
        unitPlural: 'elementos',
        icon: <Layers2 className="w-3.5 h-3.5" />,
      }
  }
}

function detectMediaKind(file: File): MediaKind | null {
  const mime = file.type.toLowerCase()
  const name = file.name.toLowerCase()
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|avif)$/.test(name)) {
    return 'image'
  }
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|weba)$/.test(name)) {
    return 'audio'
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|ogv|mov)$/.test(name)) {
    return 'video'
  }
  return null
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('No se pudo leer el archivo seleccionado.'))
      }
    }
    reader.onerror = () => reject(new Error('Error al leer el archivo local.'))
    reader.readAsDataURL(file)
  })
}

export function InteractiveBlockCard({
  block,
  headingFont,
  bodyFont,
  onUpdateBlock,
  onCaptureUndoSnapshot,
  onCommitUndoSnapshot,
  onConvertToInteractive,
  onRevertToBlocks,
  onDeleteBlock,
  onSplitHere,
}: InteractiveBlockCardProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [convertOpen, setConvertOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [openAccordionId, setOpenAccordionId] = useState<string | null>(
    () => block.items?.[0]?.id ?? null,
  )
  const [isFlipped, setIsFlipped] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)

  const convertMenuRef = useRef<HTMLDivElement>(null)
  const slideImageInputRef = useRef<HTMLInputElement>(null)
  const mediaFileInputRef = useRef<HTMLInputElement>(null)
  const textSessionActiveRef = useRef(false)
  const textSessionSigRef = useRef('')
  const menuId = useId()

  const items = block.items ?? []
  const safeIdx = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0
  const activeItem = items[safeIdx]
  const meta = getKindMeta(block)

  useEffect(() => {
    if (!convertOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (
        convertMenuRef.current &&
        !convertMenuRef.current.contains(e.target as Node)
      ) {
        setConvertOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConvertOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [convertOpen])

  const getEditSig = (b: ContentBlock) =>
    JSON.stringify({
      items: b.items ?? [],
      mediaTitle: b.mediaTitle ?? '',
      mediaCaption: b.mediaCaption ?? '',
    })

  const handleTextFocus = () => {
    if (!textSessionActiveRef.current) {
      textSessionActiveRef.current = true
      textSessionSigRef.current = getEditSig(block)
      onCaptureUndoSnapshot()
    }
  }

  const handleTextBlur = () => {
    if (!textSessionActiveRef.current) return
    const currentSig = getEditSig(block)
    textSessionActiveRef.current = false
    if (currentSig !== textSessionSigRef.current) {
      onCommitUndoSnapshot(`${meta.label} actualizado`)
    }
  }

  const updateItems = (nextItems: InteractiveItem[], undoLabel?: string) => {
    const nextBlock: ContentBlock = {
      ...block,
      items: nextItems,
      text: summarizeInteractiveText(block.kind, nextItems, block.text),
      html: buildInteractiveHtml(block.kind, nextItems, block.text),
      wordCount: computeInteractiveWordCount(nextItems),
    }
    onUpdateBlock(nextBlock, undoLabel)
  }

  const patchItem = (
    itemId: string,
    patch: Partial<InteractiveItem>,
    undoLabel?: string,
  ) => {
    const nextItems = items.map((it) => (it.id === itemId ? { ...it, ...patch } : it))
    updateItems(nextItems, undoLabel)
  }

  const addItem = () => {
    const n = items.length + 1
    let newItem: InteractiveItem
    if (block.kind === 'carousel') {
      newItem = {
        id: makeId('item'),
        badge: `Paso ${n}`,
        title: `Diapositiva ${n}`,
        body: 'Escribe aquí la idea principal de esta diapositiva.',
      }
    } else if (block.kind === 'accordion') {
      newItem = {
        id: makeId('item'),
        title: `Apartado ${n}`,
        body: 'Añade aquí la explicación desplegable para el alumnado.',
      }
    } else if (block.kind === 'tabs') {
      newItem = {
        id: makeId('item'),
        title: `Pestaña ${n}`,
        body: 'Contenido detallado correspondiente a esta pestaña.',
      }
    } else if (block.kind === 'flashcards') {
      newItem = {
        id: makeId('item'),
        badge: `Tarjeta ${n}`,
        title: `Concepto ${n}`,
        body: 'Definición o respuesta en el reverso de la tarjeta.',
      }
    } else {
      newItem = {
        id: makeId('item'),
        badge: `Paso ${n}`,
        title: `Etapa ${n}`,
        body: 'Describe este hito de la línea de tiempo.',
      }
    }

    const nextItems = [...items, newItem]
    updateItems(nextItems, `${meta.unitSingular} añadido`)
    setActiveIndex(nextItems.length - 1)
    setOpenAccordionId(newItem.id)
    setIsFlipped(false)
    setIsEditing(true)
  }

  const removeItem = (itemId: string) => {
    if (items.length <= 1) return
    const idx = items.findIndex((it) => it.id === itemId)
    const nextItems = items.filter((it) => it.id !== itemId)
    updateItems(nextItems, `${meta.unitSingular} eliminado`)
    if (safeIdx >= nextItems.length) {
      setActiveIndex(Math.max(0, nextItems.length - 1))
    } else if (idx < safeIdx) {
      setActiveIndex(Math.max(0, safeIdx - 1))
    }
    setIsFlipped(false)
  }

  const handleSlideImageUpload = async (file: File | undefined, itemId: string) => {
    if (!file) return
    setMediaError(null)
    if (!file.type.startsWith('image/')) {
      setMediaError('Selecciona un archivo de imagen válido (.png, .jpg, .webp, .svg).')
      return
    }
    if (file.size > MAX_SLIDE_IMG_BYTES) {
      setMediaError('La imagen de diapositiva supera el máximo de 10 MB.')
      return
    }
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
      patchItem(
        itemId,
        { imageSrc: dataUrl, imageAlt: alt || 'Imagen de diapositiva' },
        'Imagen adjuntada a diapositiva',
      )
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'No se pudo cargar la imagen.')
    }
  }

  const updateMediaBlock = (
    patch: Partial<Pick<ContentBlock, 'mediaKind' | 'mediaSrc' | 'mediaTitle' | 'mediaCaption'>>,
    undoLabel?: string,
  ) => {
    const mediaKind = patch.mediaKind ?? block.mediaKind ?? 'image'
    const mediaSrc = patch.mediaSrc !== undefined ? patch.mediaSrc : block.mediaSrc ?? ''
    const mediaTitle =
      patch.mediaTitle !== undefined ? patch.mediaTitle : block.mediaTitle ?? ''
    const mediaCaption =
      patch.mediaCaption !== undefined ? patch.mediaCaption : block.mediaCaption ?? ''

    const text =
      [mediaTitle.trim(), mediaCaption.trim()].filter(Boolean).join(' — ') ||
      'Recurso multimedia'
    const safeTitle = escapeHtmlText(mediaTitle.trim() || 'Recurso multimedia')
    const safeCaption = escapeHtmlText(mediaCaption.trim())
    const html = safeCaption
      ? `<p><strong>${safeTitle}</strong>: ${safeCaption}</p>`
      : `<p><strong>${safeTitle}</strong></p>`

    onUpdateBlock(
      {
        ...block,
        mediaKind,
        mediaSrc,
        mediaTitle,
        mediaCaption,
        text,
        html,
        wordCount: computeInteractiveWordCount(undefined, `${mediaTitle} ${mediaCaption}`),
      },
      undoLabel,
    )
  }

  const handleLocalMediaFile = async (file: File | undefined) => {
    if (!file) return
    setMediaError(null)
    const kind = detectMediaKind(file)
    if (!kind) {
      setMediaError(
        'Formato no compatible. Usa imagen (.png/.jpg/.webp), audio (.mp3/.wav/.ogg) o vídeo (.mp4/.webm).',
      )
      return
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setMediaError('El archivo supera el límite recomendado de 20 MB para paquetes SCORM.')
      return
    }
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
      const nextTitle =
        !block.mediaTitle || block.mediaTitle === 'Recurso multimedia'
          ? cleanName || 'Recurso multimedia'
          : block.mediaTitle
      updateMediaBlock(
        {
          mediaKind: kind,
          mediaSrc: dataUrl,
          mediaTitle: nextTitle,
        },
        kind === 'audio'
          ? 'Audio local insertado'
          : kind === 'video'
            ? 'Vídeo local insertado'
            : 'Imagen local insertada',
      )
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'No se pudo cargar el archivo multimedia.',
      )
    }
  }

  const stepPrev = () => {
    setIsFlipped(false)
    setActiveIndex((prev) => Math.max(0, prev - 1))
  }

  const stepNext = () => {
    setIsFlipped(false)
    setActiveIndex((prev) => Math.min(Math.max(0, items.length - 1), prev + 1))
  }

  const countLabel =
    block.kind === 'media'
      ? block.mediaKind === 'audio'
        ? 'Audio'
        : block.mediaKind === 'video'
          ? 'Vídeo'
          : 'Imagen'
      : `${items.length} ${items.length === 1 ? meta.unitSingular : meta.unitPlural}`

  return (
    <div
      className="relative rounded-[22px] border border-[var(--border-hairline)] bg-[var(--surface-base)] transition-colors"
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      {/* Tactile Google Material 3 Block Header */}
      <div className="px-3.5 py-2.5 bg-[var(--surface-sunken)]/75 border-b border-[var(--border-hairline)] rounded-t-[21px] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] text-xs font-semibold shrink-0">
            {meta.icon}
            <span>{meta.label}</span>
          </span>
          <span className="text-[11px] font-medium text-[var(--ink-subtle)] tabular-nums truncate">
            {countLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            aria-pressed={isEditing}
            onClick={() => {
              if (isEditing) handleTextBlur()
              setIsEditing((prev) => !prev)
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer min-h-[32px] border ${
              isEditing
                ? 'bg-[var(--word-btn)] text-white border-transparent'
                : 'bg-[var(--surface-card)] text-[var(--ink)] border-[var(--border-hairline)] hover:bg-[var(--surface-tonal)]'
            }`}
          >
            {isEditing ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Listo</span>
              </>
            ) : (
              <>
                <Pencil className="w-3 h-3" />
                <span>Editar</span>
              </>
            )}
          </button>

          {/* Convert to... dropdown */}
          <div className="sm:relative" ref={convertMenuRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={convertOpen}
              aria-controls={menuId}
              onClick={() => setConvertOpen((open) => !open)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-tonal)] text-xs font-medium text-[var(--ink)] transition-colors cursor-pointer min-h-[32px]"
            >
              <span>Convertir a...</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--ink-muted)] transition-transform ${
                  convertOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence>
              {convertOpen && (
                <motion.div
                  id={menuId}
                  role="menu"
                  initial={{ opacity: 0, y: 4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: 0.14 }}
                  className="absolute left-3 right-3 sm:left-auto sm:right-0 sm:w-60 mt-1.5 z-40 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1.5"
                  style={{ boxShadow: 'var(--shadow-float)' }}
                >
                  <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                    Formato interactivo
                  </div>
                  {INTERACTIVE_TARGET_OPTIONS.map((opt) => {
                    const isCurrent = block.kind === opt.kind
                    return (
                      <button
                        key={opt.kind}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setConvertOpen(false)
                          if (!isCurrent) onConvertToInteractive(opt.kind)
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--word-soft)] text-[var(--word-strong)] font-semibold'
                            : 'text-[var(--ink)] hover:bg-[var(--surface-sunken)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate">{opt.label}</div>
                          <div className="text-[10.5px] text-[var(--ink-subtle)] truncate font-normal">
                            {opt.description}
                          </div>
                        </div>
                        {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    )
                  })}

                  <div className="my-1 h-px bg-[var(--border-hairline)]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConvertOpen(false)
                      onRevertToBlocks()
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-xl flex items-center gap-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span>Revertir a texto normal</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {onSplitHere && (
            <button
              type="button"
              aria-label="Dividir nueva sección desde este bloque"
              title="Dividir nueva sección desde aquí"
              onClick={onSplitHere}
              className="lg:hidden min-w-[32px] min-h-[32px] p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--moodle-strong)] hover:bg-[var(--moodle-soft)] transition-colors flex items-center justify-center cursor-pointer"
            >
              <Scissors className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            aria-label="Eliminar bloque interactivo"
            onClick={onDeleteBlock}
            className="min-w-[32px] min-h-[32px] p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors flex items-center justify-center cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Content Body */}
      <div className="p-3.5 sm:p-4 space-y-3">
        {mediaError && (
          <div
            role="alert"
            className="rounded-xl bg-[var(--danger-soft)] border border-[color-mix(in_srgb,var(--danger)_25%,transparent)] px-3 py-2 text-xs text-[var(--danger)] flex items-center justify-between gap-2"
          >
            <span>{mediaError}</span>
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => setMediaError(null)}
              className="p-1 rounded-full hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 1. CAROUSEL */}
        {block.kind === 'carousel' && activeItem && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                {activeItem.badge ? (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--moodle-soft)] text-[var(--moodle-strong)] text-[11px] font-semibold">
                    {activeItem.badge}
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-[var(--ink-subtle)] uppercase tracking-wider">
                    Diapositiva {safeIdx + 1}
                  </span>
                )}
                <span className="text-xs font-medium text-[var(--ink-subtle)] tabular-nums">
                  {safeIdx + 1} / {items.length}
                </span>
              </div>

              <h4
                className="text-base sm:text-lg font-bold text-[var(--ink)] tracking-tight"
                style={headingFont ? { fontFamily: headingFont } : undefined}
              >
                {activeItem.title}
              </h4>

              {activeItem.body && (
                <p
                  className="text-sm text-[var(--ink-muted)] leading-relaxed whitespace-pre-line"
                  style={bodyFont ? { fontFamily: bodyFont } : undefined}
                >
                  {activeItem.body}
                </p>
              )}

              {activeItem.imageSrc && (
                <figure className="pt-1">
                  <img
                    src={activeItem.imageSrc}
                    alt={activeItem.imageAlt || activeItem.title}
                    className="max-w-full max-h-[260px] mx-auto rounded-xl border border-[var(--border-hairline)] object-contain"
                  />
                </figure>
              )}
            </div>

            {/* Carousel Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Diapositiva anterior"
                disabled={safeIdx === 0}
                onClick={stepPrev}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)] disabled:opacity-40 text-xs font-medium text-[var(--ink)] transition-colors cursor-pointer min-h-[34px]"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Anterior</span>
              </button>

              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                {items.map((it, idx) => {
                  const active = idx === safeIdx
                  return (
                    <button
                      key={it.id}
                      type="button"
                      aria-label={`Ir a diapositiva ${idx + 1}: ${it.title}`}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setActiveIndex(idx)}
                      className={`h-7 min-w-[28px] px-2 rounded-full text-xs font-semibold tabular-nums transition-all cursor-pointer ${
                        active
                          ? 'bg-[var(--word-btn)] text-white shadow-2xs'
                          : 'bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)]'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                aria-label="Siguiente diapositiva"
                disabled={safeIdx >= items.length - 1}
                onClick={stepNext}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)] disabled:opacity-40 text-xs font-medium text-[var(--ink)] transition-colors cursor-pointer min-h-[34px]"
              >
                <span className="hidden sm:inline">Siguiente</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {isEditing && (
              <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 space-y-3">
                <input
                  ref={slideImageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    void handleSlideImageUpload(file, activeItem.id)
                    e.target.value = ''
                  }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                      Etiqueta (opcional)
                    </label>
                    <input
                      type="text"
                      value={activeItem.badge ?? ''}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      onChange={(e) =>
                        patchItem(activeItem.id, { badge: e.target.value })
                      }
                      placeholder={`Paso ${safeIdx + 1}`}
                      className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                      Título de la diapositiva
                    </label>
                    <input
                      type="text"
                      value={activeItem.title}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      onChange={(e) =>
                        patchItem(activeItem.id, { title: e.target.value })
                      }
                      className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                    Contenido de la diapositiva
                  </label>
                  <textarea
                    rows={3}
                    value={activeItem.body}
                    onFocus={handleTextFocus}
                    onBlur={handleTextBlur}
                    onChange={(e) =>
                      patchItem(activeItem.id, { body: e.target.value })
                    }
                    className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => slideImageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-xs font-medium text-[var(--ink)] transition-colors cursor-pointer min-h-[34px]"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>
                        {activeItem.imageSrc ? 'Cambiar imagen' : 'Adjuntar imagen'}
                      </span>
                    </button>
                    {activeItem.imageSrc && (
                      <button
                        type="button"
                        onClick={() =>
                          patchItem(
                            activeItem.id,
                            { imageSrc: undefined, imageAlt: undefined },
                            'Imagen de diapositiva quitada',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer min-h-[34px]"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Quitar imagen</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(activeItem.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer min-h-[34px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={addItem}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:bg-[var(--word-container)] text-xs font-semibold transition-colors cursor-pointer min-h-[34px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Añadir diapositiva</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. ACCORDION */}
        {block.kind === 'accordion' && (
          <div className="space-y-2">
            {items.map((item, idx) => {
              const isOpen = openAccordionId === item.id
              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
                >
                  {isEditing ? (
                    <div className="p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[var(--ink-subtle)] tabular-nums">
                          Apartado {idx + 1}
                        </span>
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Eliminar</span>
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        aria-label={`Título del apartado ${idx + 1}`}
                        value={item.title}
                        onFocus={handleTextFocus}
                        onBlur={handleTextBlur}
                        onChange={(e) => patchItem(item.id, { title: e.target.value })}
                        className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                      />
                      <textarea
                        rows={2}
                        aria-label={`Contenido del apartado ${idx + 1}`}
                        value={item.body}
                        onFocus={handleTextFocus}
                        onBlur={handleTextBlur}
                        onChange={(e) => patchItem(item.id, { body: e.target.value })}
                        className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                      />
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpenAccordionId((curr) => (curr === item.id ? null : item.id))
                        }
                        className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-[var(--surface-base)] transition-colors cursor-pointer"
                      >
                        <span
                          className="text-sm font-semibold text-[var(--ink)]"
                          style={headingFont ? { fontFamily: headingFont } : undefined}
                        >
                          {item.title}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-[var(--ink-muted)] shrink-0 transition-transform ${
                            isOpen ? 'rotate-180 text-[var(--word-strong)]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-3.5 pt-1 border-t border-[var(--border-hairline)]/70 space-y-2">
                          <p
                            className="text-sm text-[var(--ink-muted)] leading-relaxed whitespace-pre-line"
                            style={bodyFont ? { fontFamily: bodyFont } : undefined}
                          >
                            {item.body}
                          </p>
                          {item.imageSrc && (
                            <img
                              src={item.imageSrc}
                              alt={item.imageAlt || item.title}
                              className="max-w-full max-h-[220px] rounded-xl border border-[var(--border-hairline)] object-contain"
                            />
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )
            })}

            {isEditing && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:bg-[var(--word-container)] text-xs font-semibold transition-colors cursor-pointer min-h-[34px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir apartado</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 3. TABS */}
        {block.kind === 'tabs' && activeItem && (
          <div className="space-y-3">
            <div
              role="tablist"
              aria-label="Pestañas de contenido"
              className="flex flex-wrap items-center gap-1.5 p-1 rounded-2xl bg-[var(--surface-sunken)] border border-[var(--border-hairline)]"
            >
              {items.map((item, idx) => {
                const selected = idx === safeIdx
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveIndex(idx)}
                    className={`px-3 py-1.5 rounded-xl text-xs transition-all cursor-pointer min-h-[32px] max-w-full truncate ${
                      selected
                        ? 'bg-[var(--surface-card)] text-[var(--word-strong)] font-semibold shadow-2xs border border-[var(--border-hairline)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
                    }`}
                  >
                    {item.title}
                  </button>
                )
              })}
            </div>

            {isEditing ? (
              <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                    Nombre de la pestaña {safeIdx + 1}
                  </label>
                  <input
                    type="text"
                    value={activeItem.title}
                    onFocus={handleTextFocus}
                    onBlur={handleTextBlur}
                    onChange={(e) =>
                      patchItem(activeItem.id, { title: e.target.value })
                    }
                    className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                    Contenido de la pestaña
                  </label>
                  <textarea
                    rows={3}
                    value={activeItem.body}
                    onFocus={handleTextFocus}
                    onBlur={handleTextBlur}
                    onChange={(e) =>
                      patchItem(activeItem.id, { body: e.target.value })
                    }
                    className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItem(activeItem.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer min-h-[34px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar pestaña</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={addItem}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:bg-[var(--word-container)] text-xs font-semibold transition-colors cursor-pointer min-h-[34px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Añadir pestaña</span>
                  </button>
                </div>
              </div>
            ) : (
              <div
                role="tabpanel"
                className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-2"
              >
                <p
                  className="text-sm text-[var(--ink-muted)] leading-relaxed whitespace-pre-line"
                  style={bodyFont ? { fontFamily: bodyFont } : undefined}
                >
                  {activeItem.body}
                </p>
                {activeItem.imageSrc && (
                  <img
                    src={activeItem.imageSrc}
                    alt={activeItem.imageAlt || activeItem.title}
                    className="max-w-full max-h-[240px] rounded-xl border border-[var(--border-hairline)] object-contain"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* 4. FLASHCARDS */}
        {block.kind === 'flashcards' && activeItem && (
          <div className="space-y-3">
            <button
              type="button"
              aria-pressed={isFlipped}
              aria-label={
                isFlipped
                  ? 'Reverso de la tarjeta. Pulsa para volver al frente'
                  : 'Frente de la tarjeta. Pulsa para ver el reverso'
              }
              onClick={() => setIsFlipped((f) => !f)}
              className={`w-full text-left rounded-2xl border p-5 sm:p-6 min-h-[168px] flex flex-col justify-between transition-colors cursor-pointer ${
                isFlipped
                  ? 'bg-[var(--moodle-soft)]/55 border-[color-mix(in_srgb,var(--moodle)_36%,var(--border-hairline))]'
                  : 'bg-[var(--surface-card)] border-[var(--border-hairline)] hover:border-[var(--word-strong)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    isFlipped
                      ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)]'
                      : 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                  }`}
                >
                  {isFlipped ? 'Reverso · Respuesta' : 'Frente · Concepto'}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-subtle)]">
                  <RotateCw className="w-3 h-3" />
                  <span>Pulsa para voltear</span>
                </span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={`${activeItem.id}-${isFlipped ? 'back' : 'front'}`}
                  initial={{ opacity: 0, rotateX: -12, y: 4 }}
                  animate={{ opacity: 1, rotateX: 0, y: 0 }}
                  exit={{ opacity: 0, rotateX: 12, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="my-4 space-y-2"
                >
                  {activeItem.badge && !isFlipped && (
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                      {activeItem.badge}
                    </div>
                  )}
                  {isFlipped ? (
                    <>
                      <p
                        className="text-sm sm:text-base text-[var(--ink)] leading-relaxed whitespace-pre-line"
                        style={bodyFont ? { fontFamily: bodyFont } : undefined}
                      >
                        {activeItem.body || 'Sin texto en el reverso.'}
                      </p>
                      {activeItem.imageSrc && (
                        <img
                          src={activeItem.imageSrc}
                          alt={activeItem.imageAlt || activeItem.title}
                          className="max-w-full max-h-[180px] rounded-xl border border-[var(--border-hairline)] object-contain"
                        />
                      )}
                    </>
                  ) : (
                    <div
                      className="text-base sm:text-xl font-bold text-[var(--ink)] tracking-tight"
                      style={headingFont ? { fontFamily: headingFont } : undefined}
                    >
                      {activeItem.title}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>

              <div className="flex items-center justify-between text-[11px] text-[var(--ink-subtle)] tabular-nums">
                <span>
                  Tarjeta {safeIdx + 1} de {items.length}
                </span>
                <span>{isFlipped ? 'Ver frente' : 'Ver reverso'}</span>
              </div>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Tarjeta anterior"
                disabled={safeIdx === 0}
                onClick={stepPrev}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)] disabled:opacity-40 text-xs font-medium text-[var(--ink)] cursor-pointer min-h-[34px]"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Anterior</span>
              </button>

              <div className="flex items-center gap-1.5 flex-wrap justify-center">
                {items.map((it, idx) => (
                  <button
                    key={it.id}
                    type="button"
                    aria-label={`Ir a tarjeta ${idx + 1}`}
                    onClick={() => {
                      setActiveIndex(idx)
                      setIsFlipped(false)
                    }}
                    className={`h-7 min-w-[28px] px-2 rounded-full text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                      idx === safeIdx
                        ? 'bg-[var(--word-btn)] text-white'
                        : 'bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setIsFlipped((f) => !f)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] text-xs font-semibold cursor-pointer min-h-[28px]"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Voltear</span>
                </button>
              </div>

              <button
                type="button"
                aria-label="Siguiente tarjeta"
                disabled={safeIdx >= items.length - 1}
                onClick={stepNext}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)] disabled:opacity-40 text-xs font-medium text-[var(--ink)] cursor-pointer min-h-[34px]"
              >
                <span className="hidden sm:inline">Siguiente</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {isEditing && (
              <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                      Etiqueta (opcional)
                    </label>
                    <input
                      type="text"
                      value={activeItem.badge ?? ''}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      onChange={(e) =>
                        patchItem(activeItem.id, { badge: e.target.value })
                      }
                      placeholder={`Tarjeta ${safeIdx + 1}`}
                      className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                      Frente (concepto o pregunta)
                    </label>
                    <input
                      type="text"
                      value={activeItem.title}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      onChange={(e) =>
                        patchItem(activeItem.id, { title: e.target.value })
                      }
                      className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                    Reverso (definición o respuesta)
                  </label>
                  <textarea
                    rows={3}
                    value={activeItem.body}
                    onFocus={handleTextFocus}
                    onBlur={handleTextBlur}
                    onChange={(e) =>
                      patchItem(activeItem.id, { body: e.target.value })
                    }
                    className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)] leading-relaxed"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItem(activeItem.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer min-h-[34px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar tarjeta</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={addItem}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:bg-[var(--word-container)] text-xs font-semibold transition-colors cursor-pointer min-h-[34px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Añadir tarjeta</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. TIMELINE */}
        {block.kind === 'timeline' && (
          <div className="space-y-3">
            <div className="relative pl-6 space-y-3 before:content-[''] before:absolute before:left-[11px] before:top-3 before:bottom-3 before:w-px before:bg-[var(--border-strong)]">
              {items.map((item, idx) => (
                <div key={item.id} className="relative">
                  <span className="absolute -left-6 top-3 w-6 h-6 rounded-full bg-[var(--word-btn)] text-white text-[11px] font-bold flex items-center justify-center tabular-nums ring-4 ring-[var(--surface-base)]">
                    {idx + 1}
                  </span>
                  <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 space-y-2">
                    {isEditing ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[var(--ink-subtle)]">
                            Paso {idx + 1}
                          </span>
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Eliminar</span>
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            aria-label={`Etiqueta del paso ${idx + 1}`}
                            value={item.badge ?? `Paso ${idx + 1}`}
                            onFocus={handleTextFocus}
                            onBlur={handleTextBlur}
                            onChange={(e) =>
                              patchItem(item.id, { badge: e.target.value })
                            }
                            placeholder={`Paso ${idx + 1}`}
                            className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-1.5 text-xs text-[var(--ink)]"
                          />
                          <input
                            type="text"
                            aria-label={`Título del paso ${idx + 1}`}
                            value={item.title}
                            onFocus={handleTextFocus}
                            onBlur={handleTextBlur}
                            onChange={(e) =>
                              patchItem(item.id, { title: e.target.value })
                            }
                            className="sm:col-span-2 rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
                          />
                        </div>
                        <textarea
                          rows={2}
                          aria-label={`Descripción del paso ${idx + 1}`}
                          value={item.body}
                          onFocus={handleTextFocus}
                          onBlur={handleTextBlur}
                          onChange={(e) =>
                            patchItem(item.id, { body: e.target.value })
                          }
                          className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-1.5 text-xs text-[var(--ink)] leading-relaxed"
                        />
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          {item.badge && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--moodle-soft)] text-[var(--moodle-strong)] text-[11px] font-semibold">
                              {item.badge}
                            </span>
                          )}
                          <h4
                            className="text-sm font-bold text-[var(--ink)]"
                            style={headingFont ? { fontFamily: headingFont } : undefined}
                          >
                            {item.title}
                          </h4>
                        </div>
                        {item.body && (
                          <p
                            className="text-sm text-[var(--ink-muted)] leading-relaxed whitespace-pre-line"
                            style={bodyFont ? { fontFamily: bodyFont } : undefined}
                          >
                            {item.body}
                          </p>
                        )}
                        {item.imageSrc && (
                          <img
                            src={item.imageSrc}
                            alt={item.imageAlt || item.title}
                            className="max-w-full max-h-[200px] rounded-xl border border-[var(--border-hairline)] object-contain"
                          />
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {isEditing && (
              <div>
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] hover:bg-[var(--word-container)] text-xs font-semibold transition-colors cursor-pointer min-h-[34px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Añadir paso</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 6. MEDIA (Image / Audio / Video local) */}
        {block.kind === 'media' && (
          <div className="space-y-3">
            <input
              ref={mediaFileInputRef}
              type="file"
              accept="image/*,audio/*,video/*,.mp3,.wav,.ogg,.m4a,.mp4,.webm"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                void handleLocalMediaFile(f)
                e.target.value = ''
              }}
            />

            {!block.mediaSrc ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-card)] p-5 text-center space-y-3">
                <div className="flex items-center justify-center gap-2 text-[var(--word-strong)]">
                  <span className="w-9 h-9 rounded-xl bg-[var(--word-soft)] flex items-center justify-center">
                    <FileImage className="w-4 h-4" />
                  </span>
                  <span className="w-9 h-9 rounded-xl bg-[var(--moodle-soft)] text-[var(--moodle-strong)] flex items-center justify-center">
                    <FileAudio className="w-4 h-4" />
                  </span>
                  <span className="w-9 h-9 rounded-xl bg-[var(--word-soft)] flex items-center justify-center">
                    <FileVideo className="w-4 h-4" />
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[var(--ink)]">
                    Inserta imagen, audio o vídeo local
                  </div>
                  <p className="text-xs text-[var(--ink-muted)]">
                    Compatible offline dentro del paquete SCORM (.png, .jpg, .mp3, .wav, .ogg, .mp4, .webm).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => mediaFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--word-btn)] hover:bg-[var(--word-btn-hover)] text-white text-xs font-semibold transition-colors cursor-pointer min-h-[38px]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Seleccionar archivo local</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 space-y-3">
                {block.mediaTitle && (
                  <div
                    className="text-sm font-bold text-[var(--ink)]"
                    style={headingFont ? { fontFamily: headingFont } : undefined}
                  >
                    {block.mediaTitle}
                  </div>
                )}

                {block.mediaKind === 'audio' ? (
                  <div className="rounded-xl bg-[var(--surface-sunken)] p-3 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[var(--word-soft)] text-[var(--word-strong)] flex items-center justify-center shrink-0">
                      <FileAudio className="w-4 h-4" />
                    </div>
                    <audio controls src={block.mediaSrc} className="w-full" />
                  </div>
                ) : block.mediaKind === 'video' ? (
                  <video
                    controls
                    playsInline
                    src={block.mediaSrc}
                    className="w-full max-h-[360px] rounded-xl bg-black border border-[var(--border-hairline)]"
                  />
                ) : (
                  <img
                    src={block.mediaSrc}
                    alt={block.mediaTitle || block.mediaCaption || 'Imagen multimedia'}
                    className="max-w-full max-h-[360px] mx-auto rounded-xl border border-[var(--border-hairline)] object-contain"
                  />
                )}

                {block.mediaCaption && (
                  <p
                    className="text-xs text-[var(--ink-muted)] leading-relaxed"
                    style={bodyFont ? { fontFamily: bodyFont } : undefined}
                  >
                    {block.mediaCaption}
                  </p>
                )}
              </div>
            )}

            {(isEditing || !block.mediaSrc) && (
              <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                      Título del recurso
                    </label>
                    <input
                      type="text"
                      value={block.mediaTitle ?? ''}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      onChange={(e) => updateMediaBlock({ mediaTitle: e.target.value })}
                      placeholder="Título visible en Moodle"
                      className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--ink-subtle)] mb-1">
                      Descripción o pie (opcional)
                    </label>
                    <input
                      type="text"
                      value={block.mediaCaption ?? ''}
                      onFocus={handleTextFocus}
                      onBlur={handleTextBlur}
                      onChange={(e) =>
                        updateMediaBlock({ mediaCaption: e.target.value })
                      }
                      placeholder="Explicación o contexto breve"
                      className="w-full rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-2 text-xs text-[var(--ink)]"
                    />
                  </div>
                </div>

                {block.mediaSrc && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => mediaFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-xs font-medium text-[var(--ink)] transition-colors cursor-pointer min-h-[34px]"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Cambiar archivo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateMediaBlock(
                          { mediaSrc: '' },
                          'Archivo multimedia quitado',
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer min-h-[34px]"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Quitar archivo</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
