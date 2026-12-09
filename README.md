# De Word a SCORM — Conversor visual y Emulador Moodle

Convierte temarios en **Microsoft Word (`.docx`)** o paquetes **SCORM existentes (`.zip`)** en módulos **SCORM 1.2 y SCORM 2004 (4th Edition)** listos para subir a **Moodle**, sin salir del navegador y con privacidad total (*client-side*, funciona también offline como PWA).

🌐 **Demo en vivo:** [https://ruben40dev.github.io/de-word-a-scorm/](https://ruben40dev.github.io/de-word-a-scorm/)

---

## Por qué existe este proyecto

Esta herramienta nació directamente de mi experiencia trabajando como **creador de contenidos E-Learning**. En mi trabajo anterior, pasar manuales y temarios extensos de Word a formato SCORM para Moodle era un proceso repetitivo y tedioso: los pocos editores SCORM disponibles en el sector resultaban toscos, lentos, difíciles de maquetar sin romper el móvil y obligaban a exportar y subir el `.zip` una y otra vez a Moodle solo para comprobar si un tema se veía bien o si la API guardaba el progreso.

**De Word a SCORM** resuelve ese flujo de principio a fin:

1. **Sube un `.docx` o abre un `.zip` SCORM** (tanto paquetes creados aquí con recuperación sin pérdida vía `assets/project.json` como SCORM de terceros / eXeLearning).
2. **Edita como en Word / Google Docs** en un lienzo continuo: cambia tamaños de letra, alineación, tablas, estilos, bloques interactivos o cuestionarios con un clic, busca y reemplaza en todo el curso y deshaz/rehace con `Ctrl+Z` / `Ctrl+Y`.
3. **Emula Moodle en vivo** antes de exportar: alterna entre **Moodle Boost**, **Moodle Classic** y **Moodle App móvil (`390×844`)**, aplica estilos descargados (`.css` o `.zip` de tema), audita errores críticos reales y observa en directo la consola `API` / `API_1484_11` (`cmi.core.*` y `cmi.*`).

---

## Funcionalidades principales

- **Conversión inteligente de Word a pantallas SCORM**: segmentación automática por títulos `H1`/`H2`, bloques equilibrados o tema completo, con botones para **dividir** o **unir** secciones en cualquier punto.
- **Editor de documento continuo (`ProseFlowEditor`)**:
  - Escritura y edición fluida entre párrafos reales manteniendo cada bloque en su estructura semántica.
  - Barra superior (`DocumentRibbon`) y barra flotante al seleccionar texto (`FloatingFormatToolbar`): negrita, cursiva, subrayado, tachado, resaltador, tamaño numérico (`12px`–`34px`), alineación (izquierda, centro, derecha, justificado) y limpieza de formato.
  - Tablas editables celda a celda (`TableBlockEditor`) con estilos (con bordes, filas alternas, minimalista) y alineación en página y celdas.
- **Recursos interactivos soportados por Moodle en un clic**:
  - Convierte párrafos, listas o selecciones múltiples a **Carrusel**, **Acordeón**, **Pestañas**, **Flashcards** o **Línea de tiempo** — o insértalos vacíos y reordenables.
  - **Cuestionario / Quiz integrador** por pantalla con selección única, múltiple, Verdadero/Falso y emparejar parejas, con recálculo real de nota para `cmi.core.score.raw` y criterio de finalización configurable.
- **Personalización visual real + Temas descargados**:
  - Preajustes diseñados para LMS (`Google limpio`, `Moodle Boost`, `Aula académica`, `Corporativo azul`, `Oscuro técnico`, `Lectura calma`), editor visual de paleta y tipografía, más importación directa de hojas **`.css`** propias o paquetes **`.zip`** descargados.
- **Emulador Moodle, Inspector `.zip` y Auditoría pre-vuelo**:
  - **Emulador Moodle en vivo**: prueba escritorio Boost, Classic y vista móvil **Moodle App** simulando entrada y **reentrada** (`cmi.core.lesson_location` + `cmi.suspend_data` de hasta `4096` bytes en SCORM 1.2).
  - **Auditoría SCORM (`scormAuditor.ts`)**: valida `imsmanifest.xml`, recursos 1:1, límite de `suspend_data`, cuestionarios sin respuesta correcta, imágenes sin archivo y reglas CSS fijas que rompen el viewport en móvil, con botones de **corrección automática en 1 clic**.
  - **Inspector del paquete (`ScormPackageInspector`)**: explora el árbol real de archivos que irá dentro del `.zip` antes de descargarlo.
- **Búsqueda y reemplazo global + Historial Undo/Redo**:
  - Buscar y reemplazar en todas las secciones, bloques e ítems interactivos respetando el HTML (`Ctrl+F`).
  - Historial real de **Deshacer / Rehacer** (`Ctrl+Z` / `Ctrl+Y`) más recuperación local automática en IndexedDB/localStorage y modo **Offline (PWA)**.

---

## Stack técnico

- **Frontend**: React 19, TypeScript (strict), Tailwind CSS v4, Motion (`motion/react` con `MotionConfig reducedMotion="user"`), Lucide React
- **Motor `.docx`, `.zip` y seguridad**: `mammoth`, `jszip`, `dompurify`
- **Build y PWA**: Vite 8 + Rolldown chunking + Service Worker (`./sw.js`)

---

## Arranque en local y verificación

```bash
# Instalar dependencias
npm install

# Desarrollo en local
npm run dev

# Verificar linting, TypeScript y batería completa de pruebas SCORM (9 suites)
npm run lint
npm test
npm run build
```

Las 9 suites de [`scripts/verify-scorm.mjs`](scripts/verify-scorm.mjs) verifican en Node:
1. Generación válida de SCORM 1.2 y SCORM 2004 (`imsmanifest.xml`, esquemas y nombres de archivo sin rutas rotas).
2. Integridad 1:1 entre `<file href="...">` y entradas reales del `.zip`, incluyendo `assets/project.json` e imágenes reales (`<figure>`).
3. Serialización y recodificación de bloques interactivos (carrusel, acordeón, pestañas, flashcards, timeline).
4. Motor de cuestionarios y cálculo de puntuación mínima en LMS.
5. Compactación de `cmi.suspend_data` bajo el límite estricto de `4096` bytes en SCORM 1.2.
6. Saneado de CSS personalizado contra inyecciones (`expression()`, `url(javascript:)` y selectores globales peligrosos).
7. Importación `.zip` lossless e importación heurística de paquetes HTML de terceros (incluyendo `imsmanifest.xml` en subcarpetas) + auditoría `auditScormPackage`.

---

## Arquitectura del proyecto

```text
src/
├── components/          # UI estudio (DocumentRibbon, ProseFlowEditor, FloatingFormatToolbar, MoodleSimulatorModal, Audit...)
├── lib/
│   ├── docxAnalyzer.ts      # Parsing .docx vía mammoth, heurística de títulos y segmentación en pantallas
│   ├── interactiveConverter.ts # Conversión bidireccional a/desde carrusel, acordeón, pestañas, flashcards y timeline
│   ├── proseFormatting.ts   # Manipulación segura multi-bloque de DOM/HTML para editor estilo Word
│   ├── courseSearch.ts      # Búsqueda y reemplazo global sin romper etiquetas HTML
│   ├── scormGenerator.ts    # Motor de empaquetado SCORM 1.2 / 2004, API LMS y emulador player HTML
│   ├── scormImporter.ts     # Reconstrucción lossless + importación de SCORM .zip externos y temas CSS
│   └── scormAuditor.ts      # Auditoría técnica pre-Moodle y autofixes en 1 clic
└── types/course.ts      # Modelo de datos del proyecto y contrato SCORM
```

---

## Licencia

Distribuido bajo licencia MIT — consulta [LICENSE](LICENSE). Desarrollado por [Rubén Fuego](https://github.com/ruben40dev).
