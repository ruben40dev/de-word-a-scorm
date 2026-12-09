import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { MotionConfig, motion } from 'motion/react'
import {
  AlertTriangle,
  CloudCheck,
  Download,
  FilePlus2,
  Moon,
  Play,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { BrandMark } from './components/BrandMark'
import type { ResourceCreateKind } from './components/SectionCanvas'
import { StudioSidebar } from './components/StudioSidebar'
import { UndoToast, type UndoItem } from './components/UndoToast'
import { UploadDropzone } from './components/UploadDropzone'
import { replaceAllInCourse } from './lib/courseSearch'
import {
  countWords,
  createSampleProject,
  makeId,
  mergeSectionWithPrevious,
  parseDocxFile,
  recomputeSection,
  resegmentPreservingQuizzes,
  sanitizeHtml,
  splitSectionAtBlock,
} from './lib/docxAnalyzer'
import {
  convertBlocksToInteractive,
  createInteractiveBlock,
  revertInteractiveToBlocks,
  type InteractiveTargetKind,
} from './lib/interactiveConverter'
import { microSfx } from './lib/microSfx'
import { createQuestionTemplate } from './lib/quizTemplates'
import { extractInnerContent } from './lib/proseFormatting'
import {
  parseScormZipFile,
  type ScormImportDiagnostic,
} from './lib/scormImporter'
import { normalizeScormSettings } from './lib/scormThemes'
import {
  loadSavedProject,
  loadThemePreference,
  saveProjectLocally,
  saveThemePreference,
} from './lib/storage'
import type {
  ContentBlock,
  CourseProject,
  CourseSection,
  QuizQuestion,
  ScormSettings,
  SplitMode,
} from './types/course'

const SectionCanvas = lazy(() =>
  import('./components/SectionCanvas').then((m) => ({
    default: m.SectionCanvas,
  })),
)
const MoodleSimulatorModal = lazy(() =>
  import('./components/MoodleSimulatorModal').then((m) => ({
    default: m.MoodleSimulatorModal,
  })),
)
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({
    default: m.ExportModal,
  })),
)

const MAX_UNDO_HISTORY = 35

function normalizeProject(raw: CourseProject): CourseProject {
  const settings = normalizeScormSettings(raw.settings)
  return {
    ...raw,
    settings: {
      ...settings,
      themePreset: settings.themePreset ?? 'google-clean',
      customCss: settings.customCss ?? '',
    },
  }
}

export default function App() {
  const [project, setProject] = useState<CourseProject | null>(null)
  const [savedProject, setSavedProject] = useState<CourseProject | null>(null)
  const [activeSectionId, setActiveSectionId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [importDiagnostics, setImportDiagnostics] = useState<ScormImportDiagnostic[]>([])
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference())
  const [muted, setMuted] = useState<boolean>(() => microSfx.isMuted())
  const [simulatorOpen, setSimulatorOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [undoItem, setUndoItem] = useState<UndoItem | null>(null)
  const [historyDepth, setHistoryDepth] = useState({ past: 0, future: 0 })

  const fileInputRef = useRef<HTMLInputElement>(null)
  const undoTimerRef = useRef<number | null>(null)
  const interactiveUndoSnapshotRef = useRef<CourseSection[] | null>(null)
  const projectRef = useRef<CourseProject | null>(null)
  const historyPastRef = useRef<CourseProject[]>([])
  const historyFutureRef = useRef<CourseProject[]>([])
  const lastCoalesceRef = useRef<{ key: string; at: number } | null>(null)

  useEffect(() => {
    projectRef.current = project
  }, [project])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    const metaTheme = document.querySelector('meta[name="theme-color"]')
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#131314' : '#F8FAFD')
    }
    saveThemePreference(theme)
  }, [theme])

  useEffect(() => {
    void loadSavedProject().then((stored) => {
      if (stored && stored.sections.length > 0) {
        setSavedProject(normalizeProject(stored))
      }
    })
    const warmTimer = window.setTimeout(() => {
      void import('mammoth/mammoth.browser')
      void import('jszip')
    }, 1200)
    return () => window.clearTimeout(warmTimer)
  }, [])

  useEffect(() => {
    if (!project) return
    const timer = window.setTimeout(() => {
      void saveProjectLocally(project)
      setSavedProject(project)
    }, 260)
    return () => window.clearTimeout(timer)
  }, [project])

  const dismissUndoToast = useCallback(() => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current)
      undoTimerRef.current = null
    }
    interactiveUndoSnapshotRef.current = null
    setUndoItem(null)
  }, [])

  const triggerUndoToast = useCallback((message: string, onUndo: () => void) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current)
    setUndoItem({
      id: makeId('undo'),
      message,
      onUndo,
    })
    undoTimerRef.current = window.setTimeout(() => {
      setUndoItem(null)
      undoTimerRef.current = null
    }, 5000)
  }, [])

  const toggleTheme = useCallback(() => {
    const apply = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void
    }
    if (typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(apply)
    } else {
      apply()
    }
    microSfx.playTick()
  }, [])

  const resetHistory = useCallback(() => {
    historyPastRef.current = []
    historyFutureRef.current = []
    lastCoalesceRef.current = null
    setHistoryDepth({ past: 0, future: 0 })
  }, [])

  const applyProjectMutation = useCallback(
    (
      mutator: (curr: CourseProject) => CourseProject | null,
      opts?: { skipHistory?: boolean; coalesceKey?: string },
    ) => {
      const curr = projectRef.current
      if (!curr) return
      const next = mutator(curr)
      if (!next || next === curr) return

      if (!opts?.skipHistory) {
        const now = Date.now()
        const coalesceWindow =
          opts?.coalesceKey &&
          lastCoalesceRef.current?.key === opts.coalesceKey &&
          now - lastCoalesceRef.current.at < 900

        if (!coalesceWindow || historyPastRef.current.length === 0) {
          historyPastRef.current = [
            ...historyPastRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
            curr,
          ]
        }
        lastCoalesceRef.current = opts?.coalesceKey
          ? { key: opts.coalesceKey, at: now }
          : null
        historyFutureRef.current = []
        setHistoryDepth({ past: historyPastRef.current.length, future: 0 })
      }

      projectRef.current = next
      setProject(next)
    },
    [],
  )

  const handleUndo = useCallback(() => {
    const curr = projectRef.current
    const past = historyPastRef.current
    if (!curr || past.length === 0) return

    const previous = past[past.length - 1]
    historyPastRef.current = past.slice(0, -1)
    historyFutureRef.current = [
      curr,
      ...historyFutureRef.current.slice(0, MAX_UNDO_HISTORY - 1),
    ]
    lastCoalesceRef.current = null
    setHistoryDepth({
      past: historyPastRef.current.length,
      future: historyFutureRef.current.length,
    })

    projectRef.current = previous
    setProject(previous)
    if (
      previous.sections.length > 0 &&
      !previous.sections.some((s) => s.id === activeSectionId)
    ) {
      setActiveSectionId(previous.sections[0].id)
    }
    microSfx.playUndo()
  }, [activeSectionId])

  const handleRedo = useCallback(() => {
    const curr = projectRef.current
    const future = historyFutureRef.current
    if (!curr || future.length === 0) return

    const next = future[0]
    historyFutureRef.current = future.slice(1)
    historyPastRef.current = [
      ...historyPastRef.current.slice(-(MAX_UNDO_HISTORY - 1)),
      curr,
    ]
    lastCoalesceRef.current = null
    setHistoryDepth({
      past: historyPastRef.current.length,
      future: historyFutureRef.current.length,
    })

    projectRef.current = next
    setProject(next)
    if (
      next.sections.length > 0 &&
      !next.sections.some((s) => s.id === activeSectionId)
    ) {
      setActiveSectionId(next.sections[0].id)
    }
    microSfx.playTick()
  }, [activeSectionId])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!projectRef.current || simulatorOpen || exportOpen) return
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return

      const target = e.target as HTMLElement | null
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable
      if (inEditable) return

      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        if (historyPastRef.current.length > 0) {
          e.preventDefault()
          handleUndo()
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (historyFutureRef.current.length > 0) {
          e.preventDefault()
          handleRedo()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [exportOpen, handleRedo, handleUndo, simulatorOpen])

  const activateProject = useCallback(
    (next: CourseProject) => {
      const normalized = normalizeProject(next)
      dismissUndoToast()
      resetHistory()
      projectRef.current = normalized
      setProject(normalized)
      setActiveSectionId(normalized.sections[0]?.id ?? '')
      setError(null)
      window.scrollTo({ top: 0, behavior: 'auto' })
    },
    [dismissUndoToast, resetHistory],
  )

  const handleUpdateSettings = useCallback(
    (patch: Partial<ScormSettings>) => {
      applyProjectMutation(
        (curr) => ({
          ...curr,
          settings: normalizeScormSettings({ ...curr.settings, ...patch }),
          updatedAt: Date.now(),
        }),
        { coalesceKey: 'settings' },
      )
    },
    [applyProjectMutation],
  )

  const handleGoHome = () => {
    if (project) {
      void saveProjectLocally(project)
      setSavedProject(project)
    }
    dismissUndoToast()
    resetHistory()
    setSimulatorOpen(false)
    setExportOpen(false)
    setImportDiagnostics([])
    projectRef.current = null
    setProject(null)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const handleUploadFile = async (file: File) => {
    setIsLoading(true)
    setError(null)
    try {
      if (/\.zip$/i.test(file.name)) {
        const imported = await parseScormZipFile(file)
        activateProject(imported.project)
        setImportDiagnostics(imported.diagnostics)
        microSfx.playSuccess()
      } else {
        const parsed = await parseDocxFile(file)
        activateProject(parsed)
        setImportDiagnostics([])
        microSfx.playSuccess()
      }
    } catch (err) {
      microSfx.playError()
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar el archivo seleccionado.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  const handleLoadSample = () => {
    const sample = createSampleProject()
    setImportDiagnostics([])
    activateProject(sample)
    microSfx.playSuccess()
  }

  const activeSection =
    project?.sections.find((s) => s.id === activeSectionId) ?? project?.sections[0] ?? null
  const activeIndex =
    project && activeSection
      ? project.sections.findIndex((s) => s.id === activeSection.id)
      : 0

  const updateProjectSections = (
    updater: (sections: CourseSection[]) => CourseSection[],
    opts?: { skipHistory?: boolean; coalesceKey?: string },
  ) => {
    applyProjectMutation(
      (curr) => ({
        ...curr,
        sections: updater(curr.sections),
        updatedAt: Date.now(),
      }),
      opts,
    )
  }

  const handleChangeSplitMode = (mode: SplitMode) => {
    if (!project || project.splitMode === mode) return
    const snapshot = project
    const nextSections = resegmentPreservingQuizzes(
      project.sections,
      mode,
      project.title,
    )

    applyProjectMutation((curr) => ({
      ...curr,
      splitMode: mode,
      sections: nextSections,
      updatedAt: Date.now(),
    }))
    setActiveSectionId(nextSections[0]?.id ?? '')
    microSfx.playTick()

    triggerUndoToast(`Segmentación cambiada (${nextSections.length} secciones)`, () => {
      applyProjectMutation(() => snapshot)
      setActiveSectionId(snapshot.sections[0]?.id ?? '')
      microSfx.playUndo()
    })
  }

  const handleReplaceAllInCourse = (find: string, replaceWith: string) => {
    if (!project) return
    const result = replaceAllInCourse(project.sections, find, replaceWith)
    if (result.replacedCount === 0) return

    const snapshot = project.sections
    updateProjectSections(() => result.nextSections)
    microSfx.playSuccess()
    triggerUndoToast(
      `${result.replacedCount} coincidencia${result.replacedCount === 1 ? '' : 's'} reemplazada${result.replacedCount === 1 ? '' : 's'}`,
      () => {
        updateProjectSections(() => snapshot)
        microSfx.playUndo()
      },
    )
  }

  const handleSplitAtBlock = (blockIndex: number) => {
    if (!project || !activeSection) return
    const snapshot = project.sections
    const nextSections = splitSectionAtBlock(project.sections, activeSection.id, blockIndex)
    const inserted = nextSections[activeIndex + 1]

    updateProjectSections(() => nextSections)
    if (inserted) setActiveSectionId(inserted.id)
    microSfx.playSlice()

    triggerUndoToast('Sección dividida en el punto elegido', () => {
      updateProjectSections(() => snapshot)
      setActiveSectionId(activeSection.id)
      microSfx.playUndo()
    })
  }

  const handleMergeWithPrevious = () => {
    if (!project || !activeSection || activeIndex <= 0) return
    const snapshot = project.sections
    const prevId = project.sections[activeIndex - 1].id
    const nextSections = mergeSectionWithPrevious(project.sections, activeSection.id)

    updateProjectSections(() => nextSections)
    setActiveSectionId(prevId)
    microSfx.playMerge()

    triggerUndoToast('Secciones unidas en una sola', () => {
      updateProjectSections(() => snapshot)
      setActiveSectionId(activeSection.id)
      microSfx.playUndo()
    })
  }

  const handleMoveSection = (sectionId: string, dir: -1 | 1) => {
    if (!project) return
    const idx = project.sections.findIndex((s) => s.id === sectionId)
    const target = idx + dir
    if (idx < 0 || target < 0 || target >= project.sections.length) return
    const next = [...project.sections]
    const [moved] = next.splice(idx, 1)
    next.splice(target, 0, moved)
    updateProjectSections(() => next)
    microSfx.playTick()
  }

  const handleDeleteSection = (sectionId: string) => {
    if (!project || project.sections.length <= 1) return
    const snapshot = project.sections
    const deleted = snapshot.find((s) => s.id === sectionId)
    const idx = snapshot.findIndex((s) => s.id === sectionId)
    const next = snapshot.filter((s) => s.id !== sectionId)

    updateProjectSections(() => next)
    if (activeSection?.id === sectionId) {
      const fallback = next[Math.min(idx, next.length - 1)]
      if (fallback) setActiveSectionId(fallback.id)
    }
    microSfx.playTick()

    triggerUndoToast(`Sección "${deleted?.title ?? ''}" eliminada`, () => {
      updateProjectSections(() => snapshot)
      setActiveSectionId(sectionId)
      microSfx.playUndo()
    })
  }

  const handleAddEmptySection = () => {
    if (!project) return
    const newSec: CourseSection = {
      id: makeId('sec'),
      title: `Nueva sección ${project.sections.length + 1}`,
      blocks: [
        {
          id: makeId('blk'),
          kind: 'paragraph',
          html: '<p>Escribe aquí el contenido de esta sección…</p>',
          text: 'Escribe aquí el contenido de esta sección…',
          wordCount: 7,
        },
      ],
      quiz: [],
      wordCount: 7,
      estimatedMinutes: 1,
      autoReason: 'Creada manualmente',
    }
    updateProjectSections((secs) => [...secs, newSec])
    setActiveSectionId(newSec.id)
    microSfx.playTick()
  }

  const handleDeleteBlock = (blockId: string) => {
    if (!project || !activeSection) return
    const snapshot = project.sections
    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id
          ? recomputeSection({
              ...s,
              blocks: s.blocks.filter((b) => b.id !== blockId),
            })
          : s,
      ),
    )
    microSfx.playTick()
    triggerUndoToast('Bloque eliminado', () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  const handleCaptureUndoSnapshot = () => {
    if (!project) return
    interactiveUndoSnapshotRef.current = project.sections
  }

  const handleCommitUndoSnapshot = (label: string) => {
    const snapshot = interactiveUndoSnapshotRef.current
    interactiveUndoSnapshotRef.current = null
    if (!snapshot) return
    triggerUndoToast(label, () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  const handleReplaceBlock = (
    blockId: string,
    nextBlock: ContentBlock,
    undoLabel?: string,
  ) => {
    if (!project || !activeSection) return
    const snapshot = undoLabel ? project.sections : null
    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id
          ? recomputeSection({
              ...s,
              blocks: s.blocks.map((b) => (b.id === blockId ? nextBlock : b)),
            })
          : s,
      ),
    )
    if (undoLabel && snapshot) {
      microSfx.playTick()
      triggerUndoToast(undoLabel, () => {
        updateProjectSections(() => snapshot)
        microSfx.playUndo()
      })
    }
  }

  const KIND_LABELS: Record<ResourceCreateKind | 'heading' | 'quote', string> = {
    paragraph: 'Párrafo',
    heading: 'Subtítulo',
    quote: 'Cita',
    table: 'Tabla',
    image: 'Imagen',
    carousel: 'Carrusel',
    accordion: 'Acordeón',
    tabs: 'Pestañas',
    flashcards: 'Flashcards',
    timeline: 'Línea de tiempo',
    media: 'Multimedia',
    callout: 'Aviso destacado',
    quiz: 'Pregunta Quiz',
  }

  const handleSyncSectionBlocks = (
    nextBlocks: ContentBlock[],
    undoLabel?: string,
  ) => {
    if (!project || !activeSection) return
    const snapshot = undoLabel ? project.sections : null
    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id ? recomputeSection({ ...s, blocks: nextBlocks }) : s,
      ),
    )
    if (undoLabel && snapshot) {
      microSfx.playTick()
      triggerUndoToast(undoLabel, () => {
        updateProjectSections(() => snapshot)
        microSfx.playUndo()
      })
    }
  }

  const handlePatchBlock = (
    blockId: string,
    patch: Partial<ContentBlock>,
    undoLabel?: string,
  ) => {
    if (!project || !activeSection) return
    const snapshot = undoLabel ? project.sections : null
    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id
          ? recomputeSection({
              ...s,
              blocks: s.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
            })
          : s,
      ),
    )
    if (undoLabel && snapshot) {
      microSfx.playTick()
      triggerUndoToast(undoLabel, () => {
        updateProjectSections(() => snapshot)
        microSfx.playUndo()
      })
    }
  }

  const handleMoveBlock = (blockId: string, dir: -1 | 1) => {
    if (!project || !activeSection) return
    const idx = activeSection.blocks.findIndex((b) => b.id === blockId)
    const target = idx + dir
    if (idx < 0 || target < 0 || target >= activeSection.blocks.length) return
    updateProjectSections((secs) =>
      secs.map((s) => {
        if (s.id !== activeSection.id) return s
        const nextBlocks = [...s.blocks]
        const [moved] = nextBlocks.splice(idx, 1)
        nextBlocks.splice(target, 0, moved)
        return { ...s, blocks: nextBlocks }
      }),
    )
    microSfx.playTick()
  }

  const handleDuplicateBlock = (blockId: string) => {
    if (!project || !activeSection) return
    const idx = activeSection.blocks.findIndex((b) => b.id === blockId)
    if (idx < 0) return
    const snapshot = project.sections
    const source = activeSection.blocks[idx]
    const copy: ContentBlock = {
      ...source,
      id: makeId('blk'),
      items: source.items?.map((item) => ({ ...item, id: makeId('itm') })),
    }
    updateProjectSections((secs) =>
      secs.map((s) => {
        if (s.id !== activeSection.id) return s
        const nextBlocks = [...s.blocks]
        nextBlocks.splice(idx + 1, 0, copy)
        return recomputeSection({ ...s, blocks: nextBlocks })
      }),
    )
    microSfx.playTick()
    triggerUndoToast('Bloque duplicado', () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  const handleConvertBlock = (
    blockId: string,
    targetKind:
      | InteractiveTargetKind
      | 'callout'
      | 'paragraph'
      | 'heading'
      | 'quote',
  ) => {
    if (!project || !activeSection) return
    const target = activeSection.blocks.find((b) => b.id === blockId)
    if (!target) return
    const snapshot = project.sections

    let converted: ContentBlock
    const preservedInner = extractInnerContent(target)
    if (targetKind === 'callout') {
      const text = target.text.trim() || 'Idea clave para el alumnado.'
      const html =
        target.kind === 'list'
          ? target.html
          : /^(nota|importante|consejo|recuerda|atenci[oó]n|clave|ejemplo|tip)\s*:/i.test(
                text,
              )
            ? sanitizeHtml(`<p>${preservedInner}</p>`)
            : sanitizeHtml(`<p><strong>Nota:</strong> ${preservedInner}</p>`)
      converted = {
        ...target,
        kind: 'callout',
        calloutVariant: 'info',
        text,
        html,
        wordCount: countWords(text),
      }
    } else if (targetKind === 'heading') {
      const text = target.text.trim() || 'Subtítulo de apartado'
      converted = {
        ...target,
        kind: 'heading',
        level: 2,
        calloutVariant: undefined,
        text,
        html: sanitizeHtml(`<h2>${preservedInner}</h2>`),
        wordCount: countWords(text),
      }
    } else if (targetKind === 'quote') {
      const text = target.text.trim() || 'Cita destacada.'
      converted = {
        ...target,
        kind: 'quote',
        calloutVariant: undefined,
        text,
        html: sanitizeHtml(`<blockquote>${preservedInner}</blockquote>`),
        wordCount: countWords(text),
      }
    } else if (targetKind === 'paragraph') {
      const text = target.text.trim() || 'Párrafo informativo.'
      converted = {
        ...target,
        kind: 'paragraph',
        calloutVariant: undefined,
        text,
        html: sanitizeHtml(`<p>${preservedInner}</p>`),
        wordCount: countWords(text),
      }
    } else {
      converted = convertBlocksToInteractive([target], targetKind)
    }

    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id
          ? recomputeSection({
              ...s,
              blocks: s.blocks.map((b) => (b.id === blockId ? converted : b)),
            })
          : s,
      ),
    )
    microSfx.playSlice()
    triggerUndoToast(`Convertido en ${KIND_LABELS[targetKind]}`, () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  const handleRevertInteractiveBlock = (blockId: string) => {
    if (!project || !activeSection) return
    const idx = activeSection.blocks.findIndex((b) => b.id === blockId)
    if (idx < 0) return
    const snapshot = project.sections
    const reverted = revertInteractiveToBlocks(activeSection.blocks[idx])

    updateProjectSections((secs) =>
      secs.map((s) => {
        if (s.id !== activeSection.id) return s
        const nextBlocks = [...s.blocks]
        nextBlocks.splice(idx, 1, ...reverted)
        return recomputeSection({ ...s, blocks: nextBlocks })
      }),
    )
    microSfx.playMerge()
    triggerUndoToast('Convertido a bloques de texto normal', () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  const handleConvertMultipleBlocks = (
    blockIds: string[],
    targetKind: InteractiveTargetKind,
  ) => {
    if (!project || !activeSection || blockIds.length < 2) return
    const selectedSet = new Set(blockIds)
    const orderedSelected = activeSection.blocks.filter((b) =>
      selectedSet.has(b.id),
    )
    if (orderedSelected.length < 2) return

    const firstIndex = activeSection.blocks.findIndex((b) => selectedSet.has(b.id))
    if (firstIndex < 0) return

    const snapshot = project.sections
    const converted = convertBlocksToInteractive(orderedSelected, targetKind)

    updateProjectSections((secs) =>
      secs.map((s) => {
        if (s.id !== activeSection.id) return s
        const nextBlocks: ContentBlock[] = []
        let inserted = false
        for (const b of s.blocks) {
          if (selectedSet.has(b.id)) {
            if (!inserted) {
              nextBlocks.push(converted)
              inserted = true
            }
          } else {
            nextBlocks.push(b)
          }
        }
        return recomputeSection({ ...s, blocks: nextBlocks })
      }),
    )
    microSfx.playSlice()
    triggerUndoToast(
      `${orderedSelected.length} bloques convertidos en ${KIND_LABELS[targetKind]}`,
      () => {
        updateProjectSections(() => snapshot)
        microSfx.playUndo()
      },
    )
  }

  const handleAddResource = (kind: ResourceCreateKind) => {
    if (!project || !activeSection) return
    const snapshot = project.sections

    if (kind === 'quiz') {
      const nextQ = createQuestionTemplate('single')
      updateProjectSections((secs) =>
        secs.map((s) =>
          s.id === activeSection.id
            ? recomputeSection({
                ...s,
                quiz: [...s.quiz, nextQ],
              })
            : s,
        ),
      )
      microSfx.playTick()
      triggerUndoToast('Pregunta de Quiz añadida', () => {
        updateProjectSections(() => snapshot)
        microSfx.playUndo()
      })
      return
    }

    let newBlock: ContentBlock

    if (kind === 'paragraph') {
      const text = 'Nuevo párrafo informativo para el curso.'
      newBlock = {
        id: makeId('blk'),
        kind: 'paragraph',
        html: sanitizeHtml(`<p>${text}</p>`),
        text,
        wordCount: countWords(text),
      }
    } else if (kind === 'heading') {
      const text = 'Nuevo apartado del curso'
      newBlock = {
        id: makeId('blk'),
        kind: 'heading',
        level: 2,
        html: sanitizeHtml(`<h2>${text}</h2>`),
        text,
        wordCount: countWords(text),
      }
    } else if (kind === 'table') {
      newBlock = {
        id: makeId('blk'),
        kind: 'table',
        html: sanitizeHtml(
          '<table><thead><tr><th>Concepto</th><th>Descripción</th><th>Aplicación</th></tr></thead><tbody><tr><td>Elemento 1</td><td>Detalle editable</td><td>Ejemplo práctico</td></tr><tr><td>Elemento 2</td><td>Detalle editable</td><td>Ejemplo práctico</td></tr></tbody></table>',
        ),
        text: 'Concepto Descripción Aplicación Elemento 1 Detalle editable Ejemplo práctico',
        wordCount: 12,
        tableStyle: 'bordered',
        tableAlign: 'full',
      }
    } else if (kind === 'image') {
      newBlock = {
        id: makeId('blk'),
        kind: 'image',
        html: '',
        text: 'Imagen',
        wordCount: 0,
        imageSize: 'full',
        textAlign: 'center',
      }
    } else {
      newBlock = createInteractiveBlock(kind)
    }

    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id
          ? recomputeSection({
              ...s,
              blocks: [...s.blocks, newBlock],
            })
          : s,
      ),
    )
    microSfx.playTick()
    triggerUndoToast(`${KIND_LABELS[kind]} añadido`, () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  const handleDeleteQuizQuestion = (questionId: string) => {
    if (!project || !activeSection) return
    const snapshot = project.sections
    updateProjectSections((secs) =>
      secs.map((s) =>
        s.id === activeSection.id
          ? recomputeSection({
              ...s,
              quiz: s.quiz.filter((q) => q.id !== questionId),
            })
          : s,
      ),
    )
    microSfx.playTick()
    triggerUndoToast('Pregunta eliminada', () => {
      updateProjectSections(() => snapshot)
      microSfx.playUndo()
    })
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh flex flex-col bg-[var(--surface-base)] text-[var(--ink)]">
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.doc,.zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void handleUploadFile(f)
            e.target.value = ''
          }}
        />

        {/* Official Google Workspace Header — clean from 390px to 4K */}
        <header className="sticky top-0 z-30 bg-[var(--surface-card)]/96 backdrop-blur-md border-b border-[var(--border-hairline)]">
          <div className="max-w-7xl mx-auto px-2.5 sm:px-6 h-14 flex items-center justify-between gap-1.5 sm:gap-3">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={handleGoHome}
                title="Volver al inicio"
                className="cursor-pointer rounded-xl shrink-0"
              >
                <BrandMark size="sm" />
              </button>

              {project && (
                <div className="hidden md:flex items-center gap-2 min-w-0 pl-2.5 border-l border-[var(--border-hairline)] flex-1 max-w-sm">
                  <input
                    type="text"
                    value={project.title}
                    onChange={(e) =>
                      applyProjectMutation(
                        (curr) => ({
                          ...curr,
                          title: e.target.value,
                          updatedAt: Date.now(),
                        }),
                        { coalesceKey: 'course-title' },
                      )
                    }
                    aria-label="Nombre del curso SCORM"
                    className="min-w-0 flex-1 bg-transparent hover:bg-[var(--surface-sunken)] focus:bg-[var(--surface-card)] rounded-lg px-2 py-1 text-sm font-medium text-[var(--ink)] border border-transparent hover:border-[var(--border-hairline)] focus:border-[var(--word-strong)] transition-colors truncate"
                  />
                  <span
                    title="Cambios guardados automáticamente en este navegador"
                    className="hidden lg:inline-flex items-center gap-1 text-[11px] text-[var(--ink-subtle)] shrink-0"
                  >
                    <CloudCheck className="w-3.5 h-3.5 text-[var(--success)]" />
                    <span>Guardado</span>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {project && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] transition-colors cursor-pointer min-h-[36px]"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[var(--word-strong)]" />
                  <span>Abrir .docx / .zip</span>
                </button>
              )}

              {/* Direct Google-style icon buttons: sound & light/dark theme */}
              <div className="inline-flex items-center gap-0.5 sm:gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !muted
                    setMuted(next)
                    microSfx.setMuted(next)
                  }}
                  aria-label={muted ? 'Activar sonidos de interfaz' : 'Silenciar sonidos de interfaz'}
                  title={muted ? 'Activar sonidos' : 'Silenciar sonidos'}
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] transition-colors cursor-pointer"
                >
                  {muted ? (
                    <VolumeX className="w-4 h-4 text-[var(--ink-subtle)]" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[var(--word-strong)]" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                  title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-sunken)] transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-[var(--moodle)]" />
                  ) : (
                    <Moon className="w-4 h-4 text-[var(--word-strong)]" />
                  )}
                </button>
              </div>

              {project && (
                <>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      microSfx.playTick()
                      setSimulatorOpen(true)
                    }}
                    aria-label="Emular curso SCORM en Moodle"
                    className="inline-flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:px-3.5 sm:py-2 rounded-full bg-[var(--word-soft)] hover:bg-[var(--word-container)] text-[var(--word-strong)] text-xs font-semibold transition-colors cursor-pointer sm:min-h-[36px]"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span className="hidden sm:inline">Emular Moodle</span>
                    <span className="sr-only sm:hidden">Emular Moodle</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      microSfx.playTick()
                      setExportOpen(true)
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[var(--moodle-btn)] hover:bg-[var(--moodle-btn-hover)] text-white text-xs font-semibold transition-colors cursor-pointer min-h-[32px] sm:min-h-[36px]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Exportar SCORM</span>
                    <span className="sm:hidden">Exportar</span>
                  </motion.button>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        {!project || !activeSection ? (
          <UploadDropzone
            isLoading={isLoading}
            error={error}
            savedProject={savedProject}
            onSelectFile={(file) => void handleUploadFile(file)}
            onLoadSample={handleLoadSample}
            onResumeSaved={() => {
              if (savedProject) {
                activateProject(savedProject)
                microSfx.playTick()
              }
            }}
            onClearError={() => setError(null)}
          />
        ) : (
          <>
            {importDiagnostics.length > 0 && (
              <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-4">
                <div className="rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-4 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-[var(--moodle-strong)] shrink-0 mt-0.5" />
                    <div className="space-y-1 text-xs">
                      <div className="font-semibold text-[var(--ink)]">
                        Diagnóstico al importar paquete SCORM (.zip)
                      </div>
                      {importDiagnostics.map((d, idx) => (
                        <p key={idx} className="text-[var(--ink-muted)] leading-snug">
                          {d.message}
                        </p>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Cerrar diagnóstico de importación"
                    onClick={() => setImportDiagnostics([])}
                    className="p-1.5 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-7 grid grid-cols-1 lg:grid-cols-[288px_minmax(0,1fr)] gap-5 items-start">
              <StudioSidebar
                sections={project.sections}
                activeId={activeSection.id}
                onSelect={(id) => {
                  setActiveSectionId(id)
                  microSfx.playTick()
                }}
                onMove={handleMoveSection}
                onDelete={handleDeleteSection}
                onAddEmptySection={handleAddEmptySection}
                onUploadNew={() => fileInputRef.current?.click()}
              />

              <Suspense
                fallback={
                  <div
                    aria-busy="true"
                    className="rounded-[28px] bg-[var(--surface-card)] border border-[var(--border-hairline)] p-8 space-y-4 animate-pulse"
                  >
                    <div className="h-6 w-48 rounded-full bg-[var(--surface-sunken)]" />
                    <div className="h-9 w-3/4 rounded-xl bg-[var(--surface-sunken)]" />
                    <div className="h-44 w-full rounded-2xl bg-[var(--surface-sunken)]" />
                  </div>
                }
              >
                <SectionCanvas
                  projectId={project.id}
                  section={activeSection}
                  sectionIndex={activeIndex}
                  totalSections={project.sections.length}
                  splitMode={project.splitMode}
                  settings={project.settings}
                  appTheme={theme}
                  sectionsForSearch={project.sections}
                  canUndo={historyDepth.past > 0}
                  canRedo={historyDepth.future > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onJumpSection={(id) => {
                    setActiveSectionId(id)
                    microSfx.playTick()
                  }}
                  onReplaceAllInCourse={handleReplaceAllInCourse}
                  onChangeSplitMode={handleChangeSplitMode}
                  onUpdateSettings={handleUpdateSettings}
                  onOpenSimulator={() => {
                    microSfx.playTick()
                    setSimulatorOpen(true)
                  }}
                  onUpdateTitle={(title) =>
                    updateProjectSections(
                      (secs) =>
                        secs.map((s) =>
                          s.id === activeSection.id ? { ...s, title } : s,
                        ),
                      { coalesceKey: `sec-title-${activeSection.id}` },
                    )
                  }
                  onSyncSectionBlocks={handleSyncSectionBlocks}
                  onPatchBlock={handlePatchBlock}
                  onMoveBlock={handleMoveBlock}
                  onDuplicateBlock={handleDuplicateBlock}
                  onReplaceBlock={handleReplaceBlock}
                  onCaptureUndoSnapshot={handleCaptureUndoSnapshot}
                  onCommitUndoSnapshot={handleCommitUndoSnapshot}
                  onConvertBlock={handleConvertBlock}
                  onRevertInteractiveBlock={handleRevertInteractiveBlock}
                  onConvertMultipleBlocks={handleConvertMultipleBlocks}
                  onDeleteBlock={handleDeleteBlock}
                  onAddResource={handleAddResource}
                  onSplitAtBlock={handleSplitAtBlock}
                  onMergeWithPrevious={handleMergeWithPrevious}
                  onUpdateQuiz={(quiz: QuizQuestion[]) =>
                    updateProjectSections((secs) =>
                      secs.map((s) =>
                        s.id === activeSection.id ? recomputeSection({ ...s, quiz }) : s,
                      ),
                    )
                  }
                  onDeleteQuizQuestion={handleDeleteQuizQuestion}
                />
              </Suspense>
            </main>
          </>
        )}

        {project && (
          <Suspense fallback={null}>
            <MoodleSimulatorModal
              open={simulatorOpen}
              project={project}
              onClose={() => setSimulatorOpen(false)}
              onSwitchVersion={(version) => handleUpdateSettings({ version })}
              onUpdateSettings={handleUpdateSettings}
              onJumpToSection={(sectionId) => {
                setActiveSectionId(sectionId)
                setSimulatorOpen(false)
              }}
              onExportZip={() => {
                setSimulatorOpen(false)
                setExportOpen(true)
              }}
            />

            <ExportModal
              open={exportOpen}
              project={project}
              onClose={() => setExportOpen(false)}
              onUpdateTitle={(title) =>
                applyProjectMutation(
                  (curr) => ({ ...curr, title, updatedAt: Date.now() }),
                  { coalesceKey: 'course-title' },
                )
              }
              onUpdateSettings={handleUpdateSettings}
            />
          </Suspense>
        )}

        <UndoToast
          item={!simulatorOpen && !exportOpen ? undoItem : null}
          onDismiss={dismissUndoToast}
        />
      </div>
    </MotionConfig>
  )
}
