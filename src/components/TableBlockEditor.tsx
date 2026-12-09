import { useEffect, useMemo, useRef } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Maximize2,
  Minus,
  Plus,
  Table2,
  Trash2,
  Wand2,
} from 'lucide-react'
import { countWords, sanitizeHtml } from '../lib/docxAnalyzer'
import type { InteractiveTargetKind } from '../lib/interactiveConverter'
import type {
  ContentBlock,
  TableAlignment,
  TableStyleVariant,
} from '../types/course'

interface TableCellData {
  html: string
  colspan?: number
  rowspan?: number
}

interface TableBlockEditorProps {
  block: ContentBlock
  bodyFont?: string
  onChangeBlock: (patch: Partial<ContentBlock>, undoLabel?: string) => void
  onConvert?: (target: InteractiveTargetKind) => void
  onDelete?: () => void
}

const TABLE_STYLES: Array<{ id: TableStyleVariant; label: string }> = [
  { id: 'bordered', label: 'Bordes' },
  { id: 'striped', label: 'Bandas' },
  { id: 'minimal', label: 'Minimalista' },
  { id: 'compact', label: 'Compacta' },
]

function parseCell(cellEl: Element): TableCellData {
  const colspanAttr = Number(cellEl.getAttribute('colspan') || '1')
  const rowspanAttr = Number(cellEl.getAttribute('rowspan') || '1')
  return {
    html: cellEl.innerHTML,
    ...(Number.isFinite(colspanAttr) && colspanAttr > 1 ? { colspan: colspanAttr } : {}),
    ...(Number.isFinite(rowspanAttr) && rowspanAttr > 1 ? { rowspan: rowspanAttr } : {}),
  }
}

function parseTableMatrix(html: string): {
  headers: TableCellData[]
  rows: TableCellData[][]
} {
  const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html')
  const trs = Array.from(doc.querySelectorAll('tr'))
  if (trs.length === 0) {
    return {
      headers: [{ html: 'Columna 1' }, { html: 'Columna 2' }],
      rows: [[{ html: 'Dato 1' }, { html: 'Dato 2' }]],
    }
  }
  const hasThead =
    Boolean(doc.querySelector('thead tr')) || trs[0].querySelectorAll('th').length > 0
  const headers = hasThead
    ? Array.from(trs[0].querySelectorAll('th, td')).map(parseCell)
    : []
  const bodyRows = (hasThead ? trs.slice(1) : trs).map((tr) =>
    Array.from(tr.querySelectorAll('td, th')).map(parseCell),
  )

  return { headers, rows: bodyRows }
}

function renderCellAttrs(cell: TableCellData): string {
  let attrs = ''
  if (cell.colspan && cell.colspan > 1) attrs += ` colspan="${cell.colspan}"`
  if (cell.rowspan && cell.rowspan > 1) attrs += ` rowspan="${cell.rowspan}"`
  return attrs
}

function serializeTableMatrix(
  headers: TableCellData[],
  rows: TableCellData[][],
): {
  html: string
  text: string
  wordCount: number
} {
  const parts: string[] = ['<table>']
  if (headers.length > 0) {
    parts.push(
      `<thead><tr>${headers
        .map((h) => `<th${renderCellAttrs(h)}>${sanitizeHtml(h.html)}</th>`)
        .join('')}</tr></thead>`,
    )
  }
  if (rows.length > 0) {
    parts.push(
      `<tbody>${rows
        .map(
          (r) =>
            `<tr>${r
              .map((c) => `<td${renderCellAttrs(c)}>${sanitizeHtml(c.html)}</td>`)
              .join('')}</tr>`,
        )
        .join('')}</tbody>`,
    )
  }
  parts.push('</table>')
  const html = sanitizeHtml(parts.join(''))
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
  return { html, text, wordCount: countWords(text) }
}

function EditableCell({
  tag,
  cell,
  onSync,
}: {
  tag: 'th' | 'td'
  cell: TableCellData
  onSync: () => void
}) {
  const ref = useRef<HTMLTableCellElement>(null)
  const initializedRef = useRef(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const normalized = sanitizeHtml(cell.html)
    if (!initializedRef.current) {
      el.innerHTML = normalized
      initializedRef.current = true
      return
    }
    if (document.activeElement !== el && el.innerHTML !== normalized) {
      el.innerHTML = normalized
    }
  }, [cell.html])

  const Tag = tag
  return (
    <Tag
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      colSpan={cell.colspan}
      rowSpan={cell.rowspan}
      onInput={onSync}
      onBlur={onSync}
    />
  )
}

export function TableBlockEditor({
  block,
  bodyFont,
  onChangeBlock,
  onConvert,
  onDelete,
}: TableBlockEditorProps) {
  const tableEditRef = useRef<HTMLDivElement>(null)

  const tableStyle: TableStyleVariant = block.tableStyle ?? 'bordered'
  const tableAlign: TableAlignment = block.tableAlign ?? 'full'
  const cellAlign = block.tableCellAlign ?? 'left'

  const matrix = useMemo(() => parseTableMatrix(block.html), [block.html])

  const commitMatrix = (
    headers: TableCellData[],
    rows: TableCellData[][],
    label?: string,
  ) => {
    const serialized = serializeTableMatrix(headers, rows)
    onChangeBlock(serialized, label)
  }

  const syncLiveTableFromDom = () => {
    const container = tableEditRef.current
    if (!container) return
    const nextHeaders = Array.from(container.querySelectorAll('thead th')).map(parseCell)
    const nextRows = Array.from(container.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map(parseCell),
    )
    commitMatrix(nextHeaders, nextRows)
  }

  const maxRowCols = Math.max(
    matrix.headers.length,
    ...matrix.rows.map((r) => r.length),
    1,
  )

  const addRow = () => {
    commitMatrix(
      matrix.headers,
      [
        ...matrix.rows,
        Array.from({ length: maxRowCols }, () => ({ html: 'Nuevo dato' })),
      ],
      'Fila añadida a la tabla',
    )
  }

  const removeLastRow = () => {
    if (matrix.rows.length <= 1) return
    commitMatrix(matrix.headers, matrix.rows.slice(0, -1), 'Fila eliminada de la tabla')
  }

  const addCol = () => {
    const nextHeaders =
      matrix.headers.length > 0
        ? [...matrix.headers, { html: `Columna ${matrix.headers.length + 1}` }]
        : []
    const nextRows = matrix.rows.map((r) => [...r, { html: 'Dato' }])
    commitMatrix(nextHeaders, nextRows, 'Columna añadida a la tabla')
  }

  const removeLastCol = () => {
    if (maxRowCols <= 1) return
    const nextHeaders = matrix.headers.length > 0 ? matrix.headers.slice(0, -1) : []
    const nextRows = matrix.rows.map((r) => (r.length > 1 ? r.slice(0, -1) : r))
    commitMatrix(nextHeaders, nextRows, 'Columna eliminada de la tabla')
  }

  return (
    <div className="group/tbl relative my-2 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-2xl bg-[var(--surface-sunken)]/90 border border-[var(--border-hairline)] px-2.5 py-1.5 opacity-100 lg:opacity-0 lg:group-hover/tbl:opacity-100 lg:group-focus-within/tbl:opacity-100 transition-opacity">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-muted)] px-1">
            <Table2 className="w-3.5 h-3.5 text-[var(--word-strong)]" />
          </span>

          <div className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)]">
            {TABLE_STYLES.map((st) => {
              const active = tableStyle === st.id
              return (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChangeBlock({ tableStyle: st.id }, `Estilo de tabla: ${st.label}`)
                  }
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--word-soft)] text-[var(--word-strong)] font-semibold'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {st.label}
                </button>
              )
            })}
          </div>

          <div
            className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)]"
            title="Posición de la tabla en la página"
          >
            {(
              [
                { id: 'left' as TableAlignment, label: 'Tabla a la izquierda', icon: AlignLeft },
                { id: 'center' as TableAlignment, label: 'Tabla centrada', icon: AlignCenter },
                { id: 'right' as TableAlignment, label: 'Tabla a la derecha', icon: AlignRight },
                { id: 'full' as TableAlignment, label: 'Ancho completo', icon: Maximize2 },
              ] as const
            ).map((al) => {
              const Icon = al.icon
              const active = tableAlign === al.id
              return (
                <button
                  key={al.id}
                  type="button"
                  title={al.label}
                  aria-label={al.label}
                  aria-pressed={active}
                  onClick={() => onChangeBlock({ tableAlign: al.id })}
                  className={`p-1 rounded-full transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--word-soft)] text-[var(--word-strong)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                </button>
              )
            })}
          </div>

          <div
            className="inline-flex items-center p-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)]"
            title="Alineación del texto dentro de las celdas"
          >
            {(
              [
                { id: 'left' as const, label: 'Celdas a la izquierda', text: 'Izq' },
                { id: 'center' as const, label: 'Celdas centradas', text: 'Cen' },
                { id: 'right' as const, label: 'Celdas a la derecha', text: 'Der' },
              ] as const
            ).map((c) => {
              const active = cellAlign === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  aria-pressed={active}
                  onClick={() => onChangeBlock({ tableCellAlign: c.id })}
                  className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--moodle-soft)] text-[var(--moodle-strong)] font-semibold'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {c.text}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--ink)] hover:border-[var(--word-strong)] cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Fila
          </button>
          <button
            type="button"
            onClick={addCol}
            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--ink)] hover:border-[var(--word-strong)] cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Col
          </button>
          {matrix.rows.length > 1 && (
            <button
              type="button"
              onClick={removeLastRow}
              title="Quitar última fila"
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Minus className="w-3 h-3" />
              Fila
            </button>
          )}
          {maxRowCols > 1 && (
            <button
              type="button"
              onClick={removeLastCol}
              title="Quitar última columna"
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Minus className="w-3 h-3" />
              Col
            </button>
          )}
          {onConvert && (
            <button
              type="button"
              onClick={() => onConvert('tabs')}
              title="Convertir filas de tabla en pestañas o acordeón"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--word-soft)] text-[var(--word-strong)] text-[11px] font-semibold cursor-pointer"
            >
              <Wand2 className="w-3 h-3" />
              <span>A Pestañas</span>
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              aria-label="Eliminar tabla"
              title="Eliminar tabla"
              onClick={onDelete}
              className="p-1.5 rounded-full text-[var(--ink-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Single onInput handler lives in EditableCell to prevent double-sync */}
      <div
        ref={tableEditRef}
        data-word-editable="true"
        data-table-editable="true"
        className={`doc-preview dwas-studio-table-wrap tbl-style-${tableStyle} tbl-align-${tableAlign} tbl-cells-${cellAlign}`}
        style={bodyFont ? { fontFamily: bodyFont } : undefined}
      >
        <table>
          {matrix.headers.length > 0 && (
            <thead>
              <tr>
                {matrix.headers.map((headCell, cIdx) => (
                  <EditableCell
                    key={`h-${block.id}-${cIdx}`}
                    tag="th"
                    cell={headCell}
                    onSync={syncLiveTableFromDom}
                  />
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {matrix.rows.map((row, rIdx) => (
              <tr key={`r-${block.id}-${rIdx}`}>
                {row.map((cell, cIdx) => (
                  <EditableCell
                    key={`c-${block.id}-${rIdx}-${cIdx}`}
                    tag="td"
                    cell={cell}
                    onSync={syncLiveTableFromDom}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
