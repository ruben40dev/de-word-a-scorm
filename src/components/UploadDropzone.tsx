import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  AlertCircle,
  ArrowRight,
  Clock,
  FileText,
  GraduationCap,
  Layers,
  Palette,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react'
import { BrandMark } from './BrandMark'
import type { CourseProject } from '../types/course'

interface UploadDropzoneProps {
  isLoading: boolean
  error: string | null
  savedProject: CourseProject | null
  onSelectFile: (file: File) => void
  onLoadSample: () => void
  onResumeSaved: () => void
  onClearError: () => void
}

const GOOGLE_EASE: [number, number, number, number] = [0.2, 0, 0, 1]

export function UploadDropzone({
  isLoading,
  error,
  savedProject,
  onSelectFile,
  onLoadSample,
  onResumeSaved,
  onClearError,
}: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = cardRef.current
    if (!el) return
    const clientX = e.clientX
    const clientY = e.clientY
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${clientX - rect.left}px`)
      el.style.setProperty('--my', `${clientY - rect.top}px`)
    })
  }

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    onClearError()
    onSelectFile(files[0])
  }

  return (
    <div className="relative flex-1 flex flex-col items-center justify-center px-4 py-8 sm:py-14 overflow-x-clip">
      <div className="relative z-10 w-full max-w-[760px] flex flex-col items-center">
        {/* Charming, crisp animated Word -> Google -> SCORM bridge visual */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.36, ease: GOOGLE_EASE }}
          className="mb-4 flex items-center gap-2.5"
          aria-hidden="true"
        >
          <motion.div
            initial={{ x: -18, rotate: -8 }}
            animate={{ x: 0, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24, delay: 0.05 }}
            className="w-10 h-10 rounded-2xl bg-[var(--word-soft)] border border-[color-mix(in_srgb,var(--word)_22%,var(--border-hairline))] flex items-center justify-center shadow-2xs"
          >
            <FileText className="w-5 h-5 text-[var(--word)]" />
          </motion.div>

          <div className="flex items-center gap-1.5 px-1">
            {[
              { color: '#1A73E8', delay: 0.1 },
              { color: '#34A853', delay: 0.18 },
              { color: '#F98012', delay: 0.26 },
            ].map((dot, idx) => (
              <motion.span
                key={idx}
                initial={{ scale: 0.4, opacity: 0.4 }}
                animate={{ scale: [0.85, 1.18, 0.85], opacity: [0.55, 1, 0.55] }}
                transition={{
                  duration: 1.8,
                  repeat: Infinity,
                  delay: dot.delay,
                  ease: 'easeInOut',
                }}
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: dot.color }}
              />
            ))}
          </div>

          <motion.div
            initial={{ x: 18, rotate: 8 }}
            animate={{ x: 0, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24, delay: 0.05 }}
            className="w-10 h-10 rounded-2xl bg-[var(--moodle-soft)] border border-[color-mix(in_srgb,var(--moodle)_26%,var(--border-hairline))] flex items-center justify-center shadow-2xs"
          >
            <GraduationCap className="w-5 h-5 text-[var(--moodle)]" />
          </motion.div>
        </motion.div>

        {/* Upper hero texts: slide smoothly from the left */}
        <motion.div
          initial={{ opacity: 0, x: -34 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.38, ease: GOOGLE_EASE }}
          className="w-full flex flex-col items-center"
        >
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-xs font-medium text-[var(--ink-muted)] mb-4 shadow-2xs max-w-full">
            <span className="w-2 h-2 rounded-full bg-[var(--success)] shrink-0" />
            <span className="truncate">
              100% en tu navegador · Offline · Privacidad total
            </span>
          </div>

          <BrandMark size="hero" />
        </motion.div>

        {/* Lower content texts & Google sheet: slide smoothly from the right */}
        <motion.div
          initial={{ opacity: 0, x: 34 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.42, delay: 0.04, ease: GOOGLE_EASE }}
          className="w-full flex flex-col items-center"
        >
          <p className="mt-3.5 text-center text-sm sm:text-[15.5px] text-[var(--ink-muted)] max-w-[56ch] text-pretty leading-relaxed">
            Convierte tu documento Word (
            <code className="text-[var(--word-strong)] font-medium">.docx</code>
            ) en un curso SCORM interactivo listo para Moodle, ajustando cada detalle al instante.
          </p>

          {savedProject && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.985 }}
              onClick={onResumeSaved}
              className="mt-5 inline-flex items-center gap-2.5 px-4 py-2 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--surface-sunken)] hover:border-[var(--border-strong)] text-xs sm:text-sm font-medium text-[var(--ink)] transition-colors cursor-pointer max-w-full shadow-2xs"
            >
              <Clock className="w-4 h-4 text-[var(--word-strong)] shrink-0" />
              <span className="truncate">
                Continuar borrador:{' '}
                <strong className="font-semibold">{savedProject.title}</strong>
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--ink-subtle)] shrink-0" />
            </motion.button>
          )}

          {/* Elevated Official Google Workspace Sheet Dropzone */}
          <motion.div
            ref={cardRef}
            onPointerMove={handlePointerMove}
            onDragOver={(e) => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setIsDragging(false)
              handleFiles(e.dataTransfer.files)
            }}
            animate={{ scale: isDragging ? 1.008 : 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.85 }}
            className={`group relative mt-6 w-full rounded-[28px] border transition-colors p-6 sm:p-10 text-center ${
              isDragging
                ? 'border-[var(--word-strong)] bg-[var(--word-soft)]/55'
                : 'border-[var(--border-hairline)] bg-[var(--surface-card)]'
            }`}
            style={{
              boxShadow: 'var(--shadow-card)',
            }}
          >
            {/* Subtle Google state-layer spotlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[28px] opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              style={{
                background:
                  'radial-gradient(380px circle at var(--mx, 50%) var(--my, 50%), color-mix(in srgb, var(--word) 4.5%, transparent), transparent 65%)',
              }}
            />

            <input
              ref={inputRef}
              type="file"
              accept=".docx,.doc,.zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/zip"
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files)
                e.target.value = ''
              }}
            />

            {isLoading ? (
              <div className="py-6 flex flex-col items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-[var(--word-soft)] flex items-center justify-center animate-pulse">
                  <FileText className="w-7 h-7 text-[var(--word-strong)]" />
                </div>
                <div className="space-y-2 w-full max-w-xs">
                  <div className="h-3.5 rounded-full bg-[var(--surface-sunken)] animate-pulse w-3/4 mx-auto" />
                  <div className="h-2.5 rounded-full bg-[var(--surface-sunken)] animate-pulse w-1/2 mx-auto" />
                </div>
                <p className="text-sm font-medium text-[var(--ink-muted)]">
                  Analizando estructura, imágenes y archivos del paquete…
                </p>
              </div>
            ) : (
              <div className="relative z-10 flex flex-col items-center">
                <h2 className="text-lg sm:text-xl font-medium tracking-tight text-[var(--ink)]">
                  Arrastra tu archivo Word (.docx) o SCORM (.zip)
                </h2>
                <p className="mt-1.5 text-sm text-[var(--ink-muted)] max-w-[48ch] text-pretty">
                  Convierte un Word a SCORM en segundos o abre un .zip existente para corregir textos, estilos CSS y errores reales de Moodle.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => inputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[var(--word-btn)] hover:bg-[var(--word-btn-hover)] text-white font-medium text-sm transition-colors cursor-pointer min-h-[42px] shadow-2xs"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Abrir .docx o .zip SCORM</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={onLoadSample}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-tonal)] border border-[var(--border-hairline)] text-[var(--ink)] font-medium text-sm transition-colors cursor-pointer min-h-[42px]"
                  >
                    <Sparkles className="w-4 h-4 text-[var(--moodle)]" />
                    <span>Probar con ejemplo</span>
                  </motion.button>
                </div>
              </div>
            )}
          </motion.div>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              role="alert"
              className="mt-4 w-full rounded-[20px] bg-[var(--danger-soft)] border border-[color-mix(in_srgb,var(--danger)_28%,transparent)] px-4 py-3.5 flex items-start gap-3 text-left"
            >
              <AlertCircle className="w-5 h-5 text-[var(--danger)] shrink-0 mt-0.5" />
              <div className="text-sm text-[var(--ink)] leading-relaxed flex-1">
                {error}
              </div>
              <button
                type="button"
                aria-label="Cerrar mensaje de error"
                onClick={onClearError}
                className="p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {/* Crisp Google Material 3 Tonal Cards */}
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full text-left">
            <div className="rounded-[24px] bg-[var(--surface-sunken)] border border-[var(--border-hairline)] px-4 py-3.5 flex items-start gap-3">
              <Layers className="w-4 h-4 text-[var(--word-strong)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-[var(--ink)]">
                  Edición libre tipo Word
                </div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                  Haz clic y edita texto, tamaños, tablas o convierte fragmentos en carrusel y quiz.
                </div>
              </div>
            </div>
            <div className="rounded-[24px] bg-[var(--surface-sunken)] border border-[var(--border-hairline)] px-4 py-3.5 flex items-start gap-3">
              <Palette className="w-4 h-4 text-[var(--moodle-strong)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-[var(--ink)]">
                  Temas CSS y paquetes .zip
                </div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                  Aplica estilos al instante, sube tu .css/.zip o corrige un SCORM ya existente.
                </div>
              </div>
            </div>
            <div className="rounded-[24px] bg-[var(--surface-sunken)] border border-[var(--border-hairline)] px-4 py-3.5 flex items-start gap-3">
              <GraduationCap className="w-4 h-4 text-[var(--word-strong)] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-[var(--ink)]">
                  Pruebas y auditoría Moodle
                </div>
                <div className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
                  Verifica el .zip real, imsmanifest.xml, Moodle Boost/Classic y vista móvil 390px.
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  )
}
