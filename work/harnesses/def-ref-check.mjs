/**
 * A Ctrl+click must find the definition in the version that is DISPLAYED.
 *
 * (user: 「20260917-微服务/gits/customer/.../WeChatServiceImpl.java 为什么找不到
 * WeChatCustomMapper 的定义，没法 ctrl+点击跳转」, 2026-12-01, seen in
 * `docs/梳理/20261201/20261201-微信粉丝unionId任务活锁-专项分析.md`)
 *
 * The CK link of that document pins the merge commit df40a0de, and the popup
 * shows THAT commit's file. Two things went wrong:
 *
 *   1. the jump request carried the BRANCH (`ck_test2.0`) instead of the
 *      commit - the client only treated a commit as "the rendered version"
 *      when it had diff rows, and a merge commit has none;
 *   2. the Host could not read a branch that only exists on the remote: the
 *      clone has `origin/ck_test2.0`, not `ck_test2.0`, so reading the target
 *      file from that branch failed and the answer was 「未找到定义」 for a
 *      class that is right there.
 *
 * The check does the real thing: it mounts the real popup with the pinned
 * link, Ctrl+clicks the `WechatCustomerMapper` token with a REAL mouse event
 * (CDP) and asserts the popup jumped to the mapper. It also asks the Host
 * for the definition in every view context (commit / remote branch / local
 * branch / working tree).
 *
 * Usage:
 *   cd work && pnpm add react@18 react-dom@18    (once)
 *   HOST_BASE=http://127.0.0.1:62381/markdown-reader node work/harnesses/def-ref-check.mjs
 */
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { startHost } from './host-fixture.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const SRC = path.join(ROOT, 'plugin', 'src-client')
const REACT = path.join(ROOT, 'work', 'tmp-react', 'node_modules')
const HOST = (process.env.HOST_BASE || 'http://127.0.0.1:8799').replace(/\/markdown-reader\/?$/, '')
const API = HOST
const WORKSPACE = process.env.WORKSPACE_ROOT || 'C:/Users/1/Desktop/work/tasks/20260917-微服务'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failures = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`  ok   ${name}`)
  else {
    failures += 1
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` -> ${detail}`}`)
  }
}

if (!fs.existsSync(path.join(REACT, 'react', 'umd', 'react.development.js'))) {
  console.log('\nSKIP: React is not installed for this harness.')
  console.log(`      cd work && pnpm add react@18 react-dom@18   (then run it again)`)
  console.log(`      expected in: ${REACT}\n`)
  process.exit(0)
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean)
  for (const c of candidates) if (fs.existsSync(c)) return c
  return null
}

// The CK link of the document: the merge commit of ck-dev-1124 into ck_test2.0.
const FILE = '20260917-微服务/gits/customer/src/main/java/com/pvh/customer/service/impl/WeChatServiceImpl.java'
const REF_COMMIT = 'df40a0de74da95fa8bd54c5728645706cb849590'
const REMOTE_ONLY_BRANCH = 'ck_test2.0'
const TOKEN = 'WechatCustomerMapper'
const TYPE_LINE = 49

const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<div id="root" style="height:900px"></div>
<pre id="report" style="display:none"></pre>
<script src="/react.js"></script>
<script src="/react-dom.js"></script>
<script src="/vendor/highlight.min.js"></script>
<script>
  const h = React.createElement
  const BUILD_ID = 'harness'
  window.__errors = []
  window.addEventListener('error', (e) => window.__errors.push(String(e.message)))
  // Record the definition requests: the jump must be resolved in the version
  // that is displayed (the pinned commit), not in the branch.
  window.__defRequests = []
  const realFetch = window.fetch
  window.fetch = function (url, init) {
    try {
      if (String(url).includes('/api/def') && init && init.body) {
        window.__defRequests.push(JSON.parse(init.body))
      }
    } catch (e) { /* ignore */ }
    return realFetch.apply(this, arguments)
  }
</script>
<script src="/client/00-core.js"></script>
<script src="/client/15-git.js"></script>
<script src="/client/20-code.js"></script>
<script src="/client/22-defs.js"></script>
<script src="/client/24-modal.js"></script>
<script src="/client/26-filesearch.js"></script>
<script>
  const file = ${JSON.stringify(FILE)}
  const request = { path: file, line: ${TYPE_LINE}, refCommit: ${JSON.stringify(REF_COMMIT)} }
  ReactDOM.createRoot(document.getElementById('root')).render(
    h(CodeModal, { request, onClose: () => {}, onOpenTab: () => {}, onOpen: () => {}, searchBar: null, searchOpen: false, onCloseSearch: () => {} }),
  )
  window.__state = () => {
    const path = document.querySelector('.mdr-cmodal-path')
    const spans = Array.from(document.querySelectorAll('.mdr-cl-code span'))
    const hitRow = document.querySelector('.mdr-cl.hit')
    // The token of the HIT row (the line the link points at) - not the first
    // occurrence in the file (that one is the import line, far above).
    const token = hitRow
      ? Array.from(hitRow.querySelectorAll('span')).find((el) => el.textContent === ${JSON.stringify(TOKEN)})
      : null
    const loose = spans.filter((el) => String(el.textContent || '').includes(${JSON.stringify(TOKEN)}))
    const rows = Array.from(document.querySelectorAll('.mdr-cl'))
    const lineNos = rows.map((el) => Number(el.getAttribute('data-line'))).filter((n) => Number.isFinite(n))
    const box = token ? token.getBoundingClientRect() : null
    return {
      path: path ? String(path.textContent || '') : '',
      tokenFound: !!token,
      tokenX: box ? box.x + box.width / 2 : 0,
      tokenY: box ? box.y + box.height / 2 : 0,
      tokenClass: token ? String(token.className || '') : '',
      loose: loose.slice(0, 4).map((el) => ({ text: String(el.textContent || '').slice(0, 40), cls: String(el.className || '') })),
      rowCount: rows.length,
      firstLine: lineNos.length ? Math.min(...lineNos) : 0,
      lastLine: lineNos.length ? Math.max(...lineNos) : 0,
      hitLines: Array.from(document.querySelectorAll('.mdr-cl.hit')).map((el) => el.getAttribute('data-line')),
      spanCount: spans.length,
      defRequests: (window.__defRequests || []).map((r) => ({ branch: r.branch, commit: r.commit, kind: r.kind, name: r.name })),
      hitHtml: String((hitRow || {}).outerHTML || '').slice(0, 600),
      codeText: String((document.querySelector('.mdr-cmodal-body') || {}).textContent || '').slice(0, 400),
      errors: window.__errors,
    }
  }
  // Scroll the hit row into the viewport and return the token's position.
  window.__prepare = () => {
    const hitRow = document.querySelector('.mdr-cl.hit')
    if (hitRow && hitRow.scrollIntoView) hitRow.scrollIntoView({ block: 'center' })
    const token = hitRow
      ? Array.from(hitRow.querySelectorAll('span')).find((el) => el.textContent === ${JSON.stringify(TOKEN)})
      : null
    const box = token ? token.getBoundingClientRect() : null
    return { x: box ? box.x + box.width / 2 : 0, y: box ? box.y + box.height / 2 : 0, found: !!token }
  }
</script>
</body></html>`

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(PAGE)
    return
  }
  if (url.pathname === '/react.js' || url.pathname === '/react-dom.js') {
    const pkg = url.pathname === '/react.js' ? 'react' : 'react-dom'
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    res.end(fs.readFileSync(path.join(REACT, pkg, 'umd', `${pkg}.development.js`), 'utf8'))
    return
  }
  if (url.pathname.startsWith('/vendor/')) {
    const file = path.join(ROOT, 'plugin', 'vendor', url.pathname.slice('/vendor/'.length))
    if (!fs.existsSync(file)) {
      res.writeHead(404)
      res.end('missing')
      return
    }
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    res.end(fs.readFileSync(file, 'utf8'))
    return
  }
  if (url.pathname.startsWith('/client/')) {
    const file = path.join(SRC, url.pathname.slice('/client/'.length))
    if (!fs.existsSync(file)) {
      res.writeHead(404)
      res.end('missing')
      return
    }
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' })
    res.end(fs.readFileSync(file, 'utf8'))
    return
  }
  const proxy = http.request(
    `${hostBase}${req.url}`,
    { method: req.method, headers: { ...req.headers, host: new URL(hostBase).host } },
    (upstream) => {
      res.writeHead(upstream.statusCode || 502, upstream.headers)
      upstream.pipe(res)
    },
  )
  proxy.on('error', () => {
    res.writeHead(502)
    res.end('proxy error')
  })
  req.pipe(proxy)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const chrome = findChrome()
if (!chrome) {
  console.log('SKIP: no Chromium binary found (set CHROME_PATH)')
  server.close()
  process.exit(0)
}

// The standalone Host (work/host-test.mjs) imports plugin/lib/*.js DIRECTLY,
// so the check exercises the CURRENT sources - the live app would keep the
// old code until the plugin is reloaded, and the check would pass anyway.
const hostFixture = await startHost()
const hostBase = hostFixture.base

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mdr-def-'))
const debugPort = 9300 + Math.floor(Math.random() * 200)
const child = spawn(
  chrome,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--hide-scrollbars',
    '--window-size=1500,1000',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${debugPort}`,
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true },
)

async function waitForDevtools(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      const targets = await res.json()
      const page = targets.find((t) => t.type === 'page')
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl
    } catch {
      /* not up yet */
    }
    await sleep(250)
  }
  throw new Error('devtools endpoint never came up')
}

let state = null
try {
  const wsUrl = await waitForDevtools()
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  const send = (method, params) =>
    new Promise((resolve) => {
      id += 1
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params: params || {} }))
    })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true })
    return res.result?.result?.value
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/` })

  // Wait for the code to render.
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(1000)
    state = await evaluate('window.__state ? window.__state() : null')
    if (state && state.tokenFound) break
  }
  console.log(`  ${JSON.stringify(state)}`)

  console.log('\n[1] the popup shows the pinned commit and the token is there')
  check('the popup is open', !!(state && state.path), state && state.path)
  check('the type token is rendered', !!(state && state.tokenFound))
  check('the token is a jump target (hljs type/class)', /hljs-(title|type|class)/.test((state && state.tokenClass) || ''), state && state.tokenClass)

  if (state && state.tokenFound) {
    // A REAL Ctrl+click: the caret path of the click handler needs a real
    // mouse event, a synthetic one would take the fallback branch.
    const spot = await evaluate('window.__prepare ? window.__prepare() : null')
    await sleep(400)
    const spot2 = (await evaluate('window.__prepare ? window.__prepare() : null')) || spot
    console.log(`  the token is at ${JSON.stringify(spot2)}`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot2.x, y: spot2.y, modifiers: 2 })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: spot2.x, y: spot2.y, button: 'left', clickCount: 1, modifiers: 2 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: spot2.x, y: spot2.y, button: 'left', clickCount: 1, modifiers: 2 })
    // The first definition lookup builds the class index (the whole workspace
    // is scanned) - poll instead of guessing a timeout.
    let after = null
    for (let attempt = 0; attempt < 45; attempt += 1) {
      await sleep(2000)
      after = await evaluate('window.__state ? window.__state() : null')
      if (after && /WechatCustomerMapper\.java/.test(after.path || '')) break
    }
    console.log(`  after the click: ${JSON.stringify(after)}`)
    check('the Ctrl+click jumped to the definition', /WechatCustomerMapper\.java/.test((after && after.path) || ''), after && after.path)
    check('the mapper is on screen', /interface\s+WechatCustomerMapper/.test((after && after.codeText) || ''), (after && after.codeText || '').slice(0, 120))
    check('no uncaught error', !((after && after.errors) || []).length, JSON.stringify((after && after.errors) || []))
    const requests = (after && after.defRequests) || []
    check('the jump asked for the pinned commit', requests.some((r) => r.commit === REF_COMMIT), JSON.stringify(requests))
    check('the jump asked for the type', requests.some((r) => r.kind === 'type' && r.name === TOKEN), JSON.stringify(requests))
  }

  console.log('\n[2] the Host finds it in every view context')
  // The text of the file AT the pinned commit (what the popup shows).
  const fileRes = await fetch(`${hostBase}/api/git/file?path=${encodeURIComponent(FILE)}&commit=${REF_COMMIT}`)
  const fileJson = await fileRes.json().catch(() => ({}))
  const text = String(fileJson.content || '')
  check('the file at the pinned commit is readable', text.includes(TOKEN), `len=${text.length}`)
  const defBody = (extra) => ({ path: FILE, line: TYPE_LINE, col: 13, name: TOKEN, kind: 'type', text, ...extra })
  for (const [label, extra] of [
    ['the commit (what the client sends now)', { commit: REF_COMMIT, branch: '' }],
    ['a branch that only exists on the remote', { branch: REMOTE_ONLY_BRANCH, commit: '' }],
    ['a local branch', { branch: 'ck-dev-1020', commit: '' }],
    ['no ref (the working tree)', { branch: '', commit: '' }],
  ]) {
    const res = await fetch(`${hostBase}/api/def`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(defBody(extra)),
    })
    const json = await res.json().catch(() => ({}))
    check(`[${label}] the definition is found`, json.ok === true, JSON.stringify(json))
  }

  console.log('\n[3] the wiring (source level)')
  const defs = fs.readFileSync(path.join(ROOT, 'plugin', 'lib', 'defs.js'), 'utf8')
  const modal = fs.readFileSync(path.join(SRC, '24-modal.js'), 'utf8')
  const code = fs.readFileSync(path.join(SRC, '20-code.js'), 'utf8')
  check('a remote-only branch is read through origin/<branch>', /function revCandidates/.test(defs) && /origin\/\$\{name\}/.test(defs))
  check('the popup sends the commit it displays', /gitView\.commit\s*\n?\s*\?\s*\{ commit: gitView\.commit \}/.test(modal))
  check('the tab sends the commit it displays', /view\.commit \? \{ commit: view\.commit \}/.test(code))
  ws.close()
} finally {
  child.kill()
  hostFixture.stop()
  await sleep(300)
  try {
    execFileSync('taskkill', ['/F', '/PID', String(child.pid)], { stdio: 'ignore' })
  } catch {
    /* gone */
  }
  fs.rmSync(profile, { recursive: true, force: true })
  server.close()
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall definition-ref checks passed')
if (failures) process.exitCode = 1
