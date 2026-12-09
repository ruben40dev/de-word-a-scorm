import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Code2,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  GraduationCap,
  HelpCircle,
  History,
  Layout,
  Monitor,
  Package,
  Palette,
  PanelLeft,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Wifi,
  X,
} from 'lucide-react'
import { auditScormPackage } from '../lib/scormAuditor'
import {
  buildSimulatorPlayerHtml,
  countVisitedFromSuspendData,
  getSuspendDataLimit,
} from '../lib/scormGenerator'
import {
  SCORM_THEME_PRESETS,
  getScormThemePreset,
  normalizeScormSettings,
} from '../lib/scormThemes'
import { useModalFocus } from '../lib/useModalFocus'
import { ScormPackageInspector } from './ScormPackageInspector'
import type {
  CmiLogEntry,
  CourseProject,
  ScormSettings,
  ScormThemePreset,
  SimulatorSnapshot,
} from '../types/course'

interface MoodleSimulatorModalProps {
  open: boolean
  project: CourseProject
  onClose: () => void
  onSwitchVersion: (version: '1.2' | '2004') => void
  onUpdateSettings?: (patch: Partial<ScormSettings>) => void
  onJumpToSection?: (sectionId: string) => void
  onExportZip?: () => void
}

function nowTime(): string {
  const d = new Date()
  return d.toLocaleTimeString('es-ES', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function utf8ByteLength(text: string): number {
  if (!text) return 0
  return new TextEncoder().encode(text).length
}

function decodeVisitedIndices(raw: string, totalSections: number): Set<number> {
  const visited = new Set<number>()
  if (!raw || typeof raw !== 'string') return visited

  try {
    const parsed = JSON.parse(raw) as {
      v?: unknown
      visited?: Record<string, unknown>
    }
    if (!parsed || typeof parsed !== 'object') return visited

    if (typeof parsed.v === 'string') {
      for (let i = 0; i < parsed.v.length; i++) {
        const nibble = Number.parseInt(parsed.v[i], 16)
        if (!Number.isFinite(nibble)) continue
        for (let b = 0; b < 4; b++) {
          const idx = i * 4 + b
          if (idx < totalSections && (nibble & (1 << b)) !== 0) {
            visited.add(idx)
          }
        }
      }
      return visited
    }

    if (Array.isArray(parsed.v)) {
      for (const item of parsed.v) {
        if (typeof item === 'number' && item >= 0 && item < totalSections) {
          visited.add(item)
        }
      }
      return visited
    }

    if (parsed.visited && typeof parsed.visited === 'object') {
      for (const [k, flag] of Object.entries(parsed.visited)) {
        const idx = Number(k)
        if (flag && Number.isInteger(idx) && idx >= 0 && idx < totalSections) {
          visited.add(idx)
        }
      }
    }
  } catch {
    // Ignore malformed suspend_data
  }

  return visited
}

function createInitialSnapshot(totalSections: number): SimulatorSnapshot {
  return {
    initialized: false,
    terminated: false,
    completionStatus: 'not attempted',
    successStatus: 'unknown',
    scoreRaw: '—',
    location: '0',
    visitedCount: 0,
    totalSections,
    suspendData: '',
  }
}

function getMoodleTodoLabel(settings: ScormSettings, hasQuiz: boolean): string {
  if (settings.completionRule === 'reading' || !hasQuiz) {
    return 'Por hacer: Ver actividad'
  }
  if (settings.completionRule === 'quiz') {
    return `Por hacer: Aprobar (${settings.passingScore}%)`
  }
  return `Por hacer: Ver y aprobar (${settings.passingScore}%)`
}

function MoodleSimulatorDialog({
  project,
  onClose,
  onSwitchVersion,
  onUpdateSettings,
  onJumpToSection,
  onExportZip,
}: Omit<MoodleSimulatorModalProps, 'open'>) {
  const normalizedSettings = useMemo(
    () => normalizeScormSettings(project.settings),
    [project.settings],
  )

  const [workbenchTab, setWorkbenchTab] = useState<'preview' | 'audit' | 'files'>('preview')
  const [moodleEnv, setMoodleEnv] = useState<'boost' | 'classic' | 'app'>('boost')
  const [windowMode, setWindowMode] = useState<'embedded' | 'popup'>('embedded')
  const [isNarrowScreen, setIsNarrowScreen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false,
  )
  const [overflowPx, setOverflowPx] = useState<number>(0)
  const [sessionId, setSessionId] = useState(1)
  const [reentryCount, setReentryCount] = useState(0)
  const [reentryNotice, setReentryNotice] = useState<string | null>(null)
  const [courseIndexOpen, setCourseIndexOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true,
  )
  const [showConsole, setShowConsole] = useState(false)
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [presetOverride, setPresetOverride] = useState<{
    sourcePreset: ScormThemePreset
    chosen: ScormThemePreset
  } | null>(null)
  const [logs, setLogs] = useState<CmiLogEntry[]>([])
  const [snapshot, setSnapshot] = useState<SimulatorSnapshot>(() =>
    createInitialSnapshot(project.sections.length),
  )

  const dialogRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const themeMenuRef = useRef<HTMLDivElement>(null)
  const storeRef = useRef<Record<string, string>>({})
  const lastErrorRef = useRef<string>('0')

  useModalFocus(dialogRef)

  const activePreset =
    presetOverride && presetOverride.sourcePreset === normalizedSettings.themePreset
      ? presetOverride.chosen
      : normalizedSettings.themePreset

  const hasCustomCss = normalizedSettings.customCss.trim().length > 0
  const hasActiveOverride =
    presetOverride !== null && presetOverride.sourcePreset === normalizedSettings.themePreset

  const effectiveSettings: ScormSettings = useMemo(() => {
    if (!presetOverride || presetOverride.sourcePreset !== normalizedSettings.themePreset) {
      return normalizedSettings
    }
    if (presetOverride.chosen === 'custom') {
      return {
        ...normalizedSettings,
        themePreset: 'custom',
      }
    }
    return {
      ...normalizedSettings,
      themePreset: presetOverride.chosen,
      customCss: '',
    }
  }, [normalizedSettings, presetOverride])

  const effectiveProject: CourseProject = useMemo(
    () => ({
      ...project,
      settings: effectiveSettings,
    }),
    [project, effectiveSettings],
  )

  const playerHtml = useMemo(
    () => buildSimulatorPlayerHtml(effectiveProject),
    [effectiveProject],
  )

  const auditSummary = useMemo(
    () => auditScormPackage(effectiveProject),
    [effectiveProject],
  )

  const activeThemeMeta = useMemo(
    () => getScormThemePreset(activePreset),
    [activePreset],
  )

  const activeThemeLabel =
    activePreset === 'custom'
      ? normalizedSettings.customCssName || 'CSS personalizado'
      : !hasActiveOverride && hasCustomCss
        ? `${activeThemeMeta.name} + CSS`
        : activeThemeMeta.name

  const effectiveEnv: 'boost' | 'classic' | 'app' = isNarrowScreen ? 'app' : moodleEnv

  const inspectIframeLayout = useCallback(() => {
    try {
      const docEl = iframeRef.current?.contentDocument?.documentElement
      if (!docEl) return
      const diff = Math.max(0, Math.round(docEl.scrollWidth - docEl.clientWidth))
      setOverflowPx(diff)
    } catch {
      setOverflowPx(0)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 639px)')
    const onChange = (e: MediaQueryListEvent) => setIsNarrowScreen(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (themeMenuOpen) {
          e.stopPropagation()
          setThemeMenuOpen(false)
          return
        }
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, themeMenuOpen])

  useEffect(() => {
    if (!themeMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [themeMenuOpen])

  const appendLog = useCallback((entry: Omit<CmiLogEntry, 'id' | 'timestamp'>) => {
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowTime(),
        ...entry,
      },
      ...prev.slice(0, 79),
    ])
  }, [])

  const syncSnapshot = useCallback(
    (patch?: Partial<SimulatorSnapshot>) => {
      const store = storeRef.current
      const is12 = effectiveSettings.version === '1.2'
      const completionStatus = is12
        ? store['cmi.core.lesson_status'] || 'not attempted'
        : store['cmi.completion_status'] || 'incomplete'
      const successStatus = is12
        ? completionStatus === 'passed' || completionStatus === 'failed'
          ? completionStatus
          : 'unknown'
        : store['cmi.success_status'] || 'unknown'
      const scoreRaw = is12
        ? store['cmi.core.score.raw'] || '—'
        : store['cmi.score.raw'] || '—'
      const location = is12
        ? store['cmi.core.lesson_location'] || '0'
        : store['cmi.location'] || '0'

      const suspendData = store['cmi.suspend_data'] || ''
      const visitedCount = countVisitedFromSuspendData(suspendData)

      setSnapshot((prev) => ({
        ...prev,
        completionStatus,
        successStatus,
        scoreRaw,
        location,
        visitedCount,
        totalSections: project.sections.length,
        suspendData,
        ...patch,
      }))
    },
    [project.sections.length, effectiveSettings.version],
  )

  const finishOutgoingSco = useCallback(() => {
    try {
      const win = iframeRef.current?.contentWindow as
        | (Window & { ScormBridge?: { finish?: () => void } })
        | null
        | undefined
      win?.ScormBridge?.finish?.()
    } catch {
      // Ignore if iframe not ready
    }
  }, [])

  const resetSession = useCallback(
    (nextVersion?: '1.2' | '2004') => {
      storeRef.current = {}
      lastErrorRef.current = '0'
      setLogs([])
      setReentryCount(0)
      setReentryNotice(null)
      setSnapshot(createInitialSnapshot(project.sections.length))
      if (nextVersion && nextVersion !== effectiveSettings.version) {
        onSwitchVersion(nextVersion)
      }
      setSessionId((s) => s + 1)
    },
    [effectiveSettings.version, onSwitchVersion, project.sections.length],
  )

  const handleSimulateReentry = useCallback(() => {
    finishOutgoingSco()

    const is12 = effectiveSettings.version === '1.2'
    const savedLocRaw = is12
      ? storeRef.current['cmi.core.lesson_location'] || '0'
      : storeRef.current['cmi.location'] || '0'
    const savedLocNum = Number.parseInt(savedLocRaw, 10)
    const displayPage = Number.isFinite(savedLocNum) ? savedLocNum + 1 : 1

    if (Object.keys(storeRef.current).length > 0) {
      storeRef.current['cmi.core.entry'] = 'resume'
      storeRef.current['cmi.entry'] = 'resume'
    }

    appendLog({
      method: 'Moodle · Reentrada',
      key: is12 ? 'cmi.core.entry' : 'cmi.entry',
      value: effectiveSettings.bookmarking
        ? `resume (pág. #${displayPage})`
        : 'resume (bookmarking desactivado)',
      result: 'true',
      statusType: 'info',
    })

    setReentryCount((c) => c + 1)
    setReentryNotice(
      effectiveSettings.bookmarking
        ? `Sesión reabierta · restaurada pág. #${displayPage}`
        : 'Sesión reabierta (bookmarking desactivado en ajustes)',
    )
  }, [appendLog, effectiveSettings.bookmarking, effectiveSettings.version, finishOutgoingSco])

  const handleSwitchMoodleEnv = useCallback(
    (nextEnv: 'boost' | 'classic' | 'app') => {
      if (nextEnv === moodleEnv) return
      finishOutgoingSco()
      if (Object.keys(storeRef.current).length > 0) {
        storeRef.current['cmi.core.entry'] = 'resume'
        storeRef.current['cmi.entry'] = 'resume'
      }
      setMoodleEnv(nextEnv)
    },
    [finishOutgoingSco, moodleEnv],
  )

  const handleSelectThemePreset = useCallback(
    (nextPreset: ScormThemePreset) => {
      setThemeMenuOpen(false)
      if (
        nextPreset === activePreset &&
        (hasActiveOverride || !hasCustomCss || nextPreset === 'custom')
      ) {
        return
      }
      finishOutgoingSco()
      if (Object.keys(storeRef.current).length > 0) {
        storeRef.current['cmi.core.entry'] = 'resume'
        storeRef.current['cmi.entry'] = 'resume'
      }
      setPresetOverride({
        sourcePreset: normalizedSettings.themePreset,
        chosen: nextPreset,
      })
      if (onUpdateSettings && nextPreset !== 'custom' && !hasCustomCss) {
        onUpdateSettings({ themePreset: nextPreset })
      }
    },
    [
      activePreset,
      finishOutgoingSco,
      hasActiveOverride,
      hasCustomCss,
      normalizedSettings.themePreset,
      onUpdateSettings,
    ],
  )

  useEffect(() => {
    const w = window as unknown as {
      API?: Record<string, (...args: string[]) => string>
      API_1484_11?: Record<string, (...args: string[]) => string>
    }

    const trackedReadKeys = new Set([
      'cmi.core.lesson_location',
      'cmi.location',
      'cmi.suspend_data',
      'cmi.core.entry',
      'cmi.entry',
    ])

    const api12 = {
      LMSInitialize: () => {
        lastErrorRef.current = '0'
        appendLog({ method: 'LMSInitialize("")', result: 'true', statusType: 'info' })
        syncSnapshot({ initialized: true, terminated: false })
        return 'true'
      },
      LMSGetValue: (key: string) => {
        if (key === 'cmi.core.student_name') return 'Demo, Prof.'
        if (key === 'cmi.core.student_id') return 'prof_demo_01'
        if (key === 'cmi.core.lesson_mode') return 'normal'
        const val = storeRef.current[key] ?? ''
        if (val && trackedReadKeys.has(key)) {
          appendLog({
            method: 'LMSGetValue',
            key,
            value: val,
            result: val,
            statusType: 'info',
          })
        }
        return val
      },
      LMSSetValue: (key: string, val: string) => {
        const strVal = String(val)
        if (key === 'cmi.suspend_data' && strVal.length > 4096) {
          lastErrorRef.current = '405'
          appendLog({
            method: 'LMSSetValue',
            key,
            value: `[Rechazado: ${strVal.length} > 4096 bytes]`,
            result: 'false',
            statusType: 'warn',
          })
          return 'false'
        }
        lastErrorRef.current = '0'
        storeRef.current[key] = strVal
        const isDone =
          key === 'cmi.core.lesson_status' &&
          (strVal === 'completed' || strVal === 'passed')
        const isWarn = key === 'cmi.core.lesson_status' && strVal === 'failed'
        appendLog({
          method: 'LMSSetValue',
          key,
          value: strVal,
          result: 'true',
          statusType: isDone ? 'success' : isWarn ? 'warn' : 'write',
        })
        syncSnapshot()
        return 'true'
      },
      LMSCommit: () => {
        lastErrorRef.current = '0'
        appendLog({ method: 'LMSCommit("")', result: 'true', statusType: 'info' })
        return 'true'
      },
      LMSFinish: () => {
        lastErrorRef.current = '0'
        appendLog({ method: 'LMSFinish("")', result: 'true', statusType: 'info' })
        syncSnapshot({ terminated: true })
        return 'true'
      },
      LMSGetLastError: () => lastErrorRef.current,
      LMSGetErrorString: (code?: string) =>
        (code ?? lastErrorRef.current) === '0'
          ? 'No error'
          : 'Data model element limit exceeded',
      LMSGetDiagnostic: () => '',
    }

    const api2004 = {
      Initialize: () => {
        lastErrorRef.current = '0'
        appendLog({ method: 'Initialize("")', result: 'true', statusType: 'info' })
        syncSnapshot({ initialized: true, terminated: false })
        return 'true'
      },
      GetValue: (key: string) => {
        if (key === 'cmi.learner_name') return 'Demo, Prof.'
        if (key === 'cmi.learner_id') return 'prof_demo_01'
        if (key === 'cmi.mode') return 'normal'
        const val = storeRef.current[key] ?? ''
        if (val && trackedReadKeys.has(key)) {
          appendLog({
            method: 'GetValue',
            key,
            value: val,
            result: val,
            statusType: 'info',
          })
        }
        return val
      },
      SetValue: (key: string, val: string) => {
        const strVal = String(val)
        lastErrorRef.current = '0'
        storeRef.current[key] = strVal
        const isDone =
          (key === 'cmi.completion_status' && strVal === 'completed') ||
          (key === 'cmi.success_status' && strVal === 'passed')
        const isWarn = key === 'cmi.success_status' && strVal === 'failed'
        appendLog({
          method: 'SetValue',
          key,
          value: strVal,
          result: 'true',
          statusType: isDone ? 'success' : isWarn ? 'warn' : 'write',
        })
        syncSnapshot()
        return 'true'
      },
      Commit: () => {
        lastErrorRef.current = '0'
        appendLog({ method: 'Commit("")', result: 'true', statusType: 'info' })
        return 'true'
      },
      Terminate: () => {
        lastErrorRef.current = '0'
        appendLog({ method: 'Terminate("")', result: 'true', statusType: 'info' })
        syncSnapshot({ terminated: true })
        return 'true'
      },
      GetLastError: () => lastErrorRef.current,
      GetErrorString: (code?: string) =>
        (code ?? lastErrorRef.current) === '0'
          ? 'No error'
          : 'Data model element limit exceeded',
      GetDiagnostic: () => '',
    }

    w.API = api12
    w.API_1484_11 = api2004

    return () => {
      delete w.API
      delete w.API_1484_11
    }
  }, [sessionId, effectiveSettings.version, appendLog, syncSnapshot])

  useEffect(() => {
    const id = window.setTimeout(() => inspectIframeLayout(), 120)
    return () => window.clearTimeout(id)
  }, [inspectIframeLayout, snapshot.location, snapshot.visitedCount, effectiveEnv, windowMode, activePreset, showConsole])

  const hasQuiz = useMemo(
    () => project.sections.some((s) => s.quiz.length > 0),
    [project.sections],
  )

  const isCompleted =
    snapshot.completionStatus === 'completed' ||
    snapshot.completionStatus === 'passed' ||
    snapshot.successStatus === 'passed'

  const isFailed =
    !isCompleted &&
    (snapshot.completionStatus === 'failed' || snapshot.successStatus === 'failed')

  const todoLabel = getMoodleTodoLabel(effectiveSettings, hasQuiz)

  const visitedIndices = useMemo(
    () => decodeVisitedIndices(snapshot.suspendData, project.sections.length),
    [snapshot.suspendData, project.sections.length],
  )

  const activeSectionIdx = useMemo(() => {
    const parsed = Number.parseInt(snapshot.location, 10)
    if (!Number.isFinite(parsed) || parsed < 0) return 0
    return Math.min(Math.max(0, project.sections.length - 1), parsed)
  }, [project.sections.length, snapshot.location])

  const suspendBytes = useMemo(
    () => utf8ByteLength(snapshot.suspendData),
    [snapshot.suspendData],
  )
  const suspendLimit = getSuspendDataLimit(effectiveSettings.version)
  const suspendPct = Math.min(100, Math.round((suspendBytes / suspendLimit) * 100))

  const iframeKey = `${sessionId}-${reentryCount}-${effectiveSettings.version}`

  const courseDisplayTitle = project.title.trim() || 'Curso SCORM'

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/50 backdrop-blur-xs p-0 sm:p-3 lg:p-4">
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.98, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98, y: 8 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        role="dialog"
        aria-modal="true"
        aria-label="Emulador Moodle y auditoría SCORM"
        className="flex-1 min-h-0 flex flex-col rounded-none sm:rounded-[24px] bg-[var(--surface-base)] border-0 sm:border sm:border-[var(--border-hairline)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-float)' }}
      >
        {/* Top Workbench Studio Bar — 2 clean rows so title & close never wrap/truncate */}
        <header className="px-3 sm:px-5 py-2.5 bg-[var(--surface-card)] border-b border-[var(--border-hairline)] flex flex-col gap-2 shrink-0 z-30">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--moodle-soft)] text-[var(--moodle-strong)] flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-[var(--ink)] truncate">
                  Emulador Moodle y Auditoría SCORM
                </h2>
                <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--surface-sunken)] text-[var(--ink-muted)] border border-[var(--border-hairline)] shrink-0">
                  SCORM {effectiveSettings.version}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* 3-Tab Real SCORM Switcher with 120fps Spring Pill */}
              <div
                role="tablist"
                aria-label="Vistas del emulador Moodle y auditoría SCORM"
                className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={workbenchTab === 'preview'}
                  onClick={() => setWorkbenchTab('preview')}
                  className={`relative inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    workbenchTab === 'preview'
                      ? 'text-[var(--word-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {workbenchTab === 'preview' && (
                    <motion.span
                      layoutId="workbench-tab-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      className="absolute inset-0 rounded-full bg-[var(--surface-card)] shadow-2xs"
                    />
                  )}
                  <Monitor className="relative z-10 w-3 h-3" />
                  <span className="relative z-10 hidden sm:inline">Emulador Moodle</span>
                  <span className="relative z-10 sm:hidden">Moodle</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workbenchTab === 'audit'}
                  onClick={() => setWorkbenchTab('audit')}
                  className={`relative inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    workbenchTab === 'audit'
                      ? 'text-[var(--word-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {workbenchTab === 'audit' && (
                    <motion.span
                      layoutId="workbench-tab-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      className="absolute inset-0 rounded-full bg-[var(--surface-card)] shadow-2xs"
                    />
                  )}
                  <ShieldCheck className="relative z-10 w-3 h-3" />
                  <span className="relative z-10">Auditoría</span>
                  <span
                    className={`relative z-10 px-1.5 py-0.2 rounded-full text-[9.5px] tabular-nums ${
                      auditSummary.errorCount > 0
                        ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                        : auditSummary.warningCount > 0
                          ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)]'
                          : 'bg-[var(--success-soft)] text-[var(--success)]'
                    }`}
                  >
                    {auditSummary.errorCount > 0
                      ? `${auditSummary.errorCount}!`
                      : auditSummary.warningCount > 0
                        ? `${auditSummary.warningCount}`
                        : `${auditSummary.scorePercent}%`}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workbenchTab === 'files'}
                  onClick={() => setWorkbenchTab('files')}
                  className={`relative inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    workbenchTab === 'files'
                      ? 'text-[var(--word-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {workbenchTab === 'files' && (
                    <motion.span
                      layoutId="workbench-tab-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                      className="absolute inset-0 rounded-full bg-[var(--surface-card)] shadow-2xs"
                    />
                  )}
                  <FileCode2 className="relative z-10 w-3 h-3" />
                  <span className="relative z-10 hidden sm:inline">Archivos .zip</span>
                  <span className="relative z-10 sm:hidden">.zip</span>
                </button>
              </div>

              {onExportZip && (
                <button
                  type="button"
                  onClick={onExportZip}
                  aria-label="Descargar paquete SCORM (.zip)"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--moodle-btn)] hover:bg-[var(--moodle-btn-hover)] text-white text-[11px] font-semibold cursor-pointer shrink-0 transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>Descargar .zip</span>
                </button>
              )}

              <button
                type="button"
                data-autofocus
                aria-label="Cerrar emulador Moodle"
                onClick={onClose}
                className="p-2 rounded-full hover:bg-[var(--surface-sunken)] text-[var(--ink-muted)] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {workbenchTab === 'preview' && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 pt-1.5 border-t border-[var(--border-hairline)]/60">
            {/* Live Theme Quick-Switch */}
            <div ref={themeMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                aria-label={`Cambiar estilo visual SCORM (${activeThemeLabel})`}
                onClick={() => setThemeMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--border-hairline)]/60 border border-[var(--border-hairline)] text-[11px] sm:text-xs font-semibold text-[var(--ink)] transition-colors cursor-pointer min-h-[32px] max-w-[165px] sm:max-w-[210px]"
              >
                {activePreset === 'custom' ? (
                  <Code2 className="w-3.5 h-3.5 text-[var(--word-strong)] shrink-0" />
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/15"
                    style={{ backgroundColor: activeThemeMeta.preview.primary }}
                  />
                )}
                <span className="truncate">{activeThemeLabel}</span>
                <ChevronDown
                  className={`w-3 h-3 text-[var(--ink-muted)] shrink-0 transition-transform ${
                    themeMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {themeMenuOpen && (
                  <motion.div
                    role="menu"
                    aria-label="Estilos SCORM disponibles"
                    initial={{ opacity: 0, y: 4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-64 max-w-[calc(100vw-24px)] rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-1.5 z-50"
                    style={{ boxShadow: 'var(--shadow-float)' }}
                  >
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-subtle)] flex items-center gap-1.5">
                      <Palette className="w-3 h-3" />
                      <span>Estilo del reproductor</span>
                    </div>
                    {SCORM_THEME_PRESETS.map((preset) => {
                      const selected = activePreset === preset.id
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => handleSelectThemePreset(preset.id)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                              : 'hover:bg-[var(--surface-sunken)] text-[var(--ink)]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              aria-hidden="true"
                              className="w-5 h-5 rounded-lg border flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: preset.preview.bg,
                                borderColor: preset.preview.border,
                              }}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full"
                                style={{ backgroundColor: preset.preview.primary }}
                              />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">{preset.name}</div>
                              <div className="text-[10.5px] text-[var(--ink-muted)] truncate">
                                {preset.tagline}
                              </div>
                            </div>
                          </div>
                          {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      )
                    })}

                    {hasCustomCss && (
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={activePreset === 'custom'}
                        onClick={() => handleSelectThemePreset('custom')}
                        className={`w-full text-left px-2.5 py-2 mt-0.5 rounded-xl flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] transition-colors cursor-pointer ${
                          activePreset === 'custom'
                            ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                            : 'hover:bg-[var(--surface-sunken)] text-[var(--ink)]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-lg bg-[var(--surface-sunken)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                            <Code2 className="w-3 h-3" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {normalizedSettings.customCssName || 'CSS personalizado'}
                            </div>
                            <div className="text-[10.5px] text-[var(--ink-muted)] truncate">
                              Hoja de estilos subida
                            </div>
                          </div>
                        </div>
                        {activePreset === 'custom' && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* SCORM Version Switch */}
            <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)]">
              {(['1.2', '2004'] as const).map((ver) => (
                <button
                  key={ver}
                  type="button"
                  aria-pressed={effectiveSettings.version === ver}
                  onClick={() => resetSession(ver)}
                  className={`px-2 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                    effectiveSettings.version === ver
                      ? 'bg-[var(--surface-card)] text-[var(--ink)] shadow-2xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {ver}
                </button>
              ))}
            </div>

            {/* Faithful Moodle Host Environment Switch: Boost 4.x / Classic / Moodle App */}
            <div className="hidden sm:inline-flex items-center p-0.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)]">
              <button
                type="button"
                aria-pressed={moodleEnv === 'boost'}
                onClick={() => handleSwitchMoodleEnv('boost')}
                aria-label="Emular Moodle Boost"
                title="Moodle Boost 4.x (Escritorio moderno)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  moodleEnv === 'boost'
                    ? 'bg-[var(--surface-card)] text-[var(--word-strong)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Boost</span>
              </button>
              <button
                type="button"
                aria-pressed={moodleEnv === 'classic'}
                onClick={() => handleSwitchMoodleEnv('classic')}
                aria-label="Emular Moodle Classic"
                title="Moodle Classic (Bloques laterales clásicos)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  moodleEnv === 'classic'
                    ? 'bg-[var(--surface-card)] text-[var(--word-strong)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Layout className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Classic</span>
              </button>
              <button
                type="button"
                aria-pressed={moodleEnv === 'app'}
                onClick={() => handleSwitchMoodleEnv('app')}
                aria-label="Emular Moodle App móvil (390px)"
                title="Moodle App (Móvil 390px)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  moodleEnv === 'app'
                    ? 'bg-[var(--surface-card)] text-[var(--word-strong)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">App móvil</span>
              </button>
            </div>

            {effectiveEnv !== 'app' && (
              <div className="hidden lg:inline-flex items-center p-0.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)]">
                <button
                  type="button"
                  aria-pressed={windowMode === 'embedded'}
                  onClick={() => setWindowMode('embedded')}
                  title="Ventana actual de Moodle (incrustado en la página del curso)"
                  className={`px-2 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    windowMode === 'embedded'
                      ? 'bg-[var(--surface-card)] text-[var(--ink)] shadow-2xs font-semibold'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  Incrustado
                </button>
                <button
                  type="button"
                  aria-pressed={windowMode === 'popup'}
                  onClick={() => setWindowMode('popup')}
                  title="Ventana emergente de Moodle (ancho completo)"
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    windowMode === 'popup'
                      ? 'bg-[var(--surface-card)] text-[var(--ink)] shadow-2xs font-semibold'
                      : 'text-[var(--ink-muted)]'
                  }`}
                >
                  <ExternalLink className="w-3 h-3" />
                  Ventana
                </button>
              </div>
            )}

            {/* Bookmarking / Re-entry Test Button */}
            <button
              type="button"
              onClick={handleSimulateReentry}
              title="Cierra y reabre el SCORM conservando página, progreso y respuestas"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--word-soft)] hover:brightness-95 text-[var(--word-strong)] border border-[color-mix(in_srgb,var(--word-strong)_22%,transparent)] text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer min-h-[32px]"
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Probar reentrada</span>
              <span className="sm:hidden">Reentrada</span>
            </button>

            {/* Full Session Wipe */}
            <button
              type="button"
              aria-label="Reiniciar sesión SCORM"
              title="Borrar memoria CMI y empezar desde cero"
              onClick={() => resetSession()}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--border-hairline)]/60 text-[11px] sm:text-xs font-semibold text-[var(--ink)] cursor-pointer min-h-[32px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Reiniciar</span>
            </button>

            {/* CMI Inspector Toggle */}
            <button
              type="button"
              aria-pressed={showConsole}
              onClick={() => setShowConsole((c) => !c)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold border transition-colors cursor-pointer min-h-[32px] ${
                showConsole
                  ? 'bg-[var(--word-btn)] text-white border-transparent'
                  : 'bg-[var(--surface-card)] text-[var(--ink-muted)] hover:text-[var(--ink)] border-[var(--border-hairline)]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Consola CMI</span>
              <span className="sm:hidden">CMI</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full tabular-nums ${
                  showConsole
                    ? 'bg-white/20 text-white'
                    : isCompleted
                      ? 'bg-[var(--success-soft)] text-[var(--success)]'
                      : 'bg-[var(--surface-sunken)] text-[var(--ink-subtle)]'
                }`}
              >
                {suspendBytes}B
              </span>
            </button>
          </div>
          )}
        </header>

        {/* Main Workbench Body */}
        {workbenchTab !== 'preview' ? (
          <ScormPackageInspector
            project={effectiveProject}
            mode={workbenchTab}
            onUpdateSettings={onUpdateSettings}
            onJumpToSection={onJumpToSection}
            onCloseModal={onClose}
          />
        ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Moodle Desktop (Boost 4.x or Classic) OR Moodle Mobile App Viewport */}
          {effectiveEnv !== 'app' ? (
            <div
              className={`flex-1 min-w-0 min-h-0 flex flex-col text-[#1D2125] overflow-hidden ${
                effectiveEnv === 'classic' ? 'bg-[#E9ECEF]' : 'bg-[#F2F4F7]'
              }`}
            >
              {/* Moodle Navbar (Boost vs Classic) */}
              <div
                className={`h-12 px-3 sm:px-4 flex items-center justify-between gap-3 shrink-0 border-b ${
                  effectiveEnv === 'classic'
                    ? 'bg-[#1D2B3A] text-white border-[#0F6CBF] border-b-[3px]'
                    : 'bg-white text-[#1D2125] border-t-[3px] border-t-[#F98012] border-b-[#DEE2E6]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label="Alternar índice del curso Moodle"
                    aria-expanded={courseIndexOpen}
                    onClick={() => setCourseIndexOpen((open) => !open)}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                      effectiveEnv === 'classic'
                        ? 'hover:bg-white/10 text-white'
                        : 'hover:bg-[#F1F3F5] text-[#495057]'
                    }`}
                  >
                    <PanelLeft className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[#F98012] text-white flex items-center justify-center shrink-0 shadow-2xs">
                      <GraduationCap className="w-4 h-4" />
                    </span>
                    <span className="font-bold text-xs sm:text-sm truncate">
                      {effectiveEnv === 'classic'
                        ? 'Moodle Classic · Campus Virtual'
                        : 'Moodle Boost · Campus Virtual'}
                    </span>
                  </div>

                  <nav
                    aria-label="Navegación simulada de Moodle"
                    className="hidden md:flex items-center gap-4 ml-3 text-xs font-medium"
                  >
                    <span
                      className={
                        effectiveEnv === 'classic' ? 'text-white/75' : 'text-[#6C757D]'
                      }
                    >
                      Área personal
                    </span>
                    <span
                      className={
                        effectiveEnv === 'classic'
                          ? 'text-white font-semibold border-b-2 border-[#F98012] py-3.5'
                          : 'text-[#0F6CBF] font-semibold border-b-2 border-[#0F6CBF] py-3.5'
                      }
                    >
                      Mis cursos
                    </span>
                  </nav>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    aria-hidden="true"
                    title="Avisos del campus"
                    className={`relative w-8 h-8 rounded-full hidden sm:inline-flex items-center justify-center ${
                      effectiveEnv === 'classic'
                        ? 'text-white/80 hover:bg-white/10'
                        : 'text-[#495057] hover:bg-[#F8F9FA]'
                    }`}
                  >
                    <Bell className="w-4 h-4" />
                    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#F98012]" />
                  </span>
                  <span
                    aria-hidden="true"
                    title="Ayuda Moodle"
                    className={`w-8 h-8 rounded-full hidden sm:inline-flex items-center justify-center ${
                      effectiveEnv === 'classic'
                        ? 'text-white/80 hover:bg-white/10'
                        : 'text-[#495057] hover:bg-[#F8F9FA]'
                    }`}
                  >
                    <HelpCircle className="w-4 h-4" />
                  </span>
                  <div
                    className={`inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full border ${
                      effectiveEnv === 'classic'
                        ? 'bg-white/10 border-white/20 text-white'
                        : 'bg-[#F8F9FA] border-[#DEE2E6] text-[#343A40]'
                    }`}
                  >
                    <span className="w-6 h-6 rounded-full bg-[#0F6CBF] text-white text-[10px] font-bold flex items-center justify-center">
                      PD
                    </span>
                    <span className="text-xs font-medium hidden md:inline">
                      Prof. Demo
                    </span>
                  </div>
                </div>
              </div>

              {/* Moodle Body: Course Index Drawer + Course Activity Stage */}
              <div className="flex-1 min-h-0 flex overflow-hidden">
                <AnimatePresence initial={false}>
                  {courseIndexOpen && (
                    <motion.aside
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: effectiveEnv === 'classic' ? 236 : 248, opacity: 1 }}
                      exit={{ width: 0, opacity: 0 }}
                      transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
                      aria-label="Índice del curso en Moodle"
                      className={`hidden sm:flex flex-col shrink-0 border-r border-[#DEE2E6] overflow-hidden ${
                        effectiveEnv === 'classic' ? 'bg-[#F8F9FA]' : 'bg-white'
                      }`}
                    >
                      <div className="w-[236px] flex-1 min-h-0 flex flex-col overflow-y-auto p-3 space-y-3">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#6C757D]">
                            {effectiveEnv === 'classic' ? 'Navegación' : 'Índice del curso'}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E9ECEF] text-[#495057]">
                            {effectiveEnv === 'classic' ? 'Classic' : 'Boost 4.x'}
                          </span>
                        </div>

                        <div className="rounded-lg border border-[#E9ECEF] bg-[#F8F9FA] p-2 space-y-1.5">
                          <div className="text-[11px] font-bold text-[#343A40] px-1">
                            Tema 1 · Contenidos
                          </div>
                          <div className="rounded-md bg-[#E7F1FA] border-l-[3px] border-l-[#0F6CBF] px-2.5 py-2 flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <Package className="w-3.5 h-3.5 text-[#C85A00] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#0B5394] truncate">
                                  {courseDisplayTitle}
                                </div>
                                <div className="text-[10px] text-[#495057]">
                                  Paquete SCORM · {effectiveSettings.version}
                                </div>
                              </div>
                            </div>
                            {isCompleted ? (
                              <CheckCircle2
                                className="w-3.5 h-3.5 text-[#146C2E] shrink-0 mt-0.5"
                                aria-label="Actividad completada"
                              />
                            ) : (
                              <Circle
                                className="w-3.5 h-3.5 text-[#ADB5BD] shrink-0 mt-0.5"
                                aria-label="Actividad pendiente"
                              />
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="px-1 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[#6C757D]">
                            <span>Pantallas del SCO</span>
                            <span className="tabular-nums">
                              {snapshot.visitedCount}/{project.sections.length}
                            </span>
                          </div>
                          <ul className="space-y-0.5">
                            {project.sections.map((sec, idx) => {
                              const isVisited = visitedIndices.has(idx)
                              const isCurrent = idx === activeSectionIdx && snapshot.initialized
                              return (
                                <li
                                  key={sec.id}
                                  className={`px-2 py-1.5 rounded-md text-[11.5px] flex items-center gap-2 ${
                                    isCurrent
                                      ? 'bg-[#FFF3E6] text-[#9A4600] font-semibold'
                                      : isVisited
                                        ? 'text-[#1D2125]'
                                        : 'text-[#6C757D]'
                                  }`}
                                >
                                  {isVisited ? (
                                    <Check className="w-3 h-3 text-[#146C2E] shrink-0 stroke-[2.6]" />
                                  ) : (
                                    <span className="w-3 h-3 rounded-full border border-[#CED4DA] shrink-0 inline-block" />
                                  )}
                                  <span className="truncate">
                                    {idx + 1}. {sec.title}
                                  </span>
                                </li>
                              )
                            })}
                          </ul>
                        </div>

                        <div className="mt-auto rounded-lg border border-[#DEE2E6] bg-white p-2.5 text-[11px] space-y-1">
                          <div className="font-bold text-[#343A40]">Calificación Moodle</div>
                          <div className="flex items-center justify-between text-[#495057] tabular-nums">
                            <span>Nota actual:</span>
                            <span className="font-bold text-[#1D2125]">
                              {snapshot.scoreRaw !== '—' ? `${snapshot.scoreRaw} / 100` : '—'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[#6C757D] text-[10.5px]">
                            <span>Criterio:</span>
                            <span>
                              {effectiveSettings.completionRule === 'reading' || !hasQuiz
                                ? 'Lectura 100%'
                                : `Mín. ${effectiveSettings.passingScore}%`}
                            </span>
                          </div>
                        </div>
                      </div>
                    </motion.aside>
                  )}
                </AnimatePresence>

                {/* Moodle Activity Stage (constrained embedded vs popup width) */}
                <div className="flex-1 min-w-0 min-h-0 flex flex-col p-2.5 sm:p-4 gap-2.5 overflow-hidden">
                  {/* Moodle Breadcrumb + Activity Completion Header */}
                  <div className="bg-white border border-[#DEE2E6] rounded-xl px-3.5 py-2.5 shrink-0 shadow-2xs">
                    <nav
                      aria-label="Ruta de navegación de Moodle"
                      className="flex items-center gap-1 text-[11px] text-[#6C757D] min-w-0"
                    >
                      <span className="shrink-0">Mis cursos</span>
                      <ChevronRight className="w-3 h-3 shrink-0" />
                      <span className="truncate">{courseDisplayTitle}</span>
                      <ChevronRight className="w-3 h-3 shrink-0" />
                      <span className="text-[#1D2125] font-semibold shrink-0">
                        Actividad SCORM
                      </span>
                    </nav>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-[#FFF2E5] border border-[#FFD8B4] text-[#C85A00] flex items-center justify-center shrink-0">
                          <Package className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-sm font-bold text-[#1D2125] truncate">
                              {courseDisplayTitle}
                            </h3>
                            {reentryCount > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E8F0FE] text-[#0B57D0] shrink-0">
                                <Bookmark className="w-2.5 h-2.5" />
                                Reentrada #{reentryCount}
                              </span>
                            )}
                          </div>
                          {reentryNotice && (
                            <div className="text-[11px] text-[#0B57D0] font-medium truncate">
                              {reentryNotice}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Authentic Moodle 4.x Activity Completion Pill */}
                      <div
                        data-testid="moodle-completion-pill"
                        aria-live="polite"
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-bold border transition-colors shrink-0 ${
                          isCompleted
                            ? 'bg-[#D1E7DD] text-[#0F5132] border-[#A3CFBB]'
                            : isFailed
                              ? 'bg-[#F8D7DA] text-[#842029] border-[#F1AEB5]'
                              : 'bg-[#F8F9FA] text-[#495057] border-[#DEE2E6]'
                        }`}
                      >
                        {isCompleted ? (
                          <>
                            <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                            <span>
                              Hecho
                              {snapshot.scoreRaw !== '—' ? ` · ${snapshot.scoreRaw}%` : ''}
                            </span>
                          </>
                        ) : isFailed ? (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>
                              Intentado · {snapshot.scoreRaw}% (mín.{' '}
                              {effectiveSettings.passingScore}%)
                            </span>
                          </>
                        ) : (
                          <span>{todoLabel}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Embedded SCORM Player Stage */}
                  <div
                    className={`flex-1 min-h-0 rounded-xl border border-[#DEE2E6] bg-white overflow-hidden shadow-xs flex flex-col transition-all ${
                      windowMode === 'embedded'
                        ? effectiveEnv === 'classic'
                          ? 'w-full max-w-[820px] mx-auto'
                          : 'w-full max-w-[960px] mx-auto'
                        : 'w-full'
                    }`}
                  >
                    <div className="px-3 py-1.5 bg-[#F8F9FA] border-b border-[#DEE2E6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#495057] shrink-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-[#1D2125]">
                          Intento {reentryCount + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">Tema: {activeThemeLabel}</span>
                      </div>
                      <div className="flex items-center gap-2 tabular-nums shrink-0 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            overflowPx > 2
                              ? 'bg-[#FEF3C7] text-[#92400E]'
                              : 'bg-[#E6F4EA] text-[#137333]'
                          }`}
                        >
                          <ShieldCheck className="w-3 h-3" />
                          {overflowPx > 2
                            ? `Desborde CSS: +${overflowPx}px`
                            : 'Encaje: 0 px desborde'}
                        </span>
                        <span>
                          Pág. {activeSectionIdx + 1}/{Math.max(1, project.sections.length)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            effectiveSettings.bookmarking ? 'text-[#0F5132]' : 'text-[#6C757D]'
                          }
                        >
                          {effectiveSettings.bookmarking
                            ? 'Bookmarking activo'
                            : 'Bookmarking desactivado'}
                        </span>
                      </div>
                    </div>

                    <iframe
                      ref={iframeRef}
                      key={iframeKey}
                      onLoad={inspectIframeLayout}
                      title="Vista previa del alumno SCORM"
                      srcDoc={playerHtml}
                      className="w-full flex-1 min-h-0 border-0 bg-white"
                      sandbox="allow-scripts allow-same-origin allow-forms"
                    />
                  </div>
                </div>

                {/* Classic Moodle Right Sideblocks Column on Wide Desktop */}
                {effectiveEnv === 'classic' && windowMode === 'embedded' && (
                  <aside
                    aria-label="Bloques laterales de Moodle Classic"
                    className="hidden lg:flex flex-col w-48 xl:w-56 shrink-0 p-3 pl-0 gap-3 overflow-y-auto"
                  >
                    <div className="rounded-lg bg-white border border-[#DEE2E6] p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#1D2125] border-b border-[#E9ECEF] pb-1.5">
                        Estado de finalización
                      </div>
                      <p className="text-[11px] text-[#495057] leading-relaxed">
                        {isCompleted
                          ? 'Actividad superada y registrada en el libro de calificaciones.'
                          : 'Pendiente de completar según los criterios del recurso.'}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white border border-[#DEE2E6] p-3 text-xs space-y-1.5">
                      <div className="font-bold text-[#1D2125] border-b border-[#E9ECEF] pb-1.5">
                        Modo Classic
                      </div>
                      <p className="text-[11px] text-[#6C757D] leading-relaxed">
                        Simula el ancho central estrecho entre bloques laterales clásicos de Moodle.
                      </p>
                    </div>
                  </aside>
                )}
              </div>
            </div>
          ) : (
            /* Realistic Moodle Mobile App (390px bezel on desktop, full-bleed on mobile) */
            <div className="flex-1 min-w-0 min-h-0 bg-[var(--surface-sunken)] p-0 sm:p-4 flex items-center justify-center overflow-hidden">
              <div className="w-full sm:w-[390px] max-w-full h-full sm:max-h-[800px] sm:rounded-[40px] sm:p-2 sm:bg-[#1B1F24] sm:border sm:border-white/15 sm:shadow-2xl flex flex-col overflow-hidden">
                <div className="flex-1 min-h-0 rounded-none sm:rounded-[32px] bg-white flex flex-col overflow-hidden text-[#1D2125]">
                  {/* Smartphone OS Top Bar (shown on desktop preview bezel) */}
                  <div className="hidden sm:flex items-center justify-between px-5 pt-2 pb-1 bg-[#E66F00] text-white text-[10px] font-semibold shrink-0">
                    <span className="tabular-nums">9:41</span>
                    <span
                      aria-hidden="true"
                      className="w-20 h-3.5 rounded-full bg-[#111317]"
                    />
                    <span className="flex items-center gap-1">
                      <span>5G</span>
                      <span className="inline-block w-3.5 h-2 rounded-[2px] border border-white/80 p-[1px]">
                        <span className="block w-full h-full bg-white rounded-[1px]" />
                      </span>
                    </span>
                  </div>

                  {/* Authentic Moodle App Header Bar */}
                  <div className="bg-[#F98012] text-white px-3 py-2.5 flex items-center justify-between gap-2 shrink-0 shadow-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        aria-label="Volver al curso en Moodle App"
                        onClick={handleSimulateReentry}
                        title="Simular salida y reentrada en Moodle App"
                        className="w-8 h-8 rounded-full hover:bg-black/15 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold leading-tight truncate">
                          {courseDisplayTitle}
                        </div>
                        <div className="text-[10px] text-white/90 truncate">
                          Moodle App · SCORM {effectiveSettings.version}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        title="Sincronización offline lista"
                        aria-label="Sincronizado"
                        className="w-6 h-6 rounded-full bg-black/15 flex items-center justify-center"
                      >
                        <Wifi className="w-3 h-3" />
                      </span>

                      <span
                        data-testid="moodle-completion-pill"
                        aria-live="polite"
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${
                          isCompleted
                            ? 'bg-[#D1E7DD] text-[#0F5132]'
                            : isFailed
                              ? 'bg-[#F8D7DA] text-[#842029]'
                              : 'bg-black/20 text-white'
                        }`}
                      >
                        {isCompleted ? (
                          <>
                            <Check className="w-3 h-3 stroke-[2.8]" />
                            <span>Hecho</span>
                          </>
                        ) : isFailed ? (
                          <span>{snapshot.scoreRaw}%</span>
                        ) : (
                          <span>
                            {snapshot.visitedCount}/{Math.max(1, project.sections.length)}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Mobile Moodle App Context & CSS Overflow Diagnostic Strip */}
                  <div className="px-3 py-1.5 bg-[#F8F9FA] border-b border-[#DEE2E6] flex items-center justify-between gap-2 text-[11px] text-[#495057] shrink-0">
                    <span className="truncate font-medium">
                      {reentryNotice ?? `Tema: ${activeThemeLabel}`}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold ${
                          overflowPx > 2
                            ? 'bg-[#FEF3C7] text-[#92400E]'
                            : 'bg-[#E6F4EA] text-[#137333]'
                        }`}
                      >
                        {overflowPx > 2 ? `+${overflowPx}px desborde` : 'Móvil OK'}
                      </span>
                      <span className="tabular-nums text-[10.5px] text-[#6C757D]">
                        {activeSectionIdx + 1}/{Math.max(1, project.sections.length)}
                      </span>
                    </div>
                  </div>

                  {/* Mobile SCORM Player Iframe */}
                  <iframe
                    ref={iframeRef}
                    key={iframeKey}
                    onLoad={inspectIframeLayout}
                    title="Vista previa del alumno SCORM"
                    srcDoc={playerHtml}
                    className="w-full flex-1 min-h-0 border-0 bg-white"
                    sandbox="allow-scripts allow-same-origin allow-forms"
                  />

                  {/* Smartphone Home Bar (desktop preview only) */}
                  <div
                    aria-hidden="true"
                    className="hidden sm:flex justify-center py-1.5 bg-white border-t border-[#ECEEF1] shrink-0"
                  >
                    <span className="w-24 h-1 rounded-full bg-[#CBD5E1]" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Collapsible Technical CMI Inspector Drawer */}
          {showConsole && (
            <aside
              aria-label="Consola técnica CMI de SCORM"
              className="w-full lg:w-[360px] h-64 lg:h-auto border-t lg:border-t-0 lg:border-l border-[var(--border-hairline)] bg-[var(--surface-card)] flex flex-col min-h-0 shrink-0"
            >
              <div className="p-3 border-b border-[var(--border-hairline)] space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-subtle)]">
                      Estado Moodle
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs font-bold">
                      {isCompleted && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)] shrink-0" />
                      )}
                      <span
                        className={`truncate ${
                          isCompleted
                            ? 'text-[var(--success)]'
                            : isFailed
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--ink)]'
                        }`}
                      >
                        {snapshot.completionStatus}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-subtle)]">
                      Nota / Progreso
                    </div>
                    <div className="mt-1 text-xs font-bold text-[var(--ink)] tabular-nums truncate">
                      {snapshot.scoreRaw !== '—' ? `${snapshot.scoreRaw}%` : 'Sin nota'} ·{' '}
                      {snapshot.visitedCount}/{snapshot.totalSections} págs.
                    </div>
                  </div>
                </div>

                {/* cmi.suspend_data 4096-byte Budget Indicator */}
                <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="font-bold text-[var(--ink)] inline-flex items-center gap-1">
                      <Database className="w-3 h-3 text-[var(--word-strong)]" />
                      <span>cmi.suspend_data</span>
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        suspendPct >= 90
                          ? 'text-[var(--danger)]'
                          : suspendPct >= 70
                            ? 'text-[var(--moodle-strong)]'
                            : 'text-[var(--ink-muted)]'
                      }`}
                    >
                      {suspendBytes} / {suspendLimit} B ({suspendPct}%)
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-[var(--surface-sunken)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        suspendPct >= 90
                          ? 'bg-[var(--danger)]'
                          : suspendPct >= 70
                            ? 'bg-[var(--moodle)]'
                            : 'bg-[var(--word)]'
                      }`}
                      style={{ width: `${Math.max(suspendBytes > 0 ? 4 : 0, suspendPct)}%` }}
                    />
                  </div>

                  {snapshot.suspendData && (
                    <div className="font-mono text-[10px] text-[var(--ink-muted)] truncate">
                      {snapshot.suspendData}
                    </div>
                  )}
                </div>
              </div>

              <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--ink-subtle)]">
                <span>Llamadas SCORM ({effectiveSettings.version})</span>
                <span className="font-mono text-[10px] font-normal tabular-nums">
                  loc: #{activeSectionIdx + 1}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1.5 font-mono text-[11px]">
                {logs.length === 0 ? (
                  <div className="text-[var(--ink-subtle)] py-4 text-center">
                    Esperando inicialización del reproductor…
                  </div>
                ) : (
                  logs.map((entry) => (
                    <div
                      key={entry.id}
                      className={`rounded-lg px-2.5 py-1.5 border ${
                        entry.statusType === 'success'
                          ? 'bg-[var(--success-soft)] border-[color-mix(in_srgb,var(--success)_30%,transparent)] text-[var(--ink)]'
                          : entry.statusType === 'warn'
                            ? 'bg-[var(--danger-soft)] border-[color-mix(in_srgb,var(--danger)_30%,transparent)] text-[var(--ink)]'
                            : 'bg-[var(--surface-base)] border-[var(--border-hairline)] text-[var(--ink-muted)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] opacity-75">
                        <span>{entry.method}</span>
                        <span>{entry.timestamp}</span>
                      </div>
                      {entry.key && (
                        <div className="mt-0.5 break-all text-[var(--ink)]">
                          <span className="text-[var(--word-strong)]">{entry.key}</span> ={' '}
                          <span className="text-[var(--moodle-strong)]">
                            &ldquo;{entry.value}&rdquo;
                          </span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </aside>
          )}
        </div>
        )}
      </motion.div>
    </div>
  )
}

export function MoodleSimulatorModal({ open, ...props }: MoodleSimulatorModalProps) {
  return (
    <AnimatePresence>
      {open ? <MoodleSimulatorDialog {...props} /> : null}
    </AnimatePresence>
  )
}
