/**
 * The standalone Host of the plugin, for the harnesses.
 *
 * `work/host-test.mjs` imports plugin/lib/*.js DIRECTLY and serves them on
 * 127.0.0.1, so a harness can exercise the CURRENT Host code without
 * restarting the DSH app (whose port changes with every restart).
 *
 * Usage:
 *   const host = await startHost()
 *   ... host.base  →  http://127.0.0.1:<port>
 *   host.stop()
 */
import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const WORKSPACE = process.env.WORKSPACE_ROOT || 'C:/Users/1/Desktop/work/tasks/20260917-微服务'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A free TCP port on the loopback interface. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      server.close(() => resolve(port))
    })
  })
}

/**
 * Start the standalone Host.
 * @returns {Promise<{base: string, stop: () => void, log: () => string}>}
 */
export async function startHost() {
  const port = await freePort()
  const child = spawn(process.execPath, [path.join(ROOT, 'work', 'host-test.mjs'), WORKSPACE], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, PORT: String(port) },
  })
  let log = ''
  child.stdout.on('data', (chunk) => {
    log += String(chunk)
  })
  child.stderr.on('data', (chunk) => {
    log += String(chunk)
  })
  const base = `http://127.0.0.1:${port}`
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await sleep(250)
    try {
      const res = await fetch(`${base}/api/ping`)
      if (res.ok) {
        return {
          base,
          stop: () => {
            try {
              child.kill()
            } catch {
              /* gone */
            }
          },
          log: () => log,
        }
      }
    } catch {
      /* not up yet */
    }
  }
  child.kill()
  throw new Error(`the standalone Host did not come up on ${base}\n${log.slice(0, 500)}`)
}
