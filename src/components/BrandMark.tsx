import { FileText, GraduationCap } from 'lucide-react'

interface BrandMarkProps {
  size?: 'sm' | 'hero'
}

export function BrandMark({ size = 'sm' }: BrandMarkProps) {
  if (size === 'hero') {
    return (
      <h1
        className="text-center font-bold tracking-[-0.03em] leading-[1.16] text-balance"
        style={{ fontSize: 'clamp(2.05rem, 4.5vw, 3.5rem)' }}
      >
        <span className="text-[var(--ink)] font-semibold">De </span>
        <span className="inline-flex items-center gap-2 px-3.5 py-1 mx-0.5 rounded-2xl bg-[var(--word-soft)] text-[var(--word-strong)] border border-[color-mix(in_srgb,var(--word)_24%,var(--border-hairline))] align-baseline shadow-2xs">
          <FileText
            className="w-[0.72em] h-[0.72em] stroke-[2.2] text-[var(--word)]"
            aria-hidden="true"
          />
          <span>Word</span>
        </span>
        <span className="text-[var(--ink)] font-semibold"> a </span>
        <span className="inline-flex items-center gap-2 px-3.5 py-1 mx-0.5 rounded-2xl bg-[var(--moodle-soft)] text-[var(--moodle-strong)] border border-[color-mix(in_srgb,var(--moodle)_26%,var(--border-hairline))] align-baseline shadow-2xs">
          <GraduationCap
            className="w-[0.76em] h-[0.76em] stroke-[2.2] text-[var(--moodle)]"
            aria-hidden="true"
          />
          <span>SCORM</span>
        </span>
      </h1>
    )
  }

  return (
    <div className="inline-flex items-center gap-1 sm:gap-1.5 select-none whitespace-nowrap">
      <span className="hidden sm:inline text-[14.5px] font-medium text-[var(--ink-muted)]">
        De
      </span>
      <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] border border-[color-mix(in_srgb,var(--word)_18%,var(--border-hairline))] font-bold text-[12px] sm:text-[13.5px] tracking-[-0.01em]">
        <FileText className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2] text-[var(--word)]" aria-hidden="true" />
        <span>Word</span>
      </span>
      <span className="hidden sm:inline text-[14.5px] font-medium text-[var(--ink-muted)]">
        a
      </span>
      <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full bg-[var(--moodle-soft)] text-[var(--moodle-strong)] border border-[color-mix(in_srgb,var(--moodle)_20%,var(--border-hairline))] font-bold text-[12px] sm:text-[13.5px] tracking-[-0.01em]">
        <GraduationCap className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[2.2] text-[var(--moodle)]" aria-hidden="true" />
        <span>SCORM</span>
      </span>
    </div>
  )
}
