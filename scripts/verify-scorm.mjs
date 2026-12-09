#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import JSZip from 'jszip'
import { createServer } from 'vite'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')

const RESULTS = []
function record(name, fn) {
  return (async () => {
    const start = Date.now()
    try {
      await fn()
      const ms = Date.now() - start
      RESULTS.push({ name, ok: true, ms })
      console.log(`PASS [${ms}ms] ${name}`)
    } catch (err) {
      const ms = Date.now() - start
      RESULTS.push({ name, ok: false, ms, err })
      console.error(`FAIL [${ms}ms] ${name}:`, err)
      throw err
    }
  })()
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)

  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return null
}

/**
 * Strict stack-based XML well-formedness & attribute parser for imsmanifest.xml.
 */
function assertWellFormedXml(xml) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'Missing UTF-8 XML declaration')
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '')
  const stack = []
  const tagRegex = /<(\/?)([A-Za-z_][A-Za-z0-9_.:-]*)([^<>]*?)(\/?)>/g
  let lastIndex = 0
  let match

  while ((match = tagRegex.exec(body)) !== null) {
    const textChunk = body.slice(lastIndex, match.index)
    assert.ok(!textChunk.includes('<'), `Unescaped '<' in XML text: ${textChunk.slice(0, 60)}`)
    assert.ok(!textChunk.includes('>'), `Unescaped '>' in XML text: ${textChunk.slice(0, 60)}`)
    const badAmp = textChunk.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, '')
    assert.ok(!badAmp.includes('&'), `Unescaped '&' in XML text: ${textChunk.slice(0, 60)}`)

    const [, closingSlash, tagName, rawAttrs, selfSlash] = match
    lastIndex = tagRegex.lastIndex

    if (closingSlash) {
      assert.equal(rawAttrs.trim(), '', `Closing tag </${tagName}> must not have attributes`)
      assert.equal(selfSlash, '', `Closing tag </${tagName}> cannot self-close`)
      const popped = stack.pop()
      assert.equal(popped, tagName, `Mismatched XML closing tag: expected </${popped}>, got </${tagName}>`)
      continue
    }

    // Validate attributes on opening/self-closing tag
    const seenAttrs = new Set()
    const attrPattern = /\s+([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*"([^"]*)"/g
    let consumed = ''
    let attrMatch
    while ((attrMatch = attrPattern.exec(rawAttrs)) !== null) {
      const [, attrName, attrVal] = attrMatch
      assert.ok(!seenAttrs.has(attrName), `Duplicate XML attribute ${attrName} on <${tagName}>`)
      seenAttrs.add(attrName)
      const badAttrAmp = attrVal.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, '')
      assert.ok(!badAttrAmp.includes('&'), `Unescaped '&' in attr ${attrName}="${attrVal}"`)
      assert.ok(!attrVal.includes('<'), `Unescaped '<' in attr ${attrName}="${attrVal}"`)
      consumed += attrMatch[0]
    }
    assert.equal(
      rawAttrs.replace(/\s+/g, ' ').trim(),
      consumed.replace(/\s+/g, ' ').trim(),
      `Malformed attribute syntax on <${tagName}>: ${rawAttrs}`,
    )

    if (!selfSlash) {
      stack.push(tagName)
    }
  }

  const trailing = body.slice(lastIndex).trim()
  assert.equal(trailing, '', `Unexpected trailing XML content: ${trailing.slice(0, 60)}`)
  assert.equal(stack.length, 0, `Unclosed XML tags remaining: ${stack.join(', ')}`)
}

function extractManifestResourceFiles(manifestXml) {
  const files = []
  const filePattern = /<file\s+href="([^"]+)"\s*\/>/g
  let match
  while ((match = filePattern.exec(manifestXml)) !== null) {
    files.push(
      match[1]
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&'),
    )
  }
  return files
}

async function runPlayerInVm({
  indexHtml,
  runtimeJs,
  playerJs,
  version,
  initialStore = {},
  actions = async () => {},
}) {
  const store = { ...initialStore }
  const calls = []
  let initialized = false
  let terminated = false
  let lastError = '0'

  const api12 = {
    LMSInitialize() {
      calls.push({ method: 'LMSInitialize' })
      if (initialized && !terminated) {
        lastError = '101'
        return 'false'
      }
      initialized = true
      terminated = false
      lastError = '0'
      return 'true'
    },
    LMSGetValue(k) {
      calls.push({ method: 'LMSGetValue', k })
      lastError = '0'
      return store[k] ?? ''
    },
    LMSSetValue(k, v) {
      const str = String(v)
      calls.push({ method: 'LMSSetValue', k, v: str })
      if (k === 'cmi.suspend_data' && str.length > 4096) {
        lastError = '405'
        return 'false'
      }
      store[k] = str
      lastError = '0'
      return 'true'
    },
    LMSCommit() {
      calls.push({ method: 'LMSCommit' })
      lastError = '0'
      return 'true'
    },
    LMSFinish() {
      calls.push({ method: 'LMSFinish' })
      terminated = true
      lastError = '0'
      return 'true'
    },
    LMSGetLastError() {
      return lastError
    },
  }

  const api2004 = {
    Initialize() {
      calls.push({ method: 'Initialize' })
      if (initialized && !terminated) {
        lastError = '103'
        return 'false'
      }
      initialized = true
      terminated = false
      lastError = '0'
      return 'true'
    },
    GetValue(k) {
      calls.push({ method: 'GetValue', k })
      lastError = '0'
      return store[k] ?? ''
    },
    SetValue(k, v) {
      const str = String(v)
      calls.push({ method: 'SetValue', k, v: str })
      store[k] = str
      lastError = '0'
      return 'true'
    },
    Commit() {
      calls.push({ method: 'Commit' })
      lastError = '0'
      return 'true'
    },
    Terminate() {
      calls.push({ method: 'Terminate' })
      terminated = true
      lastError = '0'
      return 'true'
    },
    GetLastError() {
      return lastError
    },
  }

  class MockElement {
    constructor(tagName, id = '') {
      this.tagName = tagName.toUpperCase()
      this.id = id
      this.children = []
      this.parentNode = null
      this.className = ''
      this.style = {}
      this.attrs = {}
      this._textContent = ''
      this._innerHTML = ''
      this.type = ''
      this.name = ''
      this.value = ''
      this.checked = false
      this.selected = false
      this.disabled = false
      this.tabIndex = -1
      this.src = ''
      this.alt = ''
      this.controls = false
      this.playsInline = false
      this.preload = ''
      this.onclick = null
      this.onchange = null
      this.onkeydown = null
      this.classList = {
        contains: (cls) =>
          this.className.split(/\s+/).filter(Boolean).includes(cls),
        add: (...classes) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean))
          for (const cls of classes) if (cls) set.add(cls)
          this.className = Array.from(set).join(' ')
        },
        remove: (...classes) => {
          const rm = new Set(classes)
          this.className = this.className
            .split(/\s+/)
            .filter((c) => c && !rm.has(c))
            .join(' ')
        },
        toggle: (cls, force) => {
          const has = this.classList.contains(cls)
          const shouldAdd = force !== undefined ? Boolean(force) : !has
          if (shouldAdd) this.classList.add(cls)
          else this.classList.remove(cls)
          return shouldAdd
        },
      }
    }
    set innerHTML(val) {
      this._innerHTML = String(val)
      this._textContent = ''
      this.children = []
    }
    get innerHTML() {
      return this._innerHTML
    }
    set textContent(val) {
      this._textContent = String(val)
    }
    get textContent() {
      return (
        this._textContent +
        this.children.map((c) => c.textContent).join('')
      )
    }
    appendChild(child) {
      child.parentNode = this
      this.children.push(child)
      if (child.id) elementsById.set(child.id, child)
      return child
    }
    insertBefore(newNode, refNode) {
      newNode.parentNode = this
      const idx = this.children.indexOf(refNode)
      if (idx === -1) this.children.push(newNode)
      else this.children.splice(idx, 0, newNode)
      if (newNode.id) elementsById.set(newNode.id, newNode)
      return newNode
    }
    replaceChild(newNode, oldNode) {
      const idx = this.children.indexOf(oldNode)
      if (idx !== -1) {
        newNode.parentNode = this
        this.children[idx] = newNode
        if (newNode.id) elementsById.set(newNode.id, newNode)
      }
      return oldNode
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v)
      if (k === 'id') {
        this.id = String(v)
        elementsById.set(this.id, this)
      }
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k)
        ? this.attrs[k]
        : null
    }
    removeAttribute(k) {
      delete this.attrs[k]
    }
    _matchesSimpleSelector(selector) {
      const sel = selector.trim()
      if (!sel) return false
      if (sel.startsWith('#')) return this.id === sel.slice(1)
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1))
      const dotIdx = sel.indexOf('.')
      if (dotIdx > 0) {
        const tagPart = sel.slice(0, dotIdx).toLowerCase()
        const clsPart = sel.slice(dotIdx + 1)
        return (
          this.tagName.toLowerCase() === tagPart &&
          this.classList.contains(clsPart)
        )
      }
      return this.tagName.toLowerCase() === sel.toLowerCase()
    }
    querySelectorAll(selector) {
      const out = []
      const parts = selector
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((p) => ch._matchesSimpleSelector(p))) out.push(ch)
          walk(ch)
        }
      }
      walk(this)
      return out
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null
    }
    focus() {}
  }

  const elementsById = new Map()
  for (const id of [
    'tocToggleBtn',
    'pagePill',
    'statusPill',
    'progressFill',
    'tocPanel',
    'tocList',
    'sectionCard',
  ]) {
    if (indexHtml.includes(`id="${id}"`)) {
      elementsById.set(id, new MockElement(id === 'tocList' ? 'div' : 'div', id))
    }
  }

  const windowListeners = new Map()
  const docListeners = new Map()

  const documentObj = {
    visibilityState: 'visible',
    getElementById(id) {
      const found = elementsById.get(id)
      if (found) return found
      for (const root of elementsById.values()) {
        const walk = (node) => {
          if (node.id === id) return node
          for (const ch of node.children) {
            const hit = walk(ch)
            if (hit) return hit
          }
          return null
        }
        const hit = walk(root)
        if (hit) return hit
      }
      return null
    },
    createElement(tag) {
      return new MockElement(tag)
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, [])
      docListeners.get(type).push(fn)
    },
  }

  const windowObj = {
    API: version === '1.2' ? api12 : undefined,
    API_1484_11: version === '2004' ? api2004 : undefined,
    document: documentObj,
    scrollTo: () => {},
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, [])
      windowListeners.get(type).push(fn)
    },
  }
  windowObj.window = windowObj
  windowObj.top = windowObj
  windowObj.parent = windowObj

  const context = vm.createContext({
    window: windowObj,
    document: documentObj,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    parseInt,
    isNaN,
    Set,
    console,
  })

  vm.runInContext(runtimeJs, context)
  vm.runInContext(playerJs, context)

  for (const fn of docListeners.get('DOMContentLoaded') || []) {
    fn()
  }

  const dispatchWindow = (type) => {
    for (const fn of windowListeners.get(type) || []) fn()
  }

  await actions({
    document: documentObj,
    window: windowObj,
    store,
    calls,
    dispatchWindow,
    dispatchDocHidden: () => {
      documentObj.visibilityState = 'hidden'
      for (const fn of docListeners.get('visibilitychange') || []) fn()
    },
  })

  return { store, calls, document: documentObj, window: windowObj }
}

/**
 * Builds a minimal valid .docx binary ZIP using JSZip for testing parseDocxFile.
 */
async function buildRealTestDocxBuffer() {
  const zip = new JSZip()

  // 1x1 transparent PNG
  const pngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`,
  )

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  )

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/sample.png"/>
</Relationships>`,
  )

  zip.file('word/media/sample.png', pngBase64, { base64: true })

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Ttulo1">
    <w:name w:val="Título 1"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="Heading 1"/>
  </w:style>
</w:styles>`,
  )

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Ttulo1"/></w:pPr>
      <w:r><w:t>Tema Español con Título 1</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t>Importante: Este bloque debe detectarse como aviso destacado en el curso.</w:t></w:r>
    </w:p>
    <w:p>
      <w:r>
        <w:drawing>
          <wp:inline>
            <wp:docPr id="1" name="Diagrama" descr="Diagrama de prueba"/>
            <a:graphic>
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic>
                  <pic:nvPicPr>
                    <pic:cNvPr id="1" name="sample.png" descr="Diagrama de prueba"/>
                    <pic:cNvPicPr/>
                  </pic:nvPicPr>
                  <pic:blipFill>
                    <a:blip r:embed="rIdImg1"/>
                  </pic:blipFill>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline>
        </w:drawing>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Segundo bloque Heading 1</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:rPr><w:b/></w:rPr><w:t>Encabezado en Negrita Detectado</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Columna A</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Columna B</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Dato 1</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Dato 2</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`,
  )

  return zip.generateAsync({ type: 'uint8array' })
}

async function createCdpClient(chromeExe, targetUrl) {
  const port = await getFreePort()
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwas-verify-'))
  const proc = spawn(
    chromeExe,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      targetUrl,
    ],
    { stdio: 'ignore' },
  )

  let wsUrl = null
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = await res.json()
      const page = list.find((item) => item.type === 'page')
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl
        break
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  assert.ok(wsUrl, 'Failed to connect to Chrome DevTools Protocol')

  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })

  let msgId = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data))
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    }
  }

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++msgId
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })

  await send('Page.enable')
  await send('Runtime.enable')
  // Wait for target HTTP origin load (not initial about:blank)
  for (let i = 0; i < 60; i++) {
    const r = await send('Runtime.evaluate', {
      expression: 'location.href.startsWith("http") && document.readyState === "complete"',
      returnByValue: true,
    })
    if (r?.result?.value === true) break
    await new Promise((r2) => setTimeout(r2, 100))
  }

  return {
    send,
    async evalAsync(fnSource, arg = undefined) {
      const expression = `(${fnSource})(${JSON.stringify(arg)})`
      const res = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      })
      if (res.exceptionDetails) {
        throw new Error(
          res.exceptionDetails.exception?.description ||
            res.exceptionDetails.text ||
            'Browser evaluation error',
        )
      }
      return res.result?.value
    },
    async close() {
      try {
        ws.close()
      } catch {}
      try {
        proc.kill('SIGKILL')
      } catch {}
      await new Promise((r) => setTimeout(r, 200))
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true })
      } catch {}
    },
  }
}

async function main() {
  const vite = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })

  try {
    const scormGen = await vite.ssrLoadModule('/src/lib/scormGenerator.ts')
    const scormThemes = await vite.ssrLoadModule('/src/lib/scormThemes.ts')
    const docxAnalyzer = await vite.ssrLoadModule('/src/lib/docxAnalyzer.ts')
    const interactiveConv = await vite.ssrLoadModule('/src/lib/interactiveConverter.ts')
    const quizTemplates = await vite.ssrLoadModule('/src/lib/quizTemplates.ts')

    const {
      toValidXmlIdentifier,
      getSuspendDataLimit,
      countVisitedFromSuspendData,
      generateScormZip,
      buildSimulatorPlayerHtml,
    } = scormGen

    const {
      SCORM_THEME_PRESETS,
      SCORM_THEME_PRESET_MAP,
      getScormThemePreset,
      normalizeScormSettings,
      sanitizeCustomCss,
      resolveThemeCss,
    } = scormThemes

    const { defaultScormSettings, normalizeCourseProject, parseDocxFile } = docxAnalyzer

    const {
      convertBlocksToInteractive,
      revertInteractiveToBlocks,
      createInteractiveBlock,
      computeInteractiveWordCount,
      isInteractiveBlockKind,
    } = interactiveConv

    const { createQuestionTemplate, makeMatchingPair } = quizTemplates

    const sampleProjectBase = (title = 'Curso de prueba', overrides = {}) => ({
      id: 'proj-test-1',
      title,
      sourceFileName: 'test.docx',
      isSample: false,
      splitMode: 'smart',
      allBlocks: [],
      sections: [
        {
          id: 'sec-1',
          title: '1. Intro & <Conceptos> "Clave"',
          blocks: [
            {
              id: 'blk-1',
              kind: 'paragraph',
              html: '<p>Texto con </script> y signos &amp; especiales.</p>',
              text: 'Texto con </script> y signos & especiales.',
              wordCount: 7,
            },
          ],
          quiz: [
            {
              id: 'q-1',
              type: 'single',
              prompt: '¿Qué estándar soporta Moodle?',
              options: [
                { id: 'o-1', text: 'SCORM 1.2', correct: true },
                { id: 'o-2', text: 'Flash SWF', correct: false },
              ],
              explanation: 'SCORM 1.2 es universal.',
            },
          ],
          wordCount: 7,
          estimatedMinutes: 1,
        },
      ],
      settings: {
        ...defaultScormSettings(),
        ...overrides,
      },
      createdAt: 1,
      updatedAt: 1,
    })

    // 1. NCName identifiers & XML escaping for adversarial titles
    await record('1. Adversarial titles -> valid NCName & escaped XML manifest', async () => {
      const adversarialTitles = [
        `1. Curso <Prueba> & 'Moodle' 🚀`,
        `007 "Quoted" & <script>alert(1)</script> — Tema`,
        `🚀🎉!!! 123`,
      ]
      const ncnameRe = /^[A-Za-z_][A-Za-z0-9._-]*$/

      for (const title of adversarialTitles) {
        const id = toValidXmlIdentifier(title)
        assert.match(id, ncnameRe, `Identifier "${id}" is not a valid XML NCName`)
        assert.ok(!id.includes(':'), `NCName "${id}" must not contain ':'`)

        const proj = sampleProjectBase(title, { version: '1.2' })
        const res = await generateScormZip(proj)
        const zip = await JSZip.loadAsync(await res.blob.arrayBuffer())
        const manifest = await zip.file('imsmanifest.xml').async('string')
        assertWellFormedXml(manifest)

        const idMatch = manifest.match(/<manifest identifier="([^"]+)"/)
        assert.ok(idMatch && ncnameRe.test(idMatch[1]), `Manifest identifier invalid for title ${title}`)
        assert.ok(!manifest.includes('<Prueba>'), 'Unescaped <Prueba> leaked into imsmanifest.xml')
        assert.ok(!manifest.includes('<script>'), 'Unescaped <script> leaked into imsmanifest.xml')
      }

      const simHtml = buildSimulatorPlayerHtml(
        sampleProjectBase(`1. Curso <Prueba> & 'Moodle' 🚀`),
      )
      assert.ok(!simHtml.includes('<Prueba>'), 'Unescaped <Prueba> in simulator HTML')
      assert.ok(simHtml.includes('&lt;Prueba&gt;'), 'Escaped title missing in simulator HTML')
    })

    // 2. SCORM 1.2 vs 2004 manifest attributes & masteryscore/minNormalizedMeasure rules
    await record('2. SCORM 1.2 & 2004 manifest tags & mastery/reading rules', async () => {
      // 1.2 + hybrid + quiz => adlcp:scormtype="sco" + <adlcp:masteryscore>
      const p12Quiz = sampleProjectBase('SCORM 1.2 Quiz', {
        version: '1.2',
        completionRule: 'hybrid',
        passingScore: 75,
      })
      const z12Quiz = await JSZip.loadAsync(await (await generateScormZip(p12Quiz)).blob.arrayBuffer())
      const m12Quiz = await z12Quiz.file('imsmanifest.xml').async('string')
      assertWellFormedXml(m12Quiz)
      assert.ok(m12Quiz.includes('adlcp:scormtype="sco"'), 'SCORM 1.2 missing adlcp:scormtype="sco"')
      assert.ok(!m12Quiz.includes('adlcp:scormType='), 'SCORM 1.2 must not use camelCase scormType')
      assert.ok(m12Quiz.includes('<adlcp:masteryscore>75</adlcp:masteryscore>'), 'SCORM 1.2 missing masteryscore')
      assert.ok(!m12Quiz.includes('minNormalizedMeasure'), 'SCORM 1.2 must not include 2004 minNormalizedMeasure')

      // 1.2 + reading + quiz present => NO masteryscore!
      const p12Read = sampleProjectBase('SCORM 1.2 Reading', {
        version: '1.2',
        completionRule: 'reading',
        passingScore: 75,
      })
      const z12Read = await JSZip.loadAsync(await (await generateScormZip(p12Read)).blob.arrayBuffer())
      const m12Read = await z12Read.file('imsmanifest.xml').async('string')
      assertWellFormedXml(m12Read)
      assert.ok(!m12Read.includes('masteryscore'), 'Reading mode must omit masteryscore')

      // 2004 + quiz + quiz present => adlcp:scormType="sco" + minNormalizedMeasure
      const p2004Quiz = sampleProjectBase('SCORM 2004 Quiz', {
        version: '2004',
        completionRule: 'quiz',
        passingScore: 80,
      })
      const z2004Quiz = await JSZip.loadAsync(await (await generateScormZip(p2004Quiz)).blob.arrayBuffer())
      const m2004Quiz = await z2004Quiz.file('imsmanifest.xml').async('string')
      assertWellFormedXml(m2004Quiz)
      assert.ok(m2004Quiz.includes('adlcp:scormType="sco"'), 'SCORM 2004 missing adlcp:scormType="sco"')
      assert.ok(!m2004Quiz.includes('adlcp:scormtype='), 'SCORM 2004 must not use lowercase scormtype')
      assert.ok(
        m2004Quiz.includes('<imsss:minNormalizedMeasure>0.80</imsss:minNormalizedMeasure>'),
        'SCORM 2004 missing minNormalizedMeasure',
      )
      assert.ok(!m2004Quiz.includes('masteryscore'), 'SCORM 2004 must not include 1.2 masteryscore')

      // 2004 + reading + quiz present => NO minNormalizedMeasure!
      const p2004Read = sampleProjectBase('SCORM 2004 Reading', {
        version: '2004',
        completionRule: 'reading',
        passingScore: 80,
      })
      const z2004Read = await JSZip.loadAsync(await (await generateScormZip(p2004Read)).blob.arrayBuffer())
      const m2004Read = await z2004Read.file('imsmanifest.xml').async('string')
      assertWellFormedXml(m2004Read)
      assert.ok(!m2004Read.includes('minNormalizedMeasure'), 'SCORM 2004 reading mode must omit minNormalizedMeasure')
    })

    // 3. 1:1 Manifest <resource> <-> ZIP files consistency (including custom CSS + embedded images)
    await record('3. 1:1 Manifest <resource> <-> ZIP asset consistency + custom CSS', async () => {
      const pngUri =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
      const svgUri = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>')}`

      const customCss = `:root { --primary: #7C3AED; } .card { border: 2px dashed #7C3AED; }`
      const proj = sampleProjectBase('Assets & Custom CSS', {
        version: '1.2',
        themePreset: 'custom',
        customCss,
      })
      proj.sections[0].blocks.push(
        {
          id: 'blk-img-1',
          kind: 'image',
          html: `<img src="${pngUri}" alt="PNG" />`,
          text: 'PNG',
          wordCount: 0,
          imageSrc: pngUri,
        },
        {
          id: 'blk-img-2',
          kind: 'paragraph',
          html: `<p>Duplicado <img src="${pngUri}" alt="PNG2" /> y SVG <img src="${svgUri}" alt="SVG" /></p>`,
          text: 'Duplicado y SVG',
          wordCount: 3,
        },
      )

      const gen = await generateScormZip(proj)
      assert.equal(gen.assetsCount, 2, 'Duplicate data URI should be deduplicated to 2 assets')

      const zip = await JSZip.loadAsync(await gen.blob.arrayBuffer())
      const manifest = await zip.file('imsmanifest.xml').async('string')
      assertWellFormedXml(manifest)

      const declared = extractManifestResourceFiles(manifest)
      const declaredSet = new Set(declared)
      assert.equal(declared.length, declaredSet.size, 'Duplicate <file href> entries in manifest')

      // Every declared file exists in zip
      for (const href of declared) {
        const entry = zip.file(href)
        assert.ok(entry && !entry.dir, `Manifest file "${href}" missing in .zip`)
      }

      // Every non-directory file under assets/ (and index.html) is declared in <resource>
      const zipEntries = Object.values(zip.files).filter((f) => !f.dir)
      for (const entry of zipEntries) {
        if (entry.name === 'imsmanifest.xml') continue
        assert.ok(
          declaredSet.has(entry.name),
          `Zip file "${entry.name}" is NOT declared in imsmanifest.xml <resource>`,
        )
      }

      const themeCssInZip = await zip.file('assets/theme.css').async('string')
      assert.ok(themeCssInZip.includes('--primary: #7C3AED'), 'Custom CSS missing in assets/theme.css')

      const playerJs = await zip.file('assets/player.js').async('string')
      assert.ok(!playerJs.includes('data:image/'), 'Inline data:image/ URI should be rewritten to assets/')
      assert.ok(playerJs.includes('assets/media-1.png'), 'Rewritten media-1.png missing in player.js')
      assert.ok(playerJs.includes('assets/media-2.svg'), 'Rewritten media-2.svg missing in player.js')
    })

    // 4. cmi.suspend_data 4096-byte budget + 36-section & 900-question runtime VM torture + re-entry + double unload
    await record('4. suspend_data <= 4096B (36 sections + 900Q stress), re-entry & double unload', async () => {
      assert.equal(getSuspendDataLimit('1.2'), 4096)
      assert.equal(getSuspendDataLimit('2004'), 64000)

      // 4a. 36-section course with quizzes across several sections
      const manySections = Array.from({ length: 36 }, (_, idx) => ({
        id: `sec-${idx + 1}`,
        title: `Sección ${idx + 1}`,
        blocks: [{ id: `b-${idx}`, kind: 'paragraph', html: `<p>Contenido ${idx + 1}</p>`, text: `Contenido ${idx + 1}`, wordCount: 2 }],
        quiz:
          idx % 6 === 0
            ? [
                {
                  id: `q-${idx}`,
                  type: 'single',
                  prompt: `Pregunta ${idx + 1}`,
                  options: [
                    { id: `o-${idx}-a`, text: 'Correcta', correct: true },
                    { id: `o-${idx}-b`, text: 'Incorrecta', correct: false },
                  ],
                },
              ]
            : [],
        wordCount: 2,
        estimatedMinutes: 1,
      }))

      const proj36 = {
        ...sampleProjectBase('Curso Largo 36 Secciones', { version: '1.2', completionRule: 'hybrid' }),
        sections: manySections,
      }

      const zip36 = await JSZip.loadAsync(await (await generateScormZip(proj36)).blob.arrayBuffer())
      const indexHtml = await zip36.file('index.html').async('string')
      const runtimeJs = await zip36.file('assets/scorm-runtime.js').async('string')
      const playerJs = await zip36.file('assets/player.js').async('string')

      const persistedStore = {}
      await runPlayerInVm({
        indexHtml,
        runtimeJs,
        playerJs,
        version: '1.2',
        initialStore: persistedStore,
        actions: async ({ document, store, calls, dispatchWindow }) => {
          // Walk through all 36 sections by clicking TOC buttons
          const tocList = document.getElementById('tocList')
          assert.equal(tocList.children.length, 36, 'TOC must render 36 section buttons')
          for (let i = 1; i < 36; i++) {
            tocList.children[i].onclick()
            assert.ok(
              (store['cmi.suspend_data'] || '').length <= 4096,
              `cmi.suspend_data exceeded 4096 bytes at section ${i + 1}`,
            )
          }

          // Navigate to section 18 (index 17) and trigger double unload
          tocList.children[17].onclick()
          dispatchWindow('beforeunload')
          dispatchWindow('pagehide')

          const finishCalls = calls.filter((c) => c.method === 'LMSFinish')
          assert.equal(finishCalls.length, 1, 'LMSFinish must only fire once across beforeunload + pagehide')
          const rejected = calls.filter((c) => c.method === 'LMSSetValue' && c.k === 'cmi.suspend_data' && c.v.length > 4096)
          assert.equal(rejected.length, 0, 'No oversized suspend_data allowed')

          Object.assign(persistedStore, store)
        },
      })

      assert.equal(persistedStore['cmi.core.lesson_location'], '17', 'Bookmark should save section index 17')
      assert.equal(
        countVisitedFromSuspendData(persistedStore['cmi.suspend_data']),
        36,
        'All 36 visited sections must be counted from compact bitmask',
      )
      assert.ok(
        persistedStore['cmi.suspend_data'].length < 250,
        `36-section compact suspend_data should be tiny, got ${persistedStore['cmi.suspend_data'].length}B`,
      )

      // 4b. Re-entry into fresh VM window using persistedStore
      await runPlayerInVm({
        indexHtml,
        runtimeJs,
        playerJs,
        version: '1.2',
        initialStore: persistedStore,
        actions: async ({ document }) => {
          const pagePill = document.getElementById('pagePill').textContent
          assert.equal(pagePill, '18 / 36', `Re-entry must restore page 18 / 36, got ${pagePill}`)
        },
      })

      // 4c. 900-question extreme torture test for 4096-byte truncation guard
      const bigQuiz = Array.from({ length: 900 }, (_, i) => ({
        id: `bigq-${i}`,
        type: 'single',
        prompt: `Q${i}`,
        options: [
          { id: `bigo-${i}-1`, text: 'A', correct: true },
          { id: `bigo-${i}-2`, text: 'B', correct: false },
        ],
      }))
      const proj900 = {
        ...sampleProjectBase('Curso Extremo 900 Preguntas', { version: '1.2', completionRule: 'hybrid' }),
        sections: [
          {
            id: 'sec-big',
            title: 'Mega Evaluación',
            blocks: [{ id: 'b-big', kind: 'paragraph', html: '<p>Test</p>', text: 'Test', wordCount: 1 }],
            quiz: bigQuiz,
            wordCount: 1,
            estimatedMinutes: 10,
          },
        ],
      }
      const zip900 = await JSZip.loadAsync(await (await generateScormZip(proj900)).blob.arrayBuffer())
      const runtime900 = await zip900.file('assets/scorm-runtime.js').async('string')
      const player900 = await zip900.file('assets/player.js').async('string')
      const index900 = await zip900.file('index.html').async('string')

      await runPlayerInVm({
        indexHtml: index900,
        runtimeJs: runtime900,
        playerJs: player900,
        version: '1.2',
        actions: async ({ document, store, calls }) => {
          const card = document.getElementById('sectionCard')
          const inputs = card.querySelectorAll('input')
          assert.equal(inputs.length, 1800, 'Expected 1800 option inputs for 900 questions')
          for (let i = 0; i < inputs.length; i += 2) {
            inputs[i].checked = true
            inputs[i].onchange()
          }
          assert.ok(
            store['cmi.suspend_data'].length <= 4096 && store['cmi.suspend_data'].length > 0,
            `900-question suspend_data must fit <= 4096 bytes, got ${store['cmi.suspend_data']?.length}`,
          )
          const setCalls = calls.filter((c) => c.method === 'LMSSetValue' && c.k === 'cmi.suspend_data')
          for (const c of setCalls) {
            assert.ok(c.v.length <= 4096, `LMSSetValue suspend_data exceeded 4096 bytes: ${c.v.length}`)
          }
        },
      })

      // 4d. SCORM 2004 runtime VM check (Initialize, SetValue, completion+success+scaled, Terminate, re-entry)
      const proj2004Runtime = sampleProjectBase('Curso SCORM 2004 Runtime', {
        version: '2004',
        completionRule: 'hybrid',
        passingScore: 70,
      })
      const zip2004Rt = await JSZip.loadAsync(
        await (await generateScormZip(proj2004Runtime)).blob.arrayBuffer(),
      )
      const rt2004Index = await zip2004Rt.file('index.html').async('string')
      const rt2004Runtime = await zip2004Rt.file('assets/scorm-runtime.js').async('string')
      const rt2004Player = await zip2004Rt.file('assets/player.js').async('string')

      const store2004 = {}
      await runPlayerInVm({
        indexHtml: rt2004Index,
        runtimeJs: rt2004Runtime,
        playerJs: rt2004Player,
        version: '2004',
        initialStore: store2004,
        actions: async ({ document, store, calls, dispatchWindow }) => {
          const card = document.getElementById('sectionCard')
          const inputs = card.querySelectorAll('input')
          // Select first option ('SCORM 1.2', correct)
          inputs[0].checked = true
          inputs[0].onchange()
          const btns = card.querySelectorAll('button')
          const checkBtn = btns.find((b) => b.textContent.includes('Comprobar'))
          assert.ok(checkBtn, 'Check button missing in SCORM 2004 quiz')
          checkBtn.onclick()
          dispatchWindow('beforeunload')
          dispatchWindow('pagehide')

          const termCalls = calls.filter((c) => c.method === 'Terminate')
          assert.equal(termCalls.length, 1, 'SCORM 2004 Terminate must fire exactly once')
          Object.assign(store2004, store)
        },
      })
      assert.equal(store2004['cmi.completion_status'], 'completed')
      assert.equal(store2004['cmi.success_status'], 'passed')
      assert.equal(store2004['cmi.score.scaled'], '1.00')
      assert.equal(store2004['cmi.location'], '0')
      assert.ok(String(store2004['cmi.session_time'] || '').startsWith('PT'), 'SCORM 2004 ISO session_time expected')
    })

    // 5. sanitizeCustomCss & resolveThemeCss adversarial security suite
    await record('5. sanitizeCustomCss security + resolveThemeCss presets', async () => {
      assert.equal(SCORM_THEME_PRESETS.length, 4, 'Expected 4 built-in presets')
      for (const key of ['google-clean', 'moodle-boost', 'editorial-academic', 'dark-tech']) {
        assert.ok(SCORM_THEME_PRESET_MAP[key], `Missing preset ${key}`)
        assert.ok(getScormThemePreset(key).css.length > 100, `Empty CSS for preset ${key}`)
      }

      const dirtyCss = `
        @import url("https://evil.example/payload.css");
        @import 'http://evil.example/2.css';
        :root { --primary: #0F6CBF; --radius: 14px; }
        .card {
          color: #111827;
          border: 2px solid #E1E3E1;
          font-family: Georgia, serif;
          background-image: url("javascript:alert(1)");
          list-style-image: url(java\\0script:alert(2));
          mask-image: url(\\6a avascript:alert(3));
          background: url('https://tracker.evil/px.png');
          width: ex/*bypass*/pression(alert(4));
          -moz-binding: url("http://evil/xbl");
          behavior: url(evil.htc);
        }
        </style><script>alert('xss')</script><style>
        .keep-me { padding: 12px; }
      `
      const cleaned = sanitizeCustomCss(dirtyCss)

      // Dangerous tokens stripped
      assert.ok(!/javascript:/i.test(cleaned), 'javascript: survived sanitization')
      assert.ok(!/vbscript:/i.test(cleaned), 'vbscript: survived sanitization')
      assert.ok(!/@import/i.test(cleaned), '@import survived sanitization')
      assert.ok(!/<\/?\s*style/i.test(cleaned), '</style> tag survived sanitization')
      assert.ok(!/<\/?\s*script/i.test(cleaned), '<script> tag survived sanitization')
      assert.ok(!/expression\s*\(/i.test(cleaned), 'expression() survived sanitization')
      assert.ok(!/https?:\/\/evil|https?:\/\/tracker/i.test(cleaned), 'External http(s) URL survived sanitization')
      assert.ok(!/-moz-binding|behavior\s*:/i.test(cleaned), 'Legacy binding/behavior survived sanitization')

      // Safe rules preserved
      assert.ok(cleaned.includes('--primary: #0F6CBF'), 'Normal CSS variable lost')
      assert.ok(cleaned.includes('border: 2px solid #E1E3E1'), 'Normal border rule lost')
      assert.ok(cleaned.includes('font-family: Georgia, serif'), 'Normal font rule lost')
      assert.ok(cleaned.includes('.keep-me { padding: 12px; }'), 'Trailing safe rule lost')

      const normalized = normalizeScormSettings({ version: '1.2' })
      assert.equal(normalized.themePreset, 'google-clean')
      assert.equal(normalized.customCss, '')

      const combined = resolveThemeCss({
        themePreset: 'editorial-academic',
        customCss: '.custom-accent { color: #123456; } </style>',
      })
      assert.ok(combined.includes('Editorial Academico'), 'Preset base CSS missing')
      assert.ok(combined.includes('.custom-accent { color: #123456; }'), 'Custom CSS missing')
      assert.ok(!combined.includes('</style>'), 'Closing style tag leaked into resolveThemeCss')
    })

    // 6. docxAnalyzer: .doc rejection + legacy project normalization + real .docx & browser DOM XML checks
    await record('6. docxAnalyzer (.doc rejection, normalization, real .docx parsing & DOM XML check)', async () => {
      const def = defaultScormSettings()
      assert.equal(def.themePreset, 'google-clean')
      assert.equal(def.customCss, '')

      const legacyProject = normalizeCourseProject({
        id: 'legacy-1',
        title: 'Legacy',
        sourceFileName: 'legacy.docx',
        isSample: false,
        splitMode: 'smart',
        allBlocks: [],
        sections: [],
        settings: {
          version: '1.2',
          completionRule: 'hybrid',
          passingScore: 70,
          showToc: true,
          showProgress: true,
          bookmarking: true,
          accentStyle: 'dual',
        },
        createdAt: 1,
        updatedAt: 1,
      })
      assert.equal(legacyProject.settings.themePreset, 'google-clean')
      assert.equal(legacyProject.settings.customCss, '')

      await assert.rejects(
        () => parseDocxFile({ name: 'curso_antiguo.doc' }),
        /formato binario antiguo \(\.doc\)/i,
      )
      await assert.rejects(
        () => parseDocxFile({ name: 'notas.pdf' }),
        /formato \.docx/i,
      )

      const chromeExe = findChromeBinary()
      assert.ok(chromeExe, 'Chrome/Edge binary not found for real browser DOM verification')

      // Spin up minimal Vite dev HTTP server for browser-side docxAnalyzer & XML DOMParser checks
      const httpPort = await getFreePort()
      const viteServer = await createServer({
        root: ROOT,
        server: { host: '127.0.0.1', port: httpPort, strictPort: true },
        logLevel: 'silent',
      })
      await viteServer.listen()

      let cdp
      try {
        cdp = await createCdpClient(chromeExe, `http://127.0.0.1:${httpPort}/`)
        const docxBytes = Array.from(await buildRealTestDocxBuffer())

        // Also generate both SCORM 1.2 and 2004 manifests to validate via browser libxml/DOMParser
        const m12 = await (
          await JSZip.loadAsync(
            await (
              await generateScormZip(
                sampleProjectBase(`1. Curso <Prueba> & 'Moodle' 🚀`, { version: '1.2' }),
              )
            ).blob.arrayBuffer(),
          )
        )
          .file('imsmanifest.xml')
          .async('string')
        const m2004 = await (
          await JSZip.loadAsync(
            await (
              await generateScormZip(
                sampleProjectBase(`1. Curso <Prueba> & 'Moodle' 🚀`, { version: '2004' }),
              )
            ).blob.arrayBuffer(),
          )
        )
          .file('imsmanifest.xml')
          .async('string')

        const browserResult = await cdp.evalAsync(
          async (input) => {
            const docxMod = await import('/src/lib/docxAnalyzer.ts')
            const uint8 = new Uint8Array(input.docxBytes)
            const file = new File([uint8], 'Curso_Prueba.docx', {
              type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            })
            const parsedDocx = await docxMod.parseDocxFile(file)

            // Also verify extractBlocksFromHtml directly for XSS stripping, callouts, bold heuristics, tables, images
            const rawHtml = `
              <h1>Título 1 Directo</h1>
              <p><strong>Encabezado Negrita Heurístico</strong></p>
              <p>Nota: Recordatorio importante de prueba.</p>
              <table><tr><th>H1</th><th>H2</th></tr><tr><td>A</td><td>B</td></tr></table>
              <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" alt="Mini"/>
              <script>window.__xss=1</script>
            `
            const blocks = docxMod.extractBlocksFromHtml(rawHtml)

            const parser = new DOMParser()
            const xml12 = parser.parseFromString(input.m12, 'application/xml')
            const xml2004 = parser.parseFromString(input.m2004, 'application/xml')
            const sampleProj = docxMod.createSampleProject()

            return {
              docxTitle: parsedDocx.title,
              docxSections: parsedDocx.sections.map((s) => ({
                title: s.title,
                kinds: s.blocks.map((b) => b.kind),
              })),
              docxAllBlockKinds: parsedDocx.allBlocks.map((b) => ({
                kind: b.kind,
                level: b.level,
                text: b.text,
              })),
              directBlockKinds: blocks.map((b) => ({
                kind: b.kind,
                level: b.level,
                html: b.html,
              })),
              sampleHasCarousel: sampleProj.sections.some((s) =>
                s.blocks.some((b) => b.kind === 'carousel' && (b.items?.length ?? 0) >= 3),
              ),
              sampleHasMatching: sampleProj.sections.some((s) =>
                s.quiz.some((q) => q.type === 'matching' && (q.pairs?.length ?? 0) >= 3),
              ),
              xml12Errors: xml12.querySelectorAll('parsererror').length,
              xml2004Errors: xml2004.querySelectorAll('parsererror').length,
            }
          },
          { docxBytes, m12, m2004 },
        )

        assert.equal(browserResult.xml12Errors, 0, 'Browser XML DOMParser failed on SCORM 1.2 imsmanifest.xml')
        assert.equal(browserResult.xml2004Errors, 0, 'Browser XML DOMParser failed on SCORM 2004 imsmanifest.xml')
        assert.ok(browserResult.sampleHasCarousel, 'Sample project must include a 3-slide carousel block')
        assert.ok(browserResult.sampleHasMatching, 'Sample project must include a 3-pair matching quiz question')

        assert.equal(browserResult.docxTitle, 'Tema Español con Título 1')
        const kinds = browserResult.docxAllBlockKinds.map((b) => b.kind)
        assert.ok(kinds.includes('heading'), 'Real .docx missing heading block')
        assert.ok(kinds.includes('callout'), 'Real .docx missing callout block')
        assert.ok(kinds.includes('image'), 'Real .docx missing embedded image block')
        assert.ok(kinds.includes('table'), 'Real .docx missing table block')

        const headings = browserResult.docxAllBlockKinds.filter((b) => b.kind === 'heading')
        assert.ok(
          headings.some((h) => h.text === 'Tema Español con Título 1' && h.level === 1),
          'Título 1 style not parsed as H1',
        )
        assert.ok(
          headings.some((h) => h.text === 'Segundo bloque Heading 1' && h.level === 1),
          'Heading 1 style not parsed as H1',
        )
        assert.ok(
          headings.some((h) => h.text === 'Encabezado en Negrita Detectado' && h.level === 2),
          'Bold heuristic heading not detected as H2',
        )
        assert.ok(browserResult.docxSections.length >= 2, 'Expected >= 2 sections segmented from real .docx')

        const directKinds = browserResult.directBlockKinds.map((b) => b.kind)
        assert.deepEqual(directKinds, ['heading', 'heading', 'callout', 'table', 'image'])
        assert.ok(
          !browserResult.directBlockKinds.some((b) => b.html.includes('<script')),
          'DOMPurify failed to strip <script>',
        )
      } finally {
        if (cdp) await cdp.close()
        await viteServer.close()
      }
    })

    // 7. interactiveConverter + quizTemplates + createSampleProject checks
    await record('7. interactiveConverter (single/multi/revert) & matching quiz templates', async () => {
      const targetKinds = ['carousel', 'accordion', 'tabs', 'flashcards', 'timeline']
      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

      // 7a. Single list block conversion across all interactive targets
      const listBlock = {
        id: 'blk-list-1',
        kind: 'list',
        html: '<ul><li><strong>Paso Alfa</strong>: Primera explicación clara.</li><li>Beta: Segunda explicación breve.</li><li>Tercero — Tercera explicación útil.</li></ul>',
        text: 'Paso Alfa: Primera explicación clara. Beta: Segunda explicación breve. Tercero — Tercera explicación útil.',
        wordCount: 14,
      }
      for (const target of targetKinds) {
        assert.ok(isInteractiveBlockKind(target), `Expected ${target} to be interactive`)
        const converted = convertBlocksToInteractive([listBlock], target)
        assert.equal(converted.kind, target)
        assert.equal(converted.items?.length, 3, `Expected 3 items from list for ${target}`)
        assert.equal(converted.items[0].title, 'Paso Alfa')
        assert.equal(converted.items[0].body, 'Primera explicación clara.')
        assert.equal(converted.items[1].title, 'Beta')
        assert.equal(converted.items[2].title, 'Tercero')
        if (target === 'timeline') {
          assert.ok(converted.items.every((it) => Boolean(it.badge)), 'Timeline items must receive badges')
        }
        assert.ok(converted.wordCount > 0, `Word count must be > 0 for ${target}`)
      }

      // 7b. Single table conversion
      const tableBlock = {
        id: 'blk-tbl-1',
        kind: 'table',
        html: '<table><thead><tr><th>Estándar</th><th>Uso</th><th>Notas</th></tr></thead><tbody><tr><td>SCORM 1.2</td><td>Universal</td><td>4096 B suspend_data</td></tr><tr><td>SCORM 2004</td><td>Granular</td><td>64000 B suspend_data</td></tr></tbody></table>',
        text: 'SCORM 1.2 Universal 4096 B suspend_data SCORM 2004 Granular 64000 B suspend_data',
        wordCount: 12,
      }
      const tblTabs = convertBlocksToInteractive([tableBlock], 'tabs')
      assert.equal(tblTabs.kind, 'tabs')
      assert.equal(tblTabs.items?.length, 2)
      assert.equal(tblTabs.items[0].title, 'SCORM 1.2')
      assert.ok(tblTabs.items[0].body.includes('Uso: Universal'), 'Table conversion should keep column header context')
      assert.ok(tblTabs.items[1].body.includes('Notas: 64000 B suspend_data'))

      // 7c. Single long paragraph conversion -> at least 2 balanced items
      const longPara = {
        id: 'blk-p-1',
        kind: 'paragraph',
        html: '<p>Primera idea: El diseño instruccional divide el temario. Segunda idea: Las cápsulas breves facilitan el repaso. Tercera idea: La evaluación valida el aprendizaje.</p>',
        text: 'Primera idea: El diseño instruccional divide el temario. Segunda idea: Las cápsulas breves facilitan el repaso. Tercera idea: La evaluación valida el aprendizaje.',
        wordCount: 22,
      }
      const paraFlash = convertBlocksToInteractive([longPara], 'flashcards')
      assert.equal(paraFlash.kind, 'flashcards')
      assert.ok((paraFlash.items?.length ?? 0) >= 2, 'Long paragraph must split into >= 2 items')

      // 7d. Multi-block conversion (heading + paragraphs + image) -> attaches imageSrc to nearest item
      const multiBlocks = [
        { id: 'mb-1', kind: 'heading', level: 2, html: '<strong>Bloque Visual</strong>', text: 'Bloque Visual', wordCount: 2 },
        { id: 'mb-2', kind: 'paragraph', html: '<p>Descripción del esquema principal.</p>', text: 'Descripción del esquema principal.', wordCount: 4 },
        { id: 'mb-3', kind: 'image', html: `<img src="${tinyPng}" alt="Esquema A"/>`, text: 'Esquema A', imageSrc: tinyPng, imageAlt: 'Esquema A', wordCount: 0 },
        { id: 'mb-4', kind: 'heading', level: 2, html: '<strong>Bloque Práctico</strong>', text: 'Bloque Práctico', wordCount: 2 },
        { id: 'mb-5', kind: 'paragraph', html: '<p>Pasos de aplicación en Moodle.</p>', text: 'Pasos de aplicación en Moodle.', wordCount: 5 },
      ]
      for (const target of targetKinds) {
        const multiConv = convertBlocksToInteractive(multiBlocks, target)
        assert.equal(multiConv.kind, target)
        assert.equal(multiConv.items?.length, 2, `Expected 2 grouped items for ${target}`)
        assert.equal(multiConv.items[0].title, 'Bloque Visual')
        assert.equal(multiConv.items[0].body, 'Descripción del esquema principal.')
        assert.equal(multiConv.items[0].imageSrc, tinyPng, `Image should attach to nearest item in ${target}`)
        assert.equal(multiConv.items[1].title, 'Bloque Práctico')
      }

      // 7e. Lossless interactive-to-interactive switching + revertInteractiveToBlocks
      let current = convertBlocksToInteractive(multiBlocks, 'carousel')
      for (const nextKind of ['accordion', 'tabs', 'flashcards', 'timeline']) {
        current = convertBlocksToInteractive([current], nextKind)
        assert.equal(current.kind, nextKind)
        assert.equal(current.items?.length, 2, `Item count lost converting to ${nextKind}`)
        assert.equal(current.items[0].imageSrc, tinyPng, `Image lost converting to ${nextKind}`)
      }
      const reverted = revertInteractiveToBlocks(current)
      assert.ok(reverted.some((b) => b.kind === 'heading' && b.text.includes('Bloque Visual')), 'Revert must emit heading')
      assert.ok(reverted.some((b) => b.kind === 'paragraph' && b.text.includes('Descripción')), 'Revert must emit paragraph')
      assert.ok(reverted.some((b) => b.kind === 'image' && b.imageSrc === tinyPng), 'Revert must restore image block')

      const starterMedia = createInteractiveBlock('media')
      assert.equal(starterMedia.kind, 'media')
      assert.equal(computeInteractiveWordCount(current.items), current.wordCount)

      // 7f. Matching quiz template check
      const matchQ = createQuestionTemplate('matching')
      assert.equal(matchQ.type, 'matching')
      assert.equal(matchQ.pairs?.length, 3)
      const extraPair = makeMatchingPair(4)
      assert.ok(extraPair.id && extraPair.left && extraPair.right)
    })

    // 8. Export SCORM 1.2 & 2004 with ALL interactive blocks + media (audio/image/video) + matching quiz -> VM runtime check
    await record('8. Interactive SCORM 1.2 & 2004 export, 1:1 assets & Node VM runtime + matching quiz 100%', async () => {
      const pngUri =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
      const svgUri = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="3" fill="#1A73E8"/></svg>')}`
      // Minimal valid silent WAV header (44 bytes) encoded as base64
      const wavUri = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
      // Minimal placeholder mp4 base64 payload for asset extraction check
      const mp4Uri = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE='

      const interactiveProjectBase = (version) => ({
        id: `proj-interactive-${version}`,
        title: `Curso Interactivo ${version}`,
        sourceFileName: 'interactivo.docx',
        isSample: false,
        splitMode: 'smart',
        allBlocks: [],
        sections: [
          {
            id: 'sec-int-1',
            title: 'Recursos Interactivos y Evaluación',
            blocks: [
              {
                id: 'b-car',
                kind: 'carousel',
                items: [
                  { id: 'c1', badge: 'Slide 1', title: 'Carrusel Uno', body: 'Texto slide 1', imageSrc: pngUri, imageAlt: 'PNG slide' },
                  { id: 'c2', badge: 'Slide 2', title: 'Carrusel Dos', body: 'Texto slide 2', imageSrc: svgUri, imageAlt: 'SVG slide' },
                  { id: 'c3', badge: 'Slide 3', title: 'Carrusel Tres', body: 'Texto slide 3' },
                ],
                text: 'Carrusel Uno · Carrusel Dos · Carrusel Tres',
                html: '<ul><li>Carrusel Uno</li></ul>',
                wordCount: 9,
              },
              {
                id: 'b-acc',
                kind: 'accordion',
                items: [
                  { id: 'a1', title: 'Acordeón Alpha', body: 'Detalle Alpha' },
                  { id: 'a2', title: 'Acordeón Beta', body: 'Detalle Beta' },
                ],
                text: 'Acordeón Alpha · Acordeón Beta',
                html: '<ul><li>Acordeón Alpha</li></ul>',
                wordCount: 4,
              },
              {
                id: 'b-tab',
                kind: 'tabs',
                items: [
                  { id: 't1', title: 'Pestaña Uno', body: 'Contenido pestaña 1' },
                  { id: 't2', title: 'Pestaña Dos', body: 'Contenido pestaña 2' },
                ],
                text: 'Pestaña Uno · Pestaña Dos',
                html: '<ul><li>Pestaña Uno</li></ul>',
                wordCount: 6,
              },
              {
                id: 'b-fc',
                kind: 'flashcards',
                items: [
                  { id: 'f1', badge: 'Card 1', title: 'Anverso 1', body: 'Reverso 1' },
                  { id: 'f2', badge: 'Card 2', title: 'Anverso 2', body: 'Reverso 2' },
                ],
                text: 'Anverso 1 · Anverso 2',
                html: '<ul><li>Anverso 1</li></ul>',
                wordCount: 4,
              },
              {
                id: 'b-tl',
                kind: 'timeline',
                items: [
                  { id: 'tl1', badge: 'Paso 1', title: 'Inicio', body: 'Arranque del módulo' },
                  { id: 'tl2', badge: 'Paso 2', title: 'Cierre', body: 'Evaluación final' },
                ],
                text: 'Inicio · Cierre',
                html: '<ol><li>Inicio</li></ol>',
                wordCount: 6,
              },
              {
                id: 'b-med-img',
                kind: 'media',
                mediaKind: 'image',
                mediaSrc: pngUri, // duplicate of carousel slide 1 -> deduplicated
                mediaTitle: 'Imagen de apoyo',
                mediaCaption: 'Pie de imagen',
                text: 'Imagen de apoyo',
                html: '<p>Imagen de apoyo</p>',
                wordCount: 3,
              },
              {
                id: 'b-med-aud',
                kind: 'media',
                mediaKind: 'audio',
                mediaSrc: wavUri,
                mediaTitle: 'Audio explicativo',
                mediaCaption: 'Locución WAV',
                text: 'Audio explicativo',
                html: '<p>Audio explicativo</p>',
                wordCount: 2,
              },
              {
                id: 'b-med-vid',
                kind: 'media',
                mediaKind: 'video',
                mediaSrc: mp4Uri,
                mediaTitle: 'Vídeo demostrativo',
                mediaCaption: 'Clip MP4',
                text: 'Vídeo demostrativo',
                html: '<p>Vídeo demostrativo</p>',
                wordCount: 2,
              },
            ],
            quiz: [
              {
                id: 'q-match-1',
                type: 'matching',
                prompt: 'Empareja cada concepto SCORM con su función:',
                options: [],
                pairs: [
                  { id: 'p-1', left: 'LMSInitialize', right: 'Inicia la sesión SCORM' },
                  { id: 'p-2', left: 'cmi.suspend_data', right: 'Persiste progreso y respuestas' },
                  { id: 'p-3', left: 'imsmanifest.xml', right: 'Lista recursos del paquete' },
                ],
                explanation: 'Todo emparejado correctamente.',
              },
            ],
            wordCount: 36,
            estimatedMinutes: 3,
          },
        ],
        settings: {
          ...defaultScormSettings(),
          version,
          completionRule: 'hybrid',
          passingScore: 80,
        },
        createdAt: 1,
        updatedAt: 1,
      })

      for (const version of ['1.2', '2004']) {
        const proj = interactiveProjectBase(version)
        const gen = await generateScormZip(proj)
        // pngUri (1, deduped), svgUri (2), wavUri (3), mp4Uri (4) => 4 unique embedded assets
        assert.equal(gen.assetsCount, 4, `Expected 4 deduplicated media assets in SCORM ${version}`)

        const zip = await JSZip.loadAsync(await gen.blob.arrayBuffer())
        const manifest = await zip.file('imsmanifest.xml').async('string')
        assertWellFormedXml(manifest)

        const declared = extractManifestResourceFiles(manifest)
        const declaredSet = new Set(declared)
        assert.equal(declared.length, declaredSet.size, `Duplicate <file> entries in SCORM ${version}`)
        for (const href of declared) {
          const entry = zip.file(href)
          assert.ok(entry && !entry.dir, `Manifest file "${href}" missing in SCORM ${version} .zip`)
        }
        for (const entry of Object.values(zip.files).filter((f) => !f.dir)) {
          if (entry.name === 'imsmanifest.xml') continue
          assert.ok(declaredSet.has(entry.name), `Zip file "${entry.name}" missing from SCORM ${version} manifest`)
        }
        assert.ok(declaredSet.has('assets/media-1.png'))
        assert.ok(declaredSet.has('assets/media-2.svg'))
        assert.ok(declaredSet.has('assets/media-3.wav'))
        assert.ok(declaredSet.has('assets/media-4.mp4'))

        const indexHtml = await zip.file('index.html').async('string')
        const runtimeJs = await zip.file('assets/scorm-runtime.js').async('string')
        const playerJs = await zip.file('assets/player.js').async('string')
        assert.ok(!playerJs.includes('data:image/'), 'Inline data:image/ leaked into player.js')
        assert.ok(!playerJs.includes('data:audio/'), 'Inline data:audio/ leaked into player.js')
        assert.ok(!playerJs.includes('data:video/'), 'Inline data:video/ leaked into player.js')

        const persistedStore = {}
        await runPlayerInVm({
          indexHtml,
          runtimeJs,
          playerJs,
          version,
          initialStore: persistedStore,
          actions: async ({ document, store }) => {
            const card = document.getElementById('sectionCard')

            // 8a. Carousel stepping (button + keyboard + dot)
            const carousel = card.querySelector('.dwas-carousel')
            assert.ok(carousel, 'Carousel missing in player DOM')
            const cCounter = carousel.querySelector('.dwas-carousel-counter')
            const cNext = carousel.querySelector('.dwas-c-next')
            const cPrev = carousel.querySelector('.dwas-c-prev')
            assert.equal(cCounter.textContent, '1 / 3')
            assert.equal(cPrev.disabled, true)
            assert.equal(carousel.querySelector('img.dwas-interactive-img')?.src, 'assets/media-1.png')

            cNext.onclick()
            assert.equal(cCounter.textContent, '2 / 3')
            assert.equal(cPrev.disabled, false)
            assert.equal(carousel.querySelector('h4.dwas-interactive-title')?.textContent, 'Carrusel Dos')
            assert.equal(carousel.querySelector('img.dwas-interactive-img')?.src, 'assets/media-2.svg')

            carousel.onkeydown({ key: 'ArrowRight', preventDefault() {} })
            assert.equal(cCounter.textContent, '3 / 3')
            assert.equal(cNext.disabled, true)
            carousel.onkeydown({ key: 'ArrowLeft', preventDefault() {} })
            assert.equal(cCounter.textContent, '2 / 3')

            // 8b. Accordion toggling
            const accBtns = card.querySelectorAll('.dwas-acc-btn')
            const accPanels = card.querySelectorAll('.dwas-acc-panel')
            assert.equal(accBtns.length, 2)
            assert.equal(accBtns[0].getAttribute('aria-expanded'), 'true')
            assert.equal(accBtns[1].getAttribute('aria-expanded'), 'false')
            assert.equal(accPanels[1].style.display, 'none')
            accBtns[1].onclick()
            assert.equal(accBtns[1].getAttribute('aria-expanded'), 'true')
            assert.equal(accPanels[1].style.display, '')

            // 8c. Tabs switching
            const tabBtns = card.querySelectorAll('.dwas-tab-btn')
            const tabPanel = card.querySelector('.dwas-tabpanel')
            assert.equal(tabBtns.length, 2)
            assert.equal(tabBtns[0].getAttribute('aria-selected'), 'true')
            assert.ok(tabPanel.textContent.includes('Contenido pestaña 1'))
            tabBtns[1].onclick()
            assert.equal(tabBtns[0].getAttribute('aria-selected'), 'false')
            assert.equal(tabBtns[1].getAttribute('aria-selected'), 'true')
            assert.ok(tabPanel.textContent.includes('Contenido pestaña 2'))

            // 8d. Flashcards flipping
            const fcRoot = card.querySelector('.dwas-flashcards')
            const fcCards = fcRoot.querySelectorAll('.dwas-fc-card')
            const fcToggles = fcRoot.querySelectorAll('.dwas-fc-toggle')
            const fcPill = fcRoot.querySelector('.pill')
            assert.equal(fcCards.length, 2)
            assert.equal(fcPill.textContent, '0 / 2 volteadas')
            fcCards[0].onclick()
            assert.ok(fcCards[0].classList.contains('flipped'), 'Flashcard 1 should flip on click')
            assert.equal(fcCards[0].getAttribute('aria-pressed'), 'true')
            assert.equal(fcToggles[0].textContent, 'Ver anverso')
            assert.equal(fcPill.textContent, '1 / 2 volteadas')
            fcToggles[1].onclick({ stopPropagation() {} })
            assert.ok(fcCards[1].classList.contains('flipped'), 'Flashcard 2 should flip via toggle button')
            assert.equal(fcPill.textContent, '2 / 2 volteadas')

            // 8e. Timeline & Media checks
            const tlItems = card.querySelectorAll('.dwas-tl-item')
            assert.equal(tlItems.length, 2)
            assert.equal(card.querySelector('.dwas-media-img')?.src, 'assets/media-1.png')
            assert.equal(card.querySelector('.dwas-audio')?.src, 'assets/media-3.wav')
            assert.equal(card.querySelector('.dwas-video')?.src, 'assets/media-4.mp4')

            // 8f. Matching quiz selection & grading to 100% passed
            const selects = card.querySelectorAll('.q-match-select')
            assert.equal(selects.length, 3, 'Expected 3 matching <select> controls')
            const expectedPairIds = ['p-1', 'p-2', 'p-3']
            selects.forEach((sel, idx) => {
              sel.value = expectedPairIds[idx]
              sel.onchange()
            })

            const checkBtn = card.querySelectorAll('button').find((b) => b.textContent.includes('Comprobar'))
            assert.ok(checkBtn, 'Check button missing for matching quiz')
            checkBtn.onclick()

            const statusPill = document.getElementById('statusPill')
            assert.ok(statusPill.textContent.includes('100%'), `Expected 100% pill, got ${statusPill.textContent}`)

            if (version === '1.2') {
              assert.equal(store['cmi.core.lesson_status'], 'passed')
              assert.equal(store['cmi.core.score.raw'], '100')
            } else {
              assert.equal(store['cmi.completion_status'], 'completed')
              assert.equal(store['cmi.success_status'], 'passed')
              assert.equal(store['cmi.score.raw'], '100')
              assert.equal(store['cmi.score.scaled'], '1.00')
            }

            Object.assign(persistedStore, store)
          },
        })

        // 8g. Verify re-entry restores matching answers & submitted 100% state
        await runPlayerInVm({
          indexHtml,
          runtimeJs,
          playerJs,
          version,
          initialStore: persistedStore,
          actions: async ({ document }) => {
            const card = document.getElementById('sectionCard')
            const selects = card.querySelectorAll('.q-match-select')
            assert.deepEqual(
              selects.map((s) => s.value),
              ['p-1', 'p-2', 'p-3'],
              `SCORM ${version} re-entry did not restore matching quiz selections`,
            )
            const statusPill = document.getElementById('statusPill')
            assert.ok(
              statusPill.textContent.includes('100%'),
              `SCORM ${version} re-entry did not preserve 100% score`,
            )
          },
        })
      }
    })

    // 9. Real SCORM auditor, inspectScormArtifacts, ZIP round-trip & theme ZIP extractor
    await record('9. SCORM auditor, ZIP round-trip/repair importer & theme ZIP CSS extractor', async () => {
      const auditorMod = await vite.ssrLoadModule('/src/lib/scormAuditor.ts')
      const { auditScormPackage } = auditorMod
      const { inspectScormArtifacts } = scormGen

      const validProj = sampleProjectBase('Curso Auditoría Real', {
        version: '1.2',
        completionRule: 'hybrid',
      })
      const artifacts = inspectScormArtifacts(validProj)
      assert.ok(artifacts.declaredFiles.includes('assets/project.json'), 'project.json must be declared in manifest')
      assert.ok(artifacts.manifestXml.includes('href="assets/project.json"'), 'Manifest XML missing assets/project.json entry')

      const validReport = auditScormPackage(validProj)
      assert.equal(validReport.errorCount, 0, 'Valid SCORM 1.2 course should have 0 audit errors')
      assert.equal(validReport.warningCount, 0, 'Valid SCORM 1.2 course should have 0 warnings')
      assert.equal(validReport.scorePercent, 100)

      // Introduce real faults: 2004 + missing quiz correct answer + fixed pixel CSS width
      const faultyProj = sampleProjectBase('Curso Con Fallos', {
        version: '2004',
        completionRule: 'hybrid',
        themePreset: 'custom',
        customCss: '.card { width: 880px; }',
      })
      faultyProj.sections[0].quiz[0].options.forEach((o) => {
        o.correct = false
      })
      const faultyReport = auditScormPackage(faultyProj)
      assert.equal(faultyReport.errorCount, 1, 'Expected 1 error for quiz without correct option')
      assert.ok(
        faultyReport.checks.some((c) => c.id === 'moodle-scorm-version' && c.fix?.kind === 'switch-scorm-12'),
        'Auditor must flag SCORM 2004 with switch-scorm-12 quick fix',
      )
      assert.ok(
        faultyReport.checks.some((c) => c.id === 'custom-css-fixed-width' && c.fix?.kind === 'add-responsive-css-fix'),
        'Auditor must flag fixed width > 390px in custom CSS',
      )

      // Browser tests for real ZIP round-trip + broken nested subfolder SCORM + theme ZIP extraction + ProseFlow DOM sync
      const roundTripBlob = (await generateScormZip(validProj)).blob
      const roundTripBytes = Array.from(new Uint8Array(await roundTripBlob.arrayBuffer()))

      const brokenZip = new JSZip()
      brokenZip.file(
        'mi-carpeta/imsmanifest.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="MANUAL_1">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG_1"><organization identifier="ORG_1"><title>Curso Manual HTML</title><item identifier="I1" identifierref="R1"><title>Unidad Única</title></item></organization></organizations>
  <resources><resource identifier="R1" type="webcontent" adlcp:scormtype="sco" href="index.html"><file href="index.html"/><file href="tema.css"/></resource></resources>
</manifest>`,
      )
      brokenZip.file(
        'mi-carpeta/index.html',
        '<!doctype html><html><head><link rel="stylesheet" href="tema.css"></head><body><h1>Bienvenido al módulo</h1><p>Texto manual corregible.</p></body></html>',
      )
      brokenZip.file('mi-carpeta/tema.css', ':root { --primary: #B84D00; }')
      const brokenBytes = Array.from(await brokenZip.generateAsync({ type: 'uint8array' }))

      const themeZip = new JSZip()
      themeZip.file('__MACOSX/._content.css', '/* junk */')
      themeZip.file('tema-exe/content.css', ':root { --primary: #146C2E; }\n.card { border-radius: 14px; }')
      themeZip.file('tema-exe/nav.css', '.nav { color: #333; }')
      const themeBytes = Array.from(await themeZip.generateAsync({ type: 'uint8array' }))

      const chromeExe = findChromeBinary()
      assert.ok(chromeExe, 'Chrome/Edge binary not found for real browser DOM verification')
      const httpPort = await getFreePort()
      const viteServer = await createServer({
        root: ROOT,
        server: { host: '127.0.0.1', port: httpPort, strictPort: true },
        logLevel: 'silent',
      })
      await viteServer.listen()

      let cdp
      try {
        cdp = await createCdpClient(chromeExe, `http://127.0.0.1:${httpPort}/`)
        const res = await cdp.evalAsync(
          async (input) => {
            const importer = await import('/src/lib/scormImporter.ts')
            const proseMod = await import('/src/lib/proseFormatting.ts')

            // 9a. Lossless round-trip of exported SCORM .zip
            const exportedZipFile = new File(
              [new Uint8Array(input.roundTripBytes)],
              'curso-exportado.zip',
              { type: 'application/zip' },
            )
            const reopened = await importer.parseScormZipFile(exportedZipFile)

            // 9b. Nested manual SCORM .zip
            const brokenFile = new File([new Uint8Array(input.brokenBytes)], 'scorm-subcarpeta.zip', {
              type: 'application/zip',
            })
            const repairedImport = await importer.parseScormZipFile(brokenFile)

            // 9c. Theme .zip extraction ignoring __MACOSX junk
            const themeZipFile = new File([new Uint8Array(input.themeBytes)], 'tema-campus.zip', {
              type: 'application/zip',
            })
            const extractedTheme = await importer.extractThemeCssFromZipFile(themeZipFile)

            // 9d. ProseFlow DOM Enter-key duplicate data-block-id deduplication + multi-block font-size without merge
            const host = document.createElement('div')
            document.body.appendChild(host)
            host.innerHTML =
              '<p data-block-id="blk-same" style="text-align: justify;">Párrafo <span style="font-size: 20px;">uno</span></p>' +
              '<p data-block-id="blk-same">Párrafo dos tras Enter</p>'
            const sel = window.getSelection()
            const r = document.createRange()
            r.setStart(host.children[0].firstChild, 0)
            r.setEnd(host.children[1].firstChild, 7)
            sel.removeAllRanges()
            sel.addRange(r)
            proseMod.applyInlineFontSizePx(host, 22)
            const afterChildCount = host.children.length
            const parsedBlocks = proseMod.parseFlowDomToBlocks(host, [
              { id: 'blk-same', kind: 'paragraph', html: '<p>Párrafo uno</p>', text: 'Párrafo uno', wordCount: 2 },
            ])
            host.remove()

            // 9e. External links stay safe with target="_blank" rel="noopener noreferrer"
            const docxMod = await import('/src/lib/docxAnalyzer.ts')
            const safeExternalHtml = docxMod.sanitizeHtml('<a href="https://moodle.org">Moodle</a>')

            return {
              reopenedTitle: reopened.project.title,
              reopenedSections: reopened.project.sections.length,
              reopenedQuizLen: reopened.project.sections[0]?.quiz.length ?? 0,
              reopenedDiagCount: reopened.diagnostics.length,
              repairedTitle: repairedImport.project.title,
              repairedSections: repairedImport.project.sections.length,
              repairedHasText: repairedImport.project.sections[0]?.blocks.some((b) =>
                b.text.includes('Texto manual corregible'),
              ),
              repairedCss: repairedImport.project.settings.customCss,
              repairedHasSubfolderWarn: repairedImport.diagnostics.some(
                (d) => d.level === 'warning' && d.message.includes('subcarpeta'),
              ),
              extractedPicked: extractedTheme.pickedFileNames,
              extractedCss: extractedTheme.css,
              afterChildCount,
              parsedBlockCount: parsedBlocks.length,
              parsedBlockIdsUnique: parsedBlocks[0]?.id !== parsedBlocks[1]?.id,
              parsedAlignFirst: parsedBlocks[0]?.textAlign,
              parsedFontSizePreserved: parsedBlocks[0]?.html.includes('22px'),
              safeExternalHtml,
            }
          },
          { roundTripBytes, brokenBytes, themeBytes },
        )

        assert.equal(res.reopenedTitle, 'Curso Auditoría Real')
        assert.equal(res.reopenedSections, 1)
        assert.equal(res.reopenedQuizLen, 1, 'Lossless reopen must preserve quiz questions')
        assert.ok(res.reopenedDiagCount >= 1)

        assert.equal(res.repairedTitle, 'Curso Manual HTML')
        assert.equal(res.repairedSections, 1)
        assert.ok(res.repairedHasText, 'Manual HTML content missing after subfolder SCORM import')
        assert.ok(res.repairedCss.includes('#B84D00'), 'Custom CSS not extracted from manual ZIP')
        assert.ok(res.repairedHasSubfolderWarn, 'Expected subfolder manifest warning diagnostic')

        assert.ok(
          res.extractedPicked.some((p) => p.includes('content.css')),
          'Theme ZIP extractor should prioritize content.css',
        )
        assert.ok(!res.extractedPicked.some((p) => p.includes('__MACOSX')), 'Must ignore __MACOSX entries')
        assert.ok(res.extractedCss.includes('#146C2E'), 'Theme CSS rules missing')

        assert.equal(res.afterChildCount, 2, 'Multi-block applyInlineFontSizePx must NOT merge paragraphs')
        assert.equal(res.parsedBlockCount, 2)
        assert.ok(res.parsedBlockIdsUnique, 'Duplicate data-block-id must be deduplicated after Enter split')
        assert.equal(res.parsedAlignFirst, 'justify')
        assert.ok(res.parsedFontSizePreserved, 'Inline 22px font-size span must survive parseFlowDomToBlocks')
        assert.ok(
          res.safeExternalHtml.includes('target="_blank"') &&
            res.safeExternalHtml.includes('rel="noopener noreferrer"'),
          'External links must enforce target=_blank and rel=noopener noreferrer',
        )

        // 9f. Image block with empty html (like newly inserted or imported image) must still render in SCORM VM player
        const imgTiny =
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        const imgProj = sampleProjectBase('Curso Imagen Directa', { completionRule: 'reading' })
        imgProj.sections[0].blocks.push({
          id: 'blk-img-direct',
          kind: 'image',
          html: '',
          text: 'Pie directo',
          wordCount: 0,
          imageSrc: imgTiny,
          imageAlt: 'Pie directo',
          imageSize: 'md',
          textAlign: 'center',
        })
        const imgZip = await JSZip.loadAsync(await (await generateScormZip(imgProj)).blob.arrayBuffer())
        await runPlayerInVm({
          indexHtml: await imgZip.file('index.html').async('string'),
          runtimeJs: await imgZip.file('assets/scorm-runtime.js').async('string'),
          playerJs: await imgZip.file('assets/player.js').async('string'),
          version: '1.2',
          actions: async ({ document }) => {
            const fig = document.getElementById('sectionCard').querySelector('figure')
            const img = fig ? fig.querySelector('img') : null
            assert.ok(img && img.src.startsWith('assets/media-'), 'Inserted image missing <figure><img> in SCORM player')
            const figcap = document.getElementById('sectionCard').querySelector('figcaption')
            assert.ok(figcap && figcap.textContent.includes('Pie directo'), 'Image caption missing in SCORM player')
          },
        })
      } finally {
        if (cdp) await cdp.close()
        await viteServer.close()
      }
    })

    console.log(`\nALL ${RESULTS.length} VERIFICATION SUITES PASSED.`)
  } finally {
    await vite.close()
  }
}

main().catch((err) => {
  console.error('\nVERIFICATION FAILED:', err?.message || err)
  process.exit(1)
})
