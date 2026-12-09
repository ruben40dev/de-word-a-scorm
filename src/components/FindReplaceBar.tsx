import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, ReplaceAll, Search, X } from 'lucide-react'
import { countCourseMatches } from '../lib/courseSearch'
import type { CourseSection } from '../types/course'

interface FindReplaceBarProps {
  sections: CourseSection[]
  activeSectionId: string
  onJumpSection: (sectionId: string) => void
  onReplaceAll: (find: string, replaceWith: string) => void
  onClose: () => void
}

export function FindReplaceBar({
  sections,
  activeSectionId,
  onJumpSection,
  onReplaceAll,
  onClose,
}: FindReplaceBarProps) {
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')

  const summary = useMemo(
    () => countCourseMatches(sections, query),
    [sections, query],
  )

  const handleJumpNext = () => {
    const ids = summary.matchedSectionIds
    if (ids.length === 0) return
    const currIdx = ids.indexOf(activeSectionId)
    const nextId = ids[(currIdx + 1) % ids.length]
    onJumpSection(nextId)
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.99 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      role="search"
      aria-label="Buscar y reemplazar en todo el curso"
      className="rounded-2xl bg-[var(--surface-card)] border border-[var(--word-strong)]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs"
      style={{ boxShadow: 'var(--shadow-card)' }}
    >
      <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
        <div className="relative flex-1 min-w-[160px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[var(--ink-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar palabra en todo el curso…"
            aria-label="Texto a buscar"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'Enter') handleJumpNext()
            }}
            className="w-full rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] pl-8 pr-3 py-1.5 text-xs text-[var(--ink)]"
          />
        </div>

        <input
          type="text"
          value={replacement}
          onChange={(e) => setReplacement(e.target.value)}
          placeholder="Reemplazar por…"
          aria-label="Texto de reemplazo"
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
          }}
          className="flex-1 min-w-[140px] max-w-xs rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] px-3 py-1.5 text-xs text-[var(--ink)]"
        />

        {query.trim().length > 0 && (
          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-full tabular-nums ${
              summary.totalMatches > 0
                ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                : 'bg-[var(--surface-sunken)] text-[var(--ink-subtle)]'
            }`}
          >
            {summary.totalMatches > 0
              ? `${summary.totalMatches} en ${summary.matchedSectionIds.length} pant.`
              : 'Sin coincidencias'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
        <button
          type="button"
          disabled={summary.matchedSectionIds.length === 0}
          onClick={handleJumpNext}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-tonal)] disabled:opacity-40 text-xs font-medium text-[var(--ink)] cursor-pointer"
        >
          <span>Ir a coincidencia</span>
          <ArrowRight className="w-3 h-3" />
        </button>

        <button
          type="button"
          disabled={summary.totalMatches === 0}
          onClick={() => onReplaceAll(query, replacement)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--word-btn)] hover:bg-[var(--word-btn-hover)] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
        >
          <ReplaceAll className="w-3.5 h-3.5" />
          <span>Reemplazar todo</span>
        </button>

        <button
          type="button"
          aria-label="Cerrar buscar y reemplazar"
          onClick={onClose}
          className="p-1.5 rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-sunken)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.div>
  )
}
