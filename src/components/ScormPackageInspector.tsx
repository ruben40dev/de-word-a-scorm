import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  GraduationCap,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react'
import { auditScormPackage, type AuditQuickFix } from '../lib/scormAuditor'
import type { CourseProject, ScormSettings } from '../types/course'

interface ScormPackageInspectorProps {
  project: CourseProject
  mode: 'audit' | 'files'
  onUpdateSettings?: (patch: Partial<ScormSettings>) => void
  onJumpToSection?: (sectionId: string) => void
  onCloseModal: () => void
}

type InspectFileKey =
  | 'imsmanifest.xml'
  | 'index.html'
  | 'assets/theme.css'
  | 'assets/styles.css'
  | 'assets/scorm-runtime.js'
  | 'assets/player.js'
  | 'assets/project.json'

const FILE_TABS: Array<{ key: InspectFileKey; label: string }> = [
  { key: 'imsmanifest.xml', label: 'imsmanifest.xml' },
  { key: 'index.html', label: 'index.html' },
  { key: 'assets/theme.css', label: 'assets/theme.css' },
  { key: 'assets/styles.css', label: 'assets/styles.css' },
  { key: 'assets/scorm-runtime.js', label: 'scorm-runtime.js' },
  { key: 'assets/player.js', label: 'player.js' },
  { key: 'assets/project.json', label: 'project.json' },
]

export function ScormPackageInspector({
  project,
  mode,
  onUpdateSettings,
  onJumpToSection,
  onCloseModal,
}: ScormPackageInspectorProps) {
  const [selectedFile, setSelectedFile] = useState<InspectFileKey>('imsmanifest.xml')
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle')

  const report = useMemo(() => auditScormPackage(project), [project])
  const { artifacts } = report

  const fileContents: Record<InspectFileKey, string> = {
    'imsmanifest.xml': artifacts.manifestXml,
    'index.html': artifacts.indexHtml,
    'assets/theme.css': artifacts.themeCss,
    'assets/styles.css': artifacts.css,
    'assets/scorm-runtime.js': artifacts.runtimeJs,
    'assets/player.js': artifacts.playerJs,
    'assets/project.json': artifacts.projectJson,
  }

  const activeContent = fileContents[selectedFile]
  const totalQuestions = project.sections.reduce((acc, s) => acc + s.quiz.length, 0)
  const gradedByQuiz = totalQuestions > 0 && project.settings.completionRule !== 'reading'

  const handleApplyFix = (fix: AuditQuickFix) => {
    if (fix.kind === 'switch-scorm-12') {
      onUpdateSettings?.({ version: '1.2' })
      return
    }
    if (fix.kind === 'sync-completion-rule') {
      onUpdateSettings?.({
        completionRule: totalQuestions > 0 ? 'hybrid' : 'reading',
      })
      return
    }
    if (fix.kind === 'add-responsive-css-fix') {
      const mobilePatch =
        '\n/* Ajuste responsivo automático para Moodle móvil */\n.card, .content-block, img { max-width: 100%; height: auto; box-sizing: border-box; }\n.table-wrap { width: 100%; max-width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }\n'
      onUpdateSettings?.({
        customCss: `${project.settings.customCss.trim()}${mobilePatch}`.trim(),
      })
      return
    }
    if (fix.kind === 'jump-section') {
      onJumpToSection?.(fix.sectionId)
      onCloseModal()
    }
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeContent)
      setCopyState('copied')
      window.setTimeout(() => setCopyState('idle'), 1800)
    } catch {
      setCopyState('error')
      window.setTimeout(() => setCopyState('idle'), 2600)
    }
  }

  const handleDownloadSingleFile = () => {
    const blob = new Blob([activeContent], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = selectedFile.split('/').pop() || 'archivo.txt'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 2500)
  }

  if (mode === 'audit') {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">
        {/* Real Diagnostic Summary Strip */}
        <div className="max-w-4xl mx-auto rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 font-bold text-base tabular-nums ${
                report.errorCount > 0
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                  : report.warningCount > 0
                    ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)]'
                    : 'bg-[var(--success-soft)] text-[var(--success)]'
              }`}
            >
              {report.scorePercent}%
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[var(--ink)] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--word-strong)] shrink-0" />
                <span>Auditoría real del paquete .zip</span>
              </h3>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">
                {report.passCount} correctas · {report.warningCount} avisos · {report.errorCount}{' '}
                errores · {artifacts.filesCount} archivos reales ({artifacts.assetsCount} multimedia)
              </p>
            </div>
          </div>

          <div className="text-xs font-mono text-[var(--ink-muted)] bg-[var(--surface-sunken)] px-3 py-1.5 rounded-full border border-[var(--border-hairline)] tabular-nums">
            {artifacts.filename}
          </div>
        </div>

        {/* Checklist */}
        <div className="max-w-4xl mx-auto space-y-2.5">
          {report.checks.map((chk) => {
            const Icon =
              chk.severity === 'error'
                ? XCircle
                : chk.severity === 'warning'
                  ? AlertTriangle
                  : CheckCircle2
            const badgeStyle =
              chk.severity === 'error'
                ? 'border-[var(--danger)]/35 bg-[var(--danger-soft)]/50'
                : chk.severity === 'warning'
                  ? 'border-[var(--moodle)]/35 bg-[var(--moodle-soft)]/45'
                  : 'border-[var(--border-hairline)] bg-[var(--surface-card)]'
            const iconColor =
              chk.severity === 'error'
                ? 'text-[var(--danger)]'
                : chk.severity === 'warning'
                  ? 'text-[var(--moodle-strong)]'
                  : 'text-[var(--success)]'

            return (
              <div
                key={chk.id}
                className={`rounded-2xl border px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 ${badgeStyle}`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                      {chk.title}
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                      {chk.detail}
                    </p>
                  </div>
                </div>

                {chk.fix && (
                  <button
                    type="button"
                    onClick={() => handleApplyFix(chk.fix!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-card)] hover:bg-[var(--word-soft)] text-[var(--word-strong)] border border-[var(--border-hairline)] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    <Wrench className="w-3 h-3" />
                    <span>{chk.fix.label}</span>
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
      {/* Real Package Source Files Inspector */}
      <div className="max-w-5xl mx-auto rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] overflow-hidden">
        <div className="px-4 py-3 bg-[var(--surface-sunken)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {FILE_TABS.map((tab) => {
              const active = selectedFile === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setSelectedFile(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--word-btn)] text-white'
                      : 'bg-[var(--surface-card)] text-[var(--ink-muted)] hover:text-[var(--ink)] border border-[var(--border-hairline)]'
                  }`}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-semibold text-[var(--ink)] hover:border-[var(--word-strong)] cursor-pointer"
            >
              {copyState === 'copied' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                  <span>Copiado</span>
                </>
              ) : copyState === 'error' ? (
                <span>Usa Descargar o Ctrl+C</span>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar código</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadSingleFile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar</span>
            </button>
          </div>
        </div>

        <pre className="p-4 text-[11.5px] leading-relaxed font-mono text-[var(--ink)] overflow-x-auto max-h-[340px] bg-[var(--surface-base)]/60">
          <code>{activeContent}</code>
        </pre>
      </div>

      {/* Exact Recommended Moodle LMS Activity Settings */}
      <div className="max-w-5xl mx-auto rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[var(--moodle-soft)] text-[var(--moodle-strong)] flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-[var(--ink)]">
              Configuración exacta recomendada al subir el .zip a Moodle
            </h3>
            <p className="text-xs text-[var(--ink-muted)]">
              Evita los fallos más habituales en Moodle 4.x, Moodle Classic y Moodle Mobile App.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="font-semibold text-[var(--ink)]">1. Subida del archivo</div>
            <p className="text-[var(--ink-muted)] leading-relaxed">
              Activa edición en Moodle → <strong>Añadir actividad → Paquete SCORM</strong> (o arrastra el{' '}
              <code className="font-mono text-[var(--word-strong)]">.zip</code> sin descomprimir).{' '}
              <code className="font-mono">imsmanifest.xml</code> ya está en la raíz.
            </p>
          </div>

          <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="font-semibold text-[var(--ink)]">
              2. Apariencia (Desktop y Moodle App)
            </div>
            <p className="text-[var(--ink-muted)] leading-relaxed">
              <strong>Mostrar paquete:</strong> Ventana actual ·{' '}
              <strong>Omitir página de estructura:</strong> Siempre ·{' '}
              <strong>Estructura en reproductor:</strong> Deshabilitado (evita doble menú lateral).
            </p>
          </div>

          <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="font-semibold text-[var(--ink)]">3. Calificación en Moodle</div>
            <p className="text-[var(--ink-muted)] leading-relaxed">
              {gradedByQuiz ? (
                <>
                  Tu paquete incluye evaluación: usa <strong>Calificación más alta</strong> (escala 0–100, aprobado en{' '}
                  <strong>{project.settings.passingScore}%</strong>).
                </>
              ) : (
                <>
                  Curso de lectura: selecciona <strong>Objetos de aprendizaje</strong> para marcar superado cuando recorran todas las pantallas.
                </>
              )}
            </p>
          </div>

          <div className="rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="font-semibold text-[var(--ink)]">4. Temas de Moodle vs CSS del curso</div>
            <p className="text-[var(--ink-muted)] leading-relaxed">
              El tema global del campus (<em>Boost, Classic, Moove</em>) no cambia el interior de tu SCORM. El estilo del temario viaja en{' '}
              <code className="font-mono">assets/theme.css</code> aislado para no romperse en móvil.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
