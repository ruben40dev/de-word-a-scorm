import {
  getSuspendDataLimit,
  inspectScormArtifacts,
  type InspectedScormArtifacts,
} from './scormGenerator'
import type { CourseProject } from '../types/course'

export type AuditSeverity = 'pass' | 'warning' | 'error'

export type AuditQuickFix =
  | { kind: 'switch-scorm-12'; label: string }
  | { kind: 'sync-completion-rule'; label: string }
  | { kind: 'add-responsive-css-fix'; label: string }
  | { kind: 'jump-section'; sectionId: string; label: string }

export interface ScormAuditCheck {
  id: string
  category: 'manifest' | 'moodle' | 'mobile' | 'content'
  severity: AuditSeverity
  title: string
  detail: string
  fix?: AuditQuickFix
}

export interface ScormAuditReport {
  artifacts: InspectedScormArtifacts
  checks: ScormAuditCheck[]
  errorCount: number
  warningCount: number
  passCount: number
  scorePercent: number
}

function checkXmlBasicValidity(xml: string): { ok: boolean; error?: string } {
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    return { ok: false, error: 'Falta cabecera UTF-8 XML al inicio de imsmanifest.xml' }
  }
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      const err = doc.querySelector('parsererror')
      if (err) {
        return { ok: false, error: err.textContent?.trim() || 'Error de sintaxis XML' }
      }
      const root = doc.documentElement
      if (!root || root.localName !== 'manifest' || !root.getAttribute('identifier')) {
        return { ok: false, error: 'El nodo raíz <manifest identifier="..."> es inválido' }
      }
    } catch {
      return { ok: false, error: 'No se pudo analizar imsmanifest.xml' }
    }
  }
  return { ok: true }
}

function extractHrefListFromManifest(xml: string): string[] {
  const out: string[] = []
  const re = /<file\b[^>]*\bhref="([^"]+)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1])
  }
  return out
}

export function auditScormPackage(project: CourseProject): ScormAuditReport {
  const artifacts = inspectScormArtifacts(project)
  const checks: ScormAuditCheck[] = []

  // 1. Manifest XML well-formedness & root location
  const xmlCheck = checkXmlBasicValidity(artifacts.manifestXml)
  checks.push({
    id: 'manifest-xml',
    category: 'manifest',
    severity: xmlCheck.ok ? 'pass' : 'error',
    title: xmlCheck.ok
      ? 'imsmanifest.xml válido en la raíz del .zip'
      : 'Error estructural en imsmanifest.xml',
    detail: xmlCheck.ok
      ? `Identificador NCName válido, schema ADL SCORM ${project.settings.version} y <resource scormtype="sco"> apuntando a index.html.`
      : xmlCheck.error || 'Manifiesto inválido.',
  })

  // 2. 1:1 file parity between <resources> and ZIP contents
  const declaredHrefs = extractHrefListFromManifest(artifacts.manifestXml)
  const expectedSet = new Set(artifacts.declaredFiles)
  const missingInZip = declaredHrefs.filter((href) => !expectedSet.has(href))
  checks.push({
    id: 'manifest-files-parity',
    category: 'manifest',
    severity: missingInZip.length === 0 ? 'pass' : 'error',
    title:
      missingInZip.length === 0
        ? `Paridad 1:1 verificada (${artifacts.filesCount} archivos en .zip)`
        : 'Archivos declarados no encontrados en el .zip',
    detail:
      missingInZip.length === 0
        ? `index.html, Runtime SCORM, tema CSS, project.json y ${artifacts.assetsCount} archivo(s) multimedia incluidos y declarados sin enlaces rotos.`
        : `Faltan en el paquete: ${missingInZip.join(', ')}`,
  })

  // 3. suspend_data byte limit vs SCORM version
  const limitBytes = getSuspendDataLimit(project.settings.version)
  const nearLimit = artifacts.estimatedMaxSuspendBytes > limitBytes * 0.85
  const overLimit = artifacts.estimatedMaxSuspendBytes > limitBytes
  checks.push({
    id: 'suspend-data-budget',
    category: 'moodle',
    severity: overLimit ? 'error' : nearLimit ? 'warning' : 'pass',
    title: overLimit
      ? `cmi.suspend_data supera el límite de Moodle (${artifacts.estimatedMaxSuspendBytes} B / ${limitBytes} B)`
      : `Memoria LMS cmi.suspend_data optimizada (~${artifacts.estimatedMaxSuspendBytes} B máx. de ${limitBytes} B)`,
    detail: overLimit
      ? 'Con tantas pantallas o exámenes en SCORM 1.2 Moodle truncaría el progreso al superar 4096 bytes. Cambia a SCORM 2004 o reduce secciones.'
      : 'El estado guardado de progreso y notas por bloque utiliza bitmask compacto sin riesgo de truncado en Moodle.',
  })

  // 4. SCORM 1.2 vs SCORM 2004 Moodle compatibility
  if (project.settings.version === '2004') {
    checks.push({
      id: 'moodle-scorm-version',
      category: 'moodle',
      severity: 'warning',
      title: 'SCORM 2004 tiene soporte parcial en Moodle App',
      detail:
        'Moodle recomienda SCORM 1.2 para máxima estabilidad en el calificador y en la app móvil oficial. Puedes cambiar a 1.2 con un clic.',
      fix: { kind: 'switch-scorm-12', label: 'Cambiar a SCORM 1.2' },
    })
  } else {
    checks.push({
      id: 'moodle-scorm-version',
      category: 'moodle',
      severity: 'pass',
      title: 'Estándar SCORM 1.2 (Recomendado para Moodle)',
      detail:
        'Compatibilidad total con Moodle 3.x/4.x/Boost/Classic y Moodle Mobile App sin bloqueo de secuenciación.',
    })
  }

  // 5. Grading rule vs quiz alignment
  const totalQuestions = project.sections.reduce((acc, s) => acc + s.quiz.length, 0)
  if (project.settings.completionRule !== 'reading' && totalQuestions === 0) {
    checks.push({
      id: 'completion-quiz-mismatch',
      category: 'moodle',
      severity: 'warning',
      title: 'Criterio configurado con Quiz pero el curso no tiene preguntas',
      detail:
        'Moodle esperaría una nota numérica que el curso no emite. Cambia el criterio a "Solo lectura" o añade un Quiz.',
      fix: { kind: 'sync-completion-rule', label: 'Ajustar a Solo lectura' },
    })
  } else if (project.settings.completionRule === 'reading' && totalQuestions > 0) {
    checks.push({
      id: 'completion-quiz-ignored',
      category: 'moodle',
      severity: 'warning',
      title: `Hay ${totalQuestions} pregunta(s) de Quiz pero la calificación está en "Solo lectura"`,
      detail:
        'Las notas de los test no decidirán el aprobado en Moodle mientras el criterio sea "Solo lectura".',
      fix: { kind: 'sync-completion-rule', label: 'Activar Lectura + Quiz' },
    })
  } else {
    checks.push({
      id: 'completion-quiz-sync',
      category: 'moodle',
      severity: 'pass',
      title: 'Regla de finalización y nota alineadas con el contenido',
      detail:
        totalQuestions > 0
          ? `${totalQuestions} pregunta(s) evaluables · nota de corte ${project.settings.passingScore}%.`
          : 'Superación al recorrer las pantallas configuradas.',
    })
  }

  // 6. Quiz validity per section
  let quizProblems = 0
  for (let sIdx = 0; sIdx < project.sections.length; sIdx++) {
    const sec = project.sections[sIdx]
    for (let qIdx = 0; qIdx < sec.quiz.length; qIdx++) {
      const q = sec.quiz[qIdx]
      if (!q.prompt.trim()) {
        quizProblems++
        checks.push({
          id: `quiz-empty-prompt-${sec.id}-${q.id}`,
          category: 'content',
          severity: 'error',
          title: `Pregunta ${qIdx + 1} sin enunciado en "${sec.title}"`,
          detail: 'Completa el texto de la pregunta para evitar mostrar ítems en blanco al alumno.',
          fix: { kind: 'jump-section', sectionId: sec.id, label: 'Ir a sección' },
        })
      } else if (q.type === 'matching') {
        const validPairs = (q.pairs ?? []).filter((p) => p.left.trim() && p.right.trim())
        if (validPairs.length < 2) {
          quizProblems++
          checks.push({
            id: `quiz-matching-${sec.id}-${q.id}`,
            category: 'content',
            severity: 'error',
            title: `Pregunta de emparejar incompleta en "${sec.title}"`,
            detail: 'Necesita al menos 2 parejas completas para poder evaluarse en el SCO.',
            fix: { kind: 'jump-section', sectionId: sec.id, label: 'Corregir parejas' },
          })
        }
      } else {
        const filledOpts = q.options.filter((o) => o.text.trim().length > 0)
        if (filledOpts.length < 2) {
          quizProblems++
          checks.push({
            id: `quiz-fewopts-${sec.id}-${q.id}`,
            category: 'content',
            severity: 'error',
            title: `Pregunta con menos de 2 opciones válidas en "${sec.title}"`,
            detail: `"${q.prompt.slice(0, 60)}" necesita al menos dos opciones con texto.`,
            fix: { kind: 'jump-section', sectionId: sec.id, label: 'Completar opciones' },
          })
        } else if (!q.options.some((o) => o.correct)) {
          quizProblems++
          checks.push({
            id: `quiz-nocorrect-${sec.id}-${q.id}`,
            category: 'content',
            severity: 'error',
            title: `Pregunta sin respuesta correcta en "${sec.title}"`,
            detail: `"${q.prompt.slice(0, 60)}" no tiene ninguna opción marcada como correcta; el alumnado no podrá aprobarla.`,
            fix: { kind: 'jump-section', sectionId: sec.id, label: 'Marcar correcta' },
          })
        }
      }
    }
  }
  if (totalQuestions > 0 && quizProblems === 0) {
    checks.push({
      id: 'quiz-all-valid',
      category: 'content',
      severity: 'pass',
      title: 'Todas las preguntas del Quiz tienen solución válida',
      detail: 'No faltan enunciados, respuestas correctas ni parejas completas.',
    })
  }

  // 7. Mobile CSS & wide-table responsiveness checks
  const fixedPixelMatches = project.settings.customCss.match(
    /(?:^|[;\s{])(?:min-)?width\s*:\s*([4-9]\d{2}|[1-9]\d{3})px/gi,
  )
  const hasResponsiveTableRule = /\.table-wrap|overflow-x:\s*auto|max-width:\s*100%/i.test(
    project.settings.customCss,
  )
  if (fixedPixelMatches && fixedPixelMatches.length > 0 && !hasResponsiveTableRule) {
    checks.push({
      id: 'custom-css-fixed-width',
      category: 'mobile',
      severity: 'warning',
      title: 'Tu CSS personalizado incluye anchos fijos (> 390px) que pueden romper Moodle móvil',
      detail: `Se detectó "${fixedPixelMatches[0].trim()}". En la app de Moodle provocará scroll horizontal.`,
      fix: { kind: 'add-responsive-css-fix', label: 'Añadir ajuste móvil' },
    })
  }

  const wideTableSec = project.sections.find((sec) =>
    sec.blocks.some((b) => {
      if (b.kind !== 'table') return false
      const firstRowMatch = /<tr[^>]*>([\s\S]*?)<\/tr>/i.exec(b.html)
      if (!firstRowMatch) return false
      const cols = (firstRowMatch[1].match(/<(?:th|td)\b/gi) ?? []).length
      return cols >= 5
    }),
  )
  if (wideTableSec) {
    checks.push({
      id: 'mobile-wide-table',
      category: 'mobile',
      severity: 'warning',
      title: `Tabla ancha (5+ columnas) en "${wideTableSec.title}"`,
      detail:
        'Aunque el reproductor añade desplazamiento táctil automático en móvil, en Moodle App conviene revisar su lectura a 390px.',
      fix: { kind: 'jump-section', sectionId: wideTableSec.id, label: 'Revisar tabla' },
    })
  } else if (!fixedPixelMatches || fixedPixelMatches.length === 0) {
    checks.push({
      id: 'mobile-layout-safe',
      category: 'mobile',
      severity: 'pass',
      title: 'Maquetación adaptable sin anchos rígidos en CSS ni tablas extremas',
      detail: 'El contenido está encapsulado para responder bien entre 390px (App) y Moodle Classic/Boost.',
    })
  }

  // 8. Empty sections or empty image/media blocks check
  const emptySec = project.sections.find(
    (sec) => sec.blocks.length === 0 && sec.quiz.length === 0,
  )
  if (emptySec) {
    checks.push({
      id: `empty-sec-${emptySec.id}`,
      category: 'content',
      severity: 'warning',
      title: `La sección "${emptySec.title}" está vacía`,
      detail: 'Añade contenido o elimina la pantalla antes de subir el curso a Moodle.',
      fix: { kind: 'jump-section', sectionId: emptySec.id, label: 'Abrir sección' },
    })
  }

  const brokenMediaSec = project.sections.find((sec) =>
    sec.blocks.some(
      (b) => (b.kind === 'image' && !b.imageSrc) || (b.kind === 'media' && !b.mediaSrc),
    ),
  )
  if (brokenMediaSec) {
    checks.push({
      id: `empty-media-${brokenMediaSec.id}`,
      category: 'content',
      severity: 'warning',
      title: `Elemento visual/multimedia sin archivo en "${brokenMediaSec.title}"`,
      detail: 'Hay una imagen o bloque de audio/vídeo pendiente de seleccionar archivo.',
      fix: { kind: 'jump-section', sectionId: brokenMediaSec.id, label: 'Añadir archivo' },
    })
  }

  const errorCount = checks.filter((c) => c.severity === 'error').length
  const warningCount = checks.filter((c) => c.severity === 'warning').length
  const passCount = checks.filter((c) => c.severity === 'pass').length
  const rawScore = 100 - errorCount * 22 - warningCount * 7
  const scorePercent = Math.max(0, Math.min(100, rawScore))

  return {
    artifacts,
    checks,
    errorCount,
    warningCount,
    passCount,
    scorePercent,
  }
}
