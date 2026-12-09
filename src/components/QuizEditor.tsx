import { ArrowLeftRight, Check, HelpCircle, Plus, Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import {
  createQuestionTemplate,
  makeMatchingPair,
  makeOption,
} from '../lib/quizTemplates'
import type { QuizQuestion, QuizQuestionType } from '../types/course'

interface QuizEditorProps {
  questions: QuizQuestion[]
  onChange: (next: QuizQuestion[]) => void
  onDeleteQuestionWithUndo: (questionId: string) => void
}

const QUESTION_TYPE_LABELS: Record<QuizQuestionType, string> = {
  single: 'Selección única',
  multiple: 'Respuesta múltiple',
  boolean: 'Verdadero / Falso',
  matching: 'Emparejar conceptos',
}

const QUESTION_ADD_BUTTONS: Array<{ type: QuizQuestionType; label: string }> = [
  { type: 'single', label: 'Opción única' },
  { type: 'multiple', label: 'Múltiple' },
  { type: 'boolean', label: 'V / F' },
  { type: 'matching', label: 'Emparejar' },
]

export function QuizEditor({
  questions,
  onChange,
  onDeleteQuestionWithUndo,
}: QuizEditorProps) {
  const updateQuestion = (qId: string, updater: (q: QuizQuestion) => QuizQuestion) => {
    onChange(questions.map((q) => (q.id === qId ? updater(q) : q)))
  }

  const toggleOptionCorrect = (q: QuizQuestion, optId: string) => {
    updateQuestion(q.id, (curr) => ({
      ...curr,
      options: curr.options.map((o) => {
        if (curr.type === 'multiple') {
          return o.id === optId ? { ...o, correct: !o.correct } : o
        }
        return { ...o, correct: o.id === optId }
      }),
    }))
  }

  const updatePairField = (
    qId: string,
    pairId: string,
    field: 'left' | 'right',
    value: string,
  ) => {
    updateQuestion(qId, (curr) => ({
      ...curr,
      pairs: (curr.pairs ?? []).map((pair) =>
        pair.id === pairId ? { ...pair, [field]: value } : pair,
      ),
    }))
  }

  const addPair = (qId: string) => {
    updateQuestion(qId, (curr) => {
      const currentPairs = curr.pairs ?? []
      return {
        ...curr,
        pairs: [...currentPairs, makeMatchingPair(currentPairs.length + 1)],
      }
    })
  }

  const removePair = (qId: string, pairId: string) => {
    updateQuestion(qId, (curr) => {
      const currentPairs = curr.pairs ?? []
      if (currentPairs.length <= 2) return curr
      return {
        ...curr,
        pairs: currentPairs.filter((pair) => pair.id !== pairId),
      }
    })
  }

  return (
    <section className="mt-8 pt-6 border-t border-[var(--border-hairline)]">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--word-soft)] text-[var(--word-strong)] flex items-center justify-center shrink-0">
            <HelpCircle className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Evaluación de esta sección
            </h3>
            <p className="text-xs text-[var(--ink-muted)]">
              Opcional · Las respuestas se califican automáticamente dentro de Moodle.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {QUESTION_ADD_BUTTONS.map((btn) => (
            <motion.button
              key={btn.type}
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => onChange([...questions, createQuestionTemplate(btn.type)])}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-sunken)] border border-[var(--border-hairline)] hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] hover:border-[var(--word)]/30 text-xs font-semibold text-[var(--ink)] transition-colors cursor-pointer min-h-[36px]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{btn.label}</span>
            </motion.button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {questions.map((q, idx) => {
          const pairs = q.pairs ?? []
          return (
            <motion.div
              key={q.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--surface-base)] p-4 sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-[var(--ink-subtle)]">
                    <span className="tabular-nums">Pregunta {idx + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span>{QUESTION_TYPE_LABELS[q.type]}</span>
                    {q.type === 'matching' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] font-semibold normal-case tracking-normal tabular-nums">
                        {pairs.length} parejas
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={q.prompt}
                    onChange={(e) =>
                      updateQuestion(q.id, (curr) => ({ ...curr, prompt: e.target.value }))
                    }
                    aria-label={`Enunciado pregunta ${idx + 1}`}
                    className="w-full min-w-0 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-3 py-2 text-sm font-semibold text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--word-strong)]"
                    placeholder="Escribe el enunciado de la pregunta"
                  />
                </div>

                <button
                  type="button"
                  aria-label={`Eliminar pregunta ${idx + 1}`}
                  onClick={() => onDeleteQuestionWithUndo(q.id)}
                  className="min-w-[36px] min-h-[36px] p-2 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {q.type === 'matching' ? (
                <div className="mt-3.5 space-y-2.5">
                  <p className="text-xs text-[var(--ink-muted)]">
                    Relaciona cada concepto con su pareja correcta. Moodle mezclará las respuestas al evaluar.
                  </p>

                  <div className="hidden sm:grid sm:grid-cols-[28px_minmax(0,1fr)_24px_minmax(0,1fr)_36px] items-center gap-2 px-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-subtle)]">
                    <span className="text-center">#</span>
                    <span>Concepto (izquierda)</span>
                    <span aria-hidden="true" />
                    <span>Correspondencia (derecha)</span>
                    <span aria-hidden="true" />
                  </div>

                  <div className="space-y-2">
                    {pairs.map((pair, pIdx) => (
                      <div
                        key={pair.id}
                        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-3 sm:p-2.5 transition-colors focus-within:border-[var(--word)]/45"
                      >
                        <div className="grid grid-cols-[28px_minmax(0,1fr)_36px] sm:grid-cols-[28px_minmax(0,1fr)_24px_minmax(0,1fr)_36px] items-center gap-2">
                          <span className="col-start-1 row-start-1 w-7 h-7 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                            {pIdx + 1}
                          </span>

                          <span className="col-start-2 row-start-1 sm:hidden text-xs font-semibold text-[var(--ink-muted)] truncate">
                            Pareja {pIdx + 1}
                          </span>

                          <div className="col-span-full sm:col-span-1 sm:col-start-2 sm:row-start-1 min-w-0">
                            <label
                              htmlFor={`pair-left-${pair.id}`}
                              className="block sm:sr-only text-[11px] font-semibold text-[var(--ink-muted)] mb-1"
                            >
                              Concepto {pIdx + 1}
                            </label>
                            <input
                              id={`pair-left-${pair.id}`}
                              type="text"
                              value={pair.left}
                              onChange={(e) =>
                                updatePairField(q.id, pair.id, 'left', e.target.value)
                              }
                              placeholder="Concepto o premisa…"
                              className="w-full min-w-0 rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] px-3 py-2 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--word-strong)]"
                            />
                          </div>

                          <div
                            aria-hidden="true"
                            title="Se relaciona con"
                            className="hidden sm:flex sm:col-start-3 sm:row-start-1 w-6 h-6 rounded-full bg-[var(--surface-sunken)] text-[var(--ink-subtle)] items-center justify-center justify-self-center shrink-0"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </div>

                          <div className="col-span-full sm:col-span-1 sm:col-start-4 sm:row-start-1 min-w-0">
                            <label
                              htmlFor={`pair-right-${pair.id}`}
                              className="flex sm:sr-only items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-muted)] mb-1"
                            >
                              <ArrowLeftRight
                                className="w-3 h-3 text-[var(--word-strong)]"
                                aria-hidden="true"
                              />
                              <span>Correspondencia {pIdx + 1}</span>
                            </label>
                            <input
                              id={`pair-right-${pair.id}`}
                              type="text"
                              value={pair.right}
                              onChange={(e) =>
                                updatePairField(q.id, pair.id, 'right', e.target.value)
                              }
                              placeholder="Definición o pareja correcta…"
                              className="w-full min-w-0 rounded-xl bg-[var(--surface-base)] border border-[var(--border-hairline)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--word-strong)]"
                            />
                          </div>

                          {pairs.length > 2 ? (
                            <button
                              type="button"
                              aria-label={`Quitar pareja ${pIdx + 1}`}
                              onClick={() => removePair(q.id, pair.id)}
                              className="col-start-3 row-start-1 sm:col-start-5 sm:row-start-1 justify-self-end min-w-[36px] min-h-[36px] p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center justify-center cursor-pointer transition-colors shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="hidden sm:block sm:col-start-5 sm:row-start-1 w-9"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {q.options.map((opt, oIdx) => (
                    <div key={opt.id} className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        aria-pressed={opt.correct}
                        aria-label={opt.correct ? 'Respuesta correcta' : 'Marcar como correcta'}
                        onClick={() => toggleOptionCorrect(q, opt.id)}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          opt.correct
                            ? 'bg-[var(--success-soft)] border-[var(--success)] text-[var(--success)]'
                            : 'bg-[var(--surface-card)] border-[var(--border-hairline)] text-transparent hover:border-[var(--success)]'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[2.8]" aria-hidden="true" />
                      </button>
                      <input
                        type="text"
                        value={opt.text}
                        aria-label={`Opción ${oIdx + 1} pregunta ${idx + 1}`}
                        onChange={(e) =>
                          updateQuestion(q.id, (curr) => ({
                            ...curr,
                            options: curr.options.map((o) =>
                              o.id === opt.id ? { ...o, text: e.target.value } : o,
                            ),
                          }))
                        }
                        className="flex-1 min-w-0 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-3 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--word-strong)]"
                      />
                      {q.type !== 'boolean' && q.options.length > 2 && (
                        <button
                          type="button"
                          aria-label="Quitar opción"
                          onClick={() =>
                            updateQuestion(q.id, (curr) => ({
                              ...curr,
                              options: curr.options.filter((o) => o.id !== opt.id),
                            }))
                          }
                          className="min-w-[34px] min-h-[34px] p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
                {q.type === 'matching' ? (
                  <button
                    type="button"
                    onClick={() => addPair(q.id)}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--word-strong)] hover:bg-[var(--word-soft)] transition-colors cursor-pointer min-h-[34px]"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Añadir pareja</span>
                  </button>
                ) : q.type !== 'boolean' ? (
                  <button
                    type="button"
                    onClick={() =>
                      updateQuestion(q.id, (curr) => ({
                        ...curr,
                        options: [...curr.options, makeOption(curr.options.length + 1)],
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-[var(--word-strong)] hover:bg-[var(--word-soft)] transition-colors cursor-pointer min-h-[34px]"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Añadir opción</span>
                  </button>
                ) : (
                  <span />
                )}

                <input
                  type="text"
                  value={q.explanation ?? ''}
                  aria-label={`Retroalimentación pregunta ${idx + 1}`}
                  onChange={(e) =>
                    updateQuestion(q.id, (curr) => ({ ...curr, explanation: e.target.value }))
                  }
                  placeholder="Retroalimentación opcional al responder…"
                  className="w-full sm:w-80 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--word-strong)]"
                />
              </div>
            </motion.div>
          )
        })}
      </div>
    </section>
  )
}
