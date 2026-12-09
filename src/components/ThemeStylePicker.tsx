import { useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Code2,
  FileCode2,
  Info,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Upload,
} from 'lucide-react'
import {
  SCORM_THEME_PRESETS,
  sanitizeCustomCss,
  type BuiltinScormThemePreset,
} from '../lib/scormThemes'
import { extractThemeCssFromZipFile } from '../lib/scormImporter'
import type { ScormSettings } from '../types/course'

interface ThemeStylePickerProps {
  projectId?: string
  settings: ScormSettings
  onUpdateSettings: (patch: Partial<ScormSettings>) => void
  compact?: boolean
}

const MAX_CSS_BYTES = 250 * 1024
const MAX_THEME_ZIP_BYTES = 5 * 1024 * 1024
const customDraftCache = new Map<string, { css: string; name?: string }>()

const QUICK_ACCENTS = [
  { label: 'Azul Google', color: '#1A73E8' },
  { label: 'Azul Moodle', color: '#0F6CBF' },
  { label: 'Terracota', color: '#7C2D12' },
  { label: 'Verde', color: '#146C2E' },
  { label: 'Violeta', color: '#6D28D9' },
]

const QUICK_FONTS = [
  {
    id: 'sans',
    label: 'Google Sans',
    value: '"Plus Jakarta Sans Variable", "Google Sans", Roboto, system-ui, sans-serif',
  },
  {
    id: 'moodle',
    label: 'Campus Moodle',
    value: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: 'serif',
    label: 'Editorial Serif',
    value: 'Georgia, "Times New Roman", serif',
  },
]

const QUICK_BLOCK_MARKER = /\/\* quick-theme-override \*\/[\s\S]*?\/\* \/quick-theme-override \*\//g

export function ThemeStylePicker({
  projectId = 'default',
  settings,
  onUpdateSettings,
  compact = false,
}: ThemeStylePickerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [editorExpanded, setEditorExpanded] = useState(
    () => settings.themePreset === 'custom' || settings.customCss.trim().length > 0,
  )
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadNotice, setUploadNotice] = useState<string | null>(null)

  const parsedQuickFont =
    QUICK_FONTS.find((f) => settings.customCss.includes(f.value))?.id ?? 'sans'
  const matchedSize = settings.customCss.match(/\.content-block\s*\{\s*font-size:\s*(\d{2})px/)
  const parsedQuickSize = matchedSize ? Number(matchedSize[1]) : 16

  const isCustomActive = settings.themePreset === 'custom'
  const hasCustomCss = settings.customCss.trim().length > 0
  const sanitizedCss = useMemo(
    () => sanitizeCustomCss(settings.customCss),
    [settings.customCss],
  )
  const wasSanitized = useMemo(() => {
    const rawWithoutComments = settings.customCss
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim()
    return rawWithoutComments.length > 0 && sanitizedCss !== rawWithoutComments
  }, [settings.customCss, sanitizedCss])

  const selectBuiltinPreset = (presetId: BuiltinScormThemePreset) => {
    setUploadError(null)
    setUploadNotice(null)
    if (settings.customCss.trim()) {
      customDraftCache.set(projectId, {
        css: settings.customCss,
        name: settings.customCssName,
      })
    }
    onUpdateSettings({
      themePreset: presetId,
      customCss: '',
      customCssName: undefined,
    })
  }

  const selectCustomPreset = () => {
    setUploadError(null)
    setEditorExpanded(true)
    const cached = customDraftCache.get(projectId)
    if (!settings.customCss.trim() && cached?.css.trim()) {
      onUpdateSettings({
        themePreset: 'custom',
        customCss: cached.css,
        customCssName: cached.name,
      })
      return
    }
    onUpdateSettings({ themePreset: 'custom' })
  }

  const applyQuickVisualOverride = (
    primaryHex: string,
    fontId: string,
    basePx: number,
  ) => {
    const chosenFont = QUICK_FONTS.find((f) => f.id === fontId) ?? QUICK_FONTS[0]
    const overrideSnippet = [
      '/* quick-theme-override */',
      ':root {',
      `  --primary: ${primaryHex};`,
      `  --primary-hover: ${primaryHex};`,
      `  --font-heading: ${chosenFont.value};`,
      `  --font-body: ${chosenFont.value};`,
      '}',
      `.content-block { font-size: ${basePx}px; }`,
      '/* /quick-theme-override */',
    ].join('\n')

    const baseWithoutQuick = settings.customCss.replace(QUICK_BLOCK_MARKER, '').trim()
    const nextCss = baseWithoutQuick
      ? `${baseWithoutQuick}\n\n${overrideSnippet}`
      : overrideSnippet

    customDraftCache.set(projectId, {
      css: nextCss,
      name: settings.customCssName ?? 'estilo-personalizado.css',
    })
    onUpdateSettings({
      customCss: nextCss,
      customCssName:
        settings.themePreset === 'custom'
          ? (settings.customCssName ?? 'estilo-personalizado.css')
          : undefined,
    })
  }

  const handleCssOrZipFileChange = async (file: File | undefined) => {
    if (!file) return
    setUploadError(null)
    setUploadNotice(null)

    if (/\.zip$/i.test(file.name)) {
      if (file.size > MAX_THEME_ZIP_BYTES) {
        setUploadError('El archivo de tema .zip supera el límite de 5 MB.')
        return
      }
      try {
        const extracted = await extractThemeCssFromZipFile(file)
        customDraftCache.set(projectId, { css: extracted.css, name: file.name })
        setEditorExpanded(true)
        setUploadNotice(
          `CSS extraído automáticamente desde ${extracted.pickedFileNames.join(', ')}.`,
        )
        onUpdateSettings({
          themePreset: 'custom',
          customCss: extracted.css,
          customCssName: file.name,
        })
      } catch (err) {
        setUploadError(
          err instanceof Error
            ? err.message
            : 'No se pudo extraer CSS válido del paquete .zip.',
        )
      }
      return
    }

    if (file.size > MAX_CSS_BYTES) {
      setUploadError('El archivo .css supera el límite de 250 KB.')
      return
    }
    try {
      const text = await file.text()
      customDraftCache.set(projectId, { css: text, name: file.name })
      setEditorExpanded(true)
      onUpdateSettings({
        themePreset: 'custom',
        customCss: text,
        customCssName: file.name,
      })
    } catch {
      setUploadError('No se pudo leer el archivo .css seleccionado.')
    }
  }

  const handleCssTextChange = (nextCss: string) => {
    setUploadError(null)
    customDraftCache.set(projectId, {
      css: nextCss,
      name: settings.customCssName,
    })
    onUpdateSettings({
      themePreset: 'custom',
      customCss: nextCss,
    })
  }

  const handleReset = () => {
    setUploadError(null)
    setUploadNotice(null)
    customDraftCache.delete(projectId)
    onUpdateSettings({
      themePreset: 'google-clean',
      customCss: '',
      customCssName: undefined,
    })
    setEditorExpanded(false)
  }

  const canReset =
    settings.themePreset !== 'google-clean' ||
    hasCustomCss ||
    Boolean(settings.customCssName)

  const rawPrimaryMatch =
    settings.customCss.match(/--primary\s*:\s*(#[0-9a-fA-F]{3,8})/)?.[1] ?? '#1A73E8'
  const currentPrimaryColor =
    rawPrimaryMatch.length === 4
      ? `#${rawPrimaryMatch[1]}${rawPrimaryMatch[1]}${rawPrimaryMatch[2]}${rawPrimaryMatch[2]}${rawPrimaryMatch[3]}${rawPrimaryMatch[3]}`
      : rawPrimaryMatch.slice(0, 7)

  return (
    <div className="space-y-3">
      <input
        ref={fileInputRef}
        type="file"
        accept=".css,.zip,text/css,application/zip"
        aria-label="Subir archivo CSS o paquete de tema ZIP"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0]
          void handleCssOrZipFileChange(file)
          e.target.value = ''
        }}
      />

      {/* Preset Visual Cards Grid + Custom CSS/ZIP Card */}
      <div
        className={`grid gap-2.5 ${
          compact
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
            : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        {SCORM_THEME_PRESETS.map((preset) => {
          const active = settings.themePreset === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              onClick={() => selectBuiltinPreset(preset.id)}
              className={`group text-left rounded-[20px] p-2.5 border transition-all cursor-pointer flex flex-col gap-2.5 ${
                active
                  ? 'border-[var(--word-strong)] bg-[var(--word-soft)]/45 ring-1 ring-[var(--word-strong)]'
                  : 'border-[var(--border-hairline)] bg-[var(--surface-base)] hover:bg-[var(--surface-sunken)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div
                aria-hidden="true"
                className="w-full h-[64px] rounded-[14px] p-2 border flex flex-col justify-between overflow-hidden"
                style={{
                  backgroundColor: preset.preview.bg,
                  borderColor: preset.preview.border,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="h-1.5 flex-1 rounded-full overflow-hidden"
                    style={{ backgroundColor: preset.preview.surfaceSoft }}
                  >
                    <div
                      className="h-full w-2/3 rounded-full"
                      style={{
                        background: `linear-gradient(90deg, ${preset.preview.primary} 0%, ${preset.preview.secondary} 100%)`,
                      }}
                    />
                  </div>
                  <span
                    className="text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none"
                    style={{
                      backgroundColor: preset.preview.surface,
                      color: preset.preview.primary,
                      border: `1px solid ${preset.preview.border}`,
                    }}
                  >
                    {preset.badge}
                  </span>
                </div>

                <div
                  className="rounded-lg px-2 py-1.5 border flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: preset.preview.surface,
                    borderColor: preset.preview.border,
                  }}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div
                      className="text-[11px] font-bold leading-none truncate"
                      style={{
                        color: preset.preview.ink,
                        fontFamily: preset.preview.headingFont,
                      }}
                    >
                      Aa · Título SCORM
                    </div>
                    <div
                      className="h-1 w-3/4 rounded-full opacity-30"
                      style={{ backgroundColor: preset.preview.ink }}
                    />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: preset.preview.primary }}
                    />
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: preset.preview.secondary }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-start justify-between gap-2 px-0.5">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--ink)] truncate">
                    {preset.name}
                  </div>
                  <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug line-clamp-2">
                    {preset.tagline}
                  </div>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors mt-0.5 ${
                    active
                      ? 'bg-[var(--word-btn)] text-white'
                      : 'border border-[var(--border-strong)] bg-transparent text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3 stroke-[2.8]" />
                </span>
              </div>
            </button>
          )
        })}

        {/* 5th Card: Upload Custom CSS or Theme ZIP */}
        <button
          type="button"
          aria-pressed={isCustomActive}
          onClick={selectCustomPreset}
          className={`group text-left rounded-[20px] p-2.5 border transition-all cursor-pointer flex flex-col gap-2.5 ${
            compact ? '' : 'sm:col-span-2'
          } ${
            isCustomActive
              ? 'border-[var(--word-strong)] bg-[var(--word-soft)]/45 ring-1 ring-[var(--word-strong)]'
              : 'border-dashed border-[var(--border-strong)] bg-[var(--surface-base)] hover:bg-[var(--surface-sunken)] hover:border-[var(--word-strong)]'
          }`}
        >
          <div className="w-full h-[64px] rounded-[14px] px-3 py-2 border border-[var(--border-hairline)] bg-[var(--surface-sunken)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--word-strong)] flex items-center justify-center shrink-0">
                <Code2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-mono font-semibold text-[var(--ink)] truncate">
                  {settings.customCssName ?? 'estilos.css / tema.zip'}
                </div>
                <div className="text-[10.5px] text-[var(--ink-muted)] truncate">
                  {hasCustomCss
                    ? `${sanitizedCss.length} caracteres activos`
                    : 'Sube .css o tema .zip'}
                </div>
              </div>
            </div>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] text-[var(--ink-muted)] shrink-0">
              .css / .zip
            </span>
          </div>

          <div className="flex items-start justify-between gap-2 px-0.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--ink)] truncate">
                Estilo propio (.css / .zip)
              </div>
              <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 leading-snug line-clamp-2">
                Personaliza color, tipografía o importa una plantilla CSS descargada.
              </div>
            </div>
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors mt-0.5 ${
                isCustomActive
                  ? 'bg-[var(--word-btn)] text-white'
                  : 'border border-[var(--border-strong)] bg-transparent text-transparent'
              }`}
            >
              <Check className="w-3 h-3 stroke-[2.8]" />
            </span>
          </div>
        </button>
      </div>

      {/* No-Code Quick Visual Customizer + Real Moodle CSS Explanation */}
      <div className="rounded-[20px] border border-[var(--border-hairline)] bg-[var(--surface-sunken)]/70 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--word-strong)]" />
            <span>Ajuste rápido sin código (color, letra y tamaño)</span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {QUICK_ACCENTS.map((acc) => (
              <button
                key={acc.color}
                type="button"
                title={acc.label}
                aria-label={acc.label}
                onClick={() => applyQuickVisualOverride(acc.color, parsedQuickFont, parsedQuickSize)}
                className={`w-5 h-5 rounded-full border cursor-pointer transition-transform hover:scale-110 ${
                  currentPrimaryColor.toLowerCase() === acc.color.toLowerCase()
                    ? 'ring-2 ring-[var(--word-strong)] ring-offset-1'
                    : 'border-black/15'
                }`}
                style={{ backgroundColor: acc.color }}
              />
            ))}
            <input
              type="color"
              aria-label="Elegir color personalizado"
              value={currentPrimaryColor}
              onChange={(e) =>
                applyQuickVisualOverride(e.target.value, parsedQuickFont, parsedQuickSize)
              }
              className="w-6 h-6 rounded-full border border-[var(--border-hairline)] cursor-pointer bg-transparent p-0"
            />

            <select
              aria-label="Tipografía del paquete SCORM"
              value={parsedQuickFont}
              onChange={(e) => {
                applyQuickVisualOverride(currentPrimaryColor, e.target.value, parsedQuickSize)
              }}
              className="rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] cursor-pointer"
            >
              {QUICK_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Tamaño base del texto en SCORM"
              value={parsedQuickSize}
              onChange={(e) => {
                const sz = Number(e.target.value)
                applyQuickVisualOverride(currentPrimaryColor, parsedQuickFont, sz)
              }}
              className="rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] cursor-pointer tabular-nums"
            >
              {[14, 15, 16, 17, 18].map((sz) => (
                <option key={sz} value={sz}>
                  Base {sz}px
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-start gap-2 text-[11px] text-[var(--ink-muted)] leading-snug">
          <Info className="w-3.5 h-3.5 text-[var(--word-strong)] shrink-0 mt-0.5" />
          <span>
            Los temas globales de Moodle (<em>Boost, Classic</em>) los gestiona tu campus; el estilo de tu temario viaja empaquetado como CSS en{' '}
            <code className="font-mono text-[var(--ink)]">assets/theme.css</code> para verse igual en escritorio y móvil.
          </span>
        </div>
      </div>

      {/* Collapsible Clean Custom CSS / Theme ZIP Editor */}
      <div className="rounded-[20px] border border-[var(--border-hairline)] bg-[var(--surface-sunken)]/70 overflow-hidden">
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={editorExpanded}
            onClick={() => setEditorExpanded((open) => !open)}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--ink)] hover:text-[var(--word-strong)] transition-colors cursor-pointer"
          >
            <FileCode2 className="w-4 h-4 text-[var(--word-strong)]" />
            <span>
              {isCustomActive
                ? 'Código CSS personalizado activo'
                : 'Importar tema descargado (.css o .zip) / editar CSS'}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--ink-muted)] transition-transform ${
                editorExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--word-soft)] hover:text-[var(--word-strong)] text-[11px] font-semibold text-[var(--ink)] transition-colors cursor-pointer min-h-[32px]"
            >
              <Upload className="w-3 h-3" />
              <span>Subir .css / .zip</span>
            </button>

            {canReset && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--surface-card)] border border-[var(--border-hairline)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] text-[11px] font-semibold text-[var(--ink-muted)] transition-colors cursor-pointer min-h-[32px]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restablecer</span>
              </button>
            )}
          </div>
        </div>

        {/* Pure 120fps CSS grid-template-rows accordion (zero per-frame JS height reflow) */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            editorExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            <div className="px-3.5 pb-3.5 pt-1 space-y-2 border-t border-[var(--border-hairline)]">
              {uploadNotice && (
                <div className="rounded-xl bg-[var(--success-soft)] px-3 py-2 text-[11px] font-medium text-[var(--success)]">
                  {uploadNotice}
                </div>
              )}

              <textarea
                value={settings.customCss}
                onChange={(e) => handleCssTextChange(e.target.value)}
                rows={compact ? 4 : 5}
                spellCheck={false}
                tabIndex={editorExpanded ? 0 : -1}
                aria-label="Código CSS personalizado para el paquete SCORM"
                placeholder={`:root {\n  --primary: #0B57D0;\n  --secondary: #F98012;\n  --surface: #FFFFFF;\n}\n.card {\n  border-radius: 20px;\n}`}
                className="w-full rounded-2xl bg-[var(--surface-card)] border border-[var(--border-hairline)] focus:border-[var(--word-strong)] p-3 font-mono text-xs text-[var(--ink)] leading-relaxed resize-y"
              />

              {uploadError && (
                <div
                  role="alert"
                  className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-[11px] font-medium text-[var(--danger)]"
                >
                  {uploadError}
                </div>
              )}

              {wasSanitized && (
                <div className="rounded-xl bg-[var(--moodle-soft)] px-3 py-2 text-[11px] text-[var(--moodle-strong)] flex items-start gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Se omitieron reglas externas no seguras (como{' '}
                    <code className="font-mono">@import</code> o{' '}
                    <code className="font-mono">javascript:</code>) para mantener el SCORM
                    100% offline.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-[var(--ink-subtle)] tabular-nums">
                <span>
                  {hasCustomCss
                    ? `${sanitizedCss.length} caracteres validados en assets/theme.css`
                    : 'Base actual: Google Workspace'}
                </span>
                <span>100% offline</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
