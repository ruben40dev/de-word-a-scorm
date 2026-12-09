import { useState } from 'react'
import { motion } from 'motion/react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FilePlus2,
  HelpCircle,
  Plus,
  Trash2,
} from 'lucide-react'
import type { CourseSection } from '../types/course'

interface StudioSidebarProps {
  sections: CourseSection[]
  activeId: string
  onSelect: (id: string) => void
  onMove: (id: string, direction: -1 | 1) => void
  onDelete: (id: string) => void
  onAddEmptySection: () => void
  onUploadNew: () => void
}

export function StudioSidebar({
  sections,
  activeId,
  onSelect,
  onMove,
  onDelete,
  onAddEmptySection,
  onUploadNew,
}: StudioSidebarProps) {
  const [mobileOpen, setMobileOpen] = useState(false)

  const totalMinutes = sections.reduce((acc, s) => acc + s.estimatedMinutes, 0)
  const totalQuestions = sections.reduce((acc, s) => acc + s.quiz.length, 0)
  const activeIndex = Math.max(
    0,
    sections.findIndex((s) => s.id === activeId),
  )
  const activeSection = sections[activeIndex]

  const listContent = (
    <div className="flex flex-col gap-1">
      {sections.map((sec, idx) => {
        const isActive = sec.id === activeId
        return (
          <div
            key={sec.id}
            className={`group relative rounded-2xl transition-colors ${
              isActive
                ? 'bg-[var(--word-soft)]'
                : 'bg-transparent hover:bg-[var(--surface-sunken)]'
            }`}
          >
            <button
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                onSelect(sec.id)
                setMobileOpen(false)
              }}
              className="w-full text-left px-3 py-2.5 flex items-start gap-2.5 cursor-pointer pr-24 lg:pr-24"
            >
              <span
                className={`mt-0.5 w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums transition-colors ${
                  isActive
                    ? 'bg-[var(--word-btn)] text-white'
                    : 'bg-[var(--surface-sunken)] text-[var(--ink-muted)]'
                }`}
              >
                {idx + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={`text-[13.5px] leading-snug line-clamp-2 ${
                    isActive
                      ? 'font-semibold text-[var(--word-strong)]'
                      : 'font-medium text-[var(--ink)]'
                  }`}
                >
                  {sec.title}
                </div>
                <div className="mt-1 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-[var(--ink-subtle)] tabular-nums">
                  <span className="whitespace-nowrap">{sec.estimatedMinutes} min</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">{sec.wordCount} pal.</span>
                  {sec.quiz.length > 0 && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-[var(--moodle-soft)] text-[var(--moodle-strong)] font-semibold whitespace-nowrap">
                      <HelpCircle className="w-2.5 h-2.5" />
                      {sec.quiz.length}
                    </span>
                  )}
                </div>
              </div>
            </button>

            <div className="absolute right-1.5 top-1.5 flex items-center gap-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                aria-label={`Subir sección ${idx + 1}`}
                disabled={idx === 0}
                onClick={() => onMove(sec.id, -1)}
                className="min-w-[30px] min-h-[30px] p-1.5 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-card)] disabled:opacity-25 flex items-center justify-center cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label={`Bajar sección ${idx + 1}`}
                disabled={idx === sections.length - 1}
                onClick={() => onMove(sec.id, 1)}
                className="min-w-[30px] min-h-[30px] p-1.5 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-card)] disabled:opacity-25 flex items-center justify-center cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              {sections.length > 1 && (
                <button
                  type="button"
                  aria-label={`Eliminar sección ${idx + 1}`}
                  onClick={() => onDelete(sec.id)}
                  className="min-w-[30px] min-h-[30px] p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )

  return (
    <>
      <div className="lg:hidden mb-3">
        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls="mobile-toc-sheet"
          onClick={() => setMobileOpen((o) => !o)}
          className="w-full rounded-[20px] bg-[var(--surface-card)] border border-[var(--border-hairline)] px-4 py-3 flex items-center justify-between gap-3 cursor-pointer min-h-[48px]"
          style={{ boxShadow: 'var(--shadow-card)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-6 h-6 rounded-full bg-[var(--word-btn)] text-white text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
              {activeIndex + 1}
            </span>
            <span className="text-sm font-semibold text-[var(--ink)] truncate">
              {activeSection?.title ?? 'Secciones'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs text-[var(--ink-muted)] tabular-nums">
            <span>
              {activeIndex + 1}/{sections.length}
            </span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${mobileOpen ? 'rotate-180' : ''}`}
            />
          </div>
        </button>

        {mobileOpen && (
          <motion.div
            id="mobile-toc-sheet"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-2 rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-hairline)] p-3 max-h-[60dvh] overflow-y-auto overscroll-contain"
            style={{ boxShadow: 'var(--shadow-float)' }}
          >
            {listContent}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onAddEmptySection()
                  setMobileOpen(false)
                }}
                className="py-2.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-tonal)] text-xs font-medium text-[var(--ink)] flex items-center justify-center gap-1.5 cursor-pointer min-h-[42px]"
              >
                <Plus className="w-3.5 h-3.5" />
                Nueva sección
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false)
                  onUploadNew()
                }}
                className="py-2.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer min-h-[42px]"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Nuevo Word
              </button>
            </div>
          </motion.div>
        )}
      </div>

      <aside
        className="hidden lg:flex flex-col sticky top-20 max-h-[calc(100dvh-6.2rem)] rounded-[28px] bg-[var(--surface-card)] border border-[var(--border-hairline)] p-4"
        style={{ boxShadow: 'var(--shadow-card)' }}
      >
        <div className="flex items-center justify-between px-1.5 pb-3 border-b border-[var(--border-hairline)]">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              Índice del curso
            </div>
            <div className="text-xs text-[var(--ink-muted)] mt-0.5 tabular-nums">
              {sections.length} {sections.length === 1 ? 'sección' : 'secciones'} · {totalMinutes} min
              {totalQuestions > 0 ? ` · ${totalQuestions} preg.` : ''}
            </div>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={onAddEmptySection}
            title="Añadir nueva sección vacía"
            aria-label="Añadir nueva sección vacía"
            className="w-8 h-8 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-[var(--ink-muted)] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </motion.button>
        </div>

        <div className="mt-2.5 flex-1 overflow-y-auto pr-1">{listContent}</div>
      </aside>
    </>
  )
}
