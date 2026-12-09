import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangle,
  Check,
  Download,
  FileArchive,
  GraduationCap,
  ShieldCheck,
  X,
} from 'lucide-react'
import { auditScormPackage } from '../lib/scormAuditor'
import { generateScormZip } from '../lib/scormGenerator'
import { getScormThemePreset } from '../lib/scormThemes'
import { microSfx } from '../lib/microSfx'
import { useModalFocus } from '../lib/useModalFocus'
import { ThemeStylePicker } from './ThemeStylePicker'
import type {
  CompletionRule,
  CourseProject,
  ScormSettings,
  ScormVersion,
} from '../types/course'

interface ExportModalProps {
  open: boolean
  project: CourseProject
  onClose: () => void
  onUpdateTitle: (title: string) => void
  onUpdateSettings: (patch: Partial<ScormSettings>) => void
}

interface ExportResult {
  filename: string
  sizeKb: number
  filesCount: number
  assetsCount: number
}

function ExportModalDialog({
  project,
  onClose,
  onUpdateTitle,
  onUpdateSettings,
}: Omit<ExportModalProps, 'open'>) {
  const [exporting, setExporting] = useState(false)
  const [result, setResult] = useState<ExportResult | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  useModalFocus(dialogRef)

  const totalQuestions = project.sections.reduce((acc, s) => acc + s.quiz.length, 0)
  const auditReport = useMemo(() => auditScormPackage(project), [project])
  const activeStyleLabel =
    project.settings.themePreset === 'custom'
      ? project.settings.customCssName
        ? `CSS propio (${project.settings.customCssName})`
        : 'CSS personalizado'
      : getScormThemePreset(project.settings.themePreset).name

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleExport = async () => {
    setExporting(true)
    try {
      const generated = await generateScormZip(project)
      const url = URL.createObjectURL(generated.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = generated.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)

      microSfx.playSuccess()
      setResult({
        filename: generated.filename,
        sizeKb: Math.max(1, Math.round(generated.blob.size / 1024)),
        filesCount: generated.filesCount,
        assetsCount: generated.assetsCount,
      })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 6 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Exportar paquete SCORM"
        className="w-full max-w-2xl rounded-[28px] bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-float)' }}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[var(--moodle-soft)] text-[var(--moodle-strong)] flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[var(--ink)] truncate">
                Exportar a SCORM para Moodle
              </h2>
              <p className="text-xs text-[var(--ink-muted)] truncate">
                Genera un .zip validado con imsmanifest.xml y reproductor offline.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="p-2 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5 max-h-[72dvh] overflow-y-auto">
          <div>
            <label
              htmlFor="scorm-title-input"
              className="block text-xs font-semibold text-[var(--ink-muted)] mb-1.5"
            >
              Nombre del curso en Moodle
            </label>
            <input
              id="scorm-title-input"
              data-autofocus
              type="text"
              value={project.title}
              onChange={(e) => onUpdateTitle(e.target.value)}
              className="w-full rounded-2xl bg-[var(--surface-base)] border border-[var(--border-hairline)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] focus:border-[var(--word-strong)]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[var(--ink-muted)]">
                Estilo visual del SCORM
              </span>
              <span className="text-[11px] font-medium text-[var(--word-strong)]">
                {activeStyleLabel}
              </span>
            </div>
            <ThemeStylePicker
              projectId={project.id}
              settings={project.settings}
              onUpdateSettings={onUpdateSettings}
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
              Versión del estándar SCORM
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  {
                    id: '1.2' as ScormVersion,
                    title: 'SCORM 1.2',
                    sub: 'Recomendado · Máxima estabilidad en Moodle',
                  },
                  {
                    id: '2004' as ScormVersion,
                    title: 'SCORM 2004 (3ª Ed.)',
                    sub: 'Completion + Success separados',
                  },
                ] as const
              ).map((opt) => {
                const active = project.settings.version === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateSettings({ version: opt.id })}
                    className={`text-left rounded-[20px] p-3.5 border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--moodle-soft)]/85 border-[var(--moodle)]'
                        : 'bg-[var(--surface-base)] border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="text-sm font-semibold text-[var(--ink)]">{opt.title}</div>
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug">
                      {opt.sub}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
              Criterio de superación en Moodle
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: 'hybrid' as CompletionRule, label: 'Lectura + Quiz' },
                  { id: 'reading' as CompletionRule, label: 'Solo lectura' },
                  { id: 'quiz' as CompletionRule, label: 'Solo Quiz' },
                ] as const
              ).map((rule) => {
                const active = project.settings.completionRule === rule.id
                const disabled = rule.id === 'quiz' && totalQuestions === 0
                return (
                  <button
                    key={rule.id}
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => onUpdateSettings({ completionRule: rule.id })}
                    className={`py-2 px-3 rounded-full text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed min-h-[38px] ${
                      active
                        ? 'bg-[var(--word-soft)] text-[var(--word-strong)] border-[var(--word-strong)]'
                        : 'bg-[var(--surface-base)] text-[var(--ink-muted)] border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)]'
                    }`}
                  >
                    {rule.label}
                  </button>
                )
              })}
            </div>
          </div>

          {totalQuestions > 0 && project.settings.completionRule !== 'reading' && (
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-muted)] mb-1">
                <span>Nota mínima para aprobar</span>
                <span className="text-[var(--moodle-strong)] tabular-nums">
                  {project.settings.passingScore}%
                </span>
              </div>
              <input
                type="range"
                min={40}
                max={100}
                step={5}
                value={project.settings.passingScore}
                onChange={(e) =>
                  onUpdateSettings({ passingScore: Number(e.target.value) })
                }
                className="w-full accent-[var(--moodle-btn)]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                { key: 'showToc', label: 'Índice lateral' },
                { key: 'showProgress', label: 'Barra progreso' },
                { key: 'bookmarking', label: 'Bookmarking' },
              ] as const
            ).map((toggle) => {
              const checked = project.settings[toggle.key]
              return (
                <button
                  key={toggle.key}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => onUpdateSettings({ [toggle.key]: !checked })}
                  className={`rounded-2xl px-3.5 py-2.5 border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors min-h-[40px] ${
                    checked
                      ? 'bg-[var(--word-soft)]/50 border-[var(--word-strong)] text-[var(--ink)]'
                      : 'bg-[var(--surface-base)] border-[var(--border-hairline)] text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)]'
                  }`}
                >
                  <span>{toggle.label}</span>
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center text-white ${
                      checked ? 'bg-[var(--word-btn)]' : 'bg-[var(--border-strong)]'
                    }`}
                  >
                    {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                </button>
              )
            })}
          </div>

          {result && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-[20px] bg-[var(--success-soft)] border border-[color-mix(in_srgb,var(--success)_28%,transparent)] p-4 flex items-start gap-3"
            >
              <div className="w-8 h-8 rounded-full bg-[var(--success)] text-white flex items-center justify-center shrink-0">
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current stroke-[2.8]">
                  <motion.path
                    d="M5 13l4 4L19 7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                  />
                </svg>
              </div>
              <div className="text-xs leading-relaxed">
                <div className="font-semibold text-[var(--ink)] flex items-center gap-1.5">
                  <FileArchive className="w-3.5 h-3.5 text-[var(--success)]" />
                  <span>{result.filename} descargado</span>
                </div>
                <div className="text-[var(--ink-muted)] mt-0.5 tabular-nums">
                  {result.sizeKb} KB · {result.filesCount} archivos ({result.assetsCount}{' '}
                  {result.assetsCount === 1 ? 'imagen extraída' : 'imágenes extraídas'}) · Estilo:{' '}
                  {activeStyleLabel}.
                </div>
              </div>
            </motion.div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 bg-[var(--surface-sunken)] border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2.5">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold tabular-nums ${
              auditReport.errorCount > 0
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : auditReport.warningCount > 0
                  ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)]'
                  : 'bg-[var(--success-soft)] text-[var(--success)]'
            }`}
          >
            {auditReport.errorCount > 0 || auditReport.warningCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {auditReport.errorCount > 0
                ? `${auditReport.errorCount} error(es) antes de Moodle`
                : auditReport.warningCount > 0
                  ? `${auditReport.scorePercent}% · ${auditReport.warningCount} aviso(s)`
                  : `Paquete validado · ${auditReport.artifacts.filesCount} archivos`}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-full text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-tonal)] cursor-pointer min-h-[40px]"
            >
              Cerrar
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              disabled={exporting}
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--moodle-btn)] hover:bg-[var(--moodle-btn-hover)] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 min-h-[42px]"
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'Empaquetando…' : 'Descargar paquete SCORM (.zip)'}</span>
            </motion.button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

export function ExportModal({ open, ...props }: ExportModalProps) {
  return (
    <AnimatePresence>
      {open ? <ExportModalDialog {...props} /> : null}
    </AnimatePresence>
  )
}
