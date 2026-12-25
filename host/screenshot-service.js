import { spawn as nodeSpawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const RPC_CHANNEL = '/dsh-region-screenshot'

const DEFAULT_HINT = 'Drag to capture a region  •  Esc to cancel'
const MAX_HINT_LENGTH = 160
const MAX_CAPTURE_MS = 10 * 60 * 1000
const MAX_PNG_BYTES = 64 * 1024 * 1024
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * Validate the small JSON request accepted by the local screenshot RPC.
 * @param {unknown} payload raw transport payload
 * @returns {{ mode: 'keep' | 'minimize', hint: string } | undefined}
 */
export function parseCaptureRequest(payload) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return undefined
  const { mode, hint } = payload
  if (mode !== 'keep' && mode !== 'minimize') return undefined
  const rawHint = typeof hint === 'string'
    ? hint.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_HINT_LENGTH)
    : ''
  const cleanHint = [...rawHint].filter(char => char >= ' ' && char !== '\x7f').join('').trim()
  return { mode, hint: cleanHint === '' ? DEFAULT_HINT : cleanHint }
}

/**
 * Read the PNG dimensions from its fixed IHDR header.
 * @param {Uint8Array} bytes PNG bytes
 * @returns {{ width: number, height: number } | undefined}
 */
export function readPngSize(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 24) return undefined
  for (let index = 0; index < PNG_SIGNATURE.length; index++) {
    if (bytes[index] !== PNG_SIGNATURE[index]) return undefined
  }
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width === 0 || height === 0) return undefined
  return { width, height }
}

/** @param {number} value */
function padTwo(value) {
  return String(value).padStart(2, '0')
}

/** @param {Date} date */
function screenshotName(date) {
  return [
    'screenshot-',
    date.getFullYear(),
    padTwo(date.getMonth() + 1),
    padTwo(date.getDate()),
    '-',
    padTwo(date.getHours()),
    padTwo(date.getMinutes()),
    padTwo(date.getSeconds()),
    '.png',
  ].join('')
}

/** @param {string} code */
function errorValue(code) {
  return { status: 'error', code }
}

/**
 * Owns the one-at-a-time local Windows capture helper.
 *
 * The service is transport-neutral: it returns the Connection RPC handler
 * result, including the binary PNG attachment for a successful capture.
 */
export class RegionScreenshotService {
  /**
   * @param {object} [options]
   * @param {NodeJS.Platform} [options.platform]
   * @param {string} [options.powershellPath]
   * @param {string} [options.helperPath]
   * @param {typeof import('node:child_process').spawn} [options.spawn]
   * @param {(...parts: string[]) => Promise<string>} [options.makeTempDirectory]
   * @param {(file: string) => Promise<Uint8Array>} [options.readBytes]
   * @param {(directory: string) => Promise<void>} [options.removeDirectory]
   * @param {(message: string, error?: unknown) => void} [options.log]
   * @param {number} [options.captureTimeoutMs]
   * @param {number} [options.parentPid]
   */
  constructor(options = {}) {
    this.platform = options.platform ?? process.platform
    this.powershellPath = options.powershellPath
      ?? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    this.helperPath = options.helperPath ?? path.resolve(import.meta.dirname, '..', 'native', 'region-capture.ps1')
    this.spawn = options.spawn ?? nodeSpawn
    this.makeTempDirectory = options.makeTempDirectory
      ?? (prefix => mkdtemp(path.join(tmpdir(), prefix)))
    this.readBytes = options.readBytes ?? (async file => new Uint8Array(await readFile(file)))
    this.removeDirectory = options.removeDirectory ?? (async directory => rm(directory, { recursive: true, force: true }))
    this.log = options.log ?? ((message, error) => console.warn(`[dsh-region-screenshot] ${message}`, error ?? ''))
    this.captureTimeoutMs = options.captureTimeoutMs ?? MAX_CAPTURE_MS
    this.cancelGraceMs = options.cancelGraceMs ?? 3000
    this.parentPid = options.parentPid ?? process.pid
    this.active = undefined
    this.starting = false
    this.disposed = false
  }

  /**
   * @param {'keep' | 'minimize'} mode
   * @param {string} hint
   * @param {AbortSignal} [signal]
   * @returns {Promise<object>} Connection RPC handler result
   */
  async capture(mode, hint, signal) {
    if (this.disposed) return { ok: true, value: errorValue('unavailable') }
    if (this.platform !== 'win32') return { ok: true, value: errorValue('unsupported-platform') }
    if (this.active !== undefined || this.starting) return { ok: true, value: errorValue('busy') }
    if (signal?.aborted) return { ok: true, value: { status: 'cancelled' } }

    let temporaryDirectory
    let finishStartup
    const starting = {
      cancelled: false,
      cancel() { this.cancelled = true },
      done: new Promise((resolve) => { finishStartup = resolve }),
    }
    this.starting = starting
    try {
      temporaryDirectory = await this.makeTempDirectory('dsh-region-shot-')
    } catch (error) {
      this.log('Could not create a temporary directory.', error)
      if (this.starting === starting) this.starting = undefined
      finishStartup()
      return { ok: true, value: errorValue('temporary-directory-failed') }
    }

    if (this.disposed || starting.cancelled || signal?.aborted) {
      await this.removeDirectory(temporaryDirectory).catch(() => {})
      if (this.starting === starting) this.starting = undefined
      finishStartup()
      return { ok: true, value: { status: 'cancelled' } }
    }
    if (this.starting === starting) this.starting = undefined
    finishStartup()

    const outputPath = path.join(temporaryDirectory, 'region.png')
    let record
    const done = new Promise((resolve) => {
      let child
      let timer
      let settled = false
      let stderr = ''
      let cancelRequested
      let forceTimer

      const stopChild = () => {
        if (child !== undefined && child.exitCode === null && child.signalCode === null) {
          try {
            child.kill()
          } catch {
            // The process may have exited between the state check and kill().
          }
        }
      }

      const finish = async (value, logMessage) => {
        if (settled) return
        settled = true
        if (timer !== undefined) clearTimeout(timer)
        if (forceTimer !== undefined) clearTimeout(forceTimer)
        signal?.removeEventListener('abort', onAbort)
        if (this.active === record) this.active = undefined
        await this.removeDirectory(temporaryDirectory).catch((error) => {
          this.log('Could not remove the temporary screenshot directory.', error)
        })
        if (logMessage !== undefined) {
          this.log(logMessage, stderr.trim().slice(-2000) || undefined)
        }
        resolve(value)
      }

      const cancelValue = () => cancelRequested === 'timeout'
        ? errorValue('timeout')
        : { status: 'cancelled' }

      const requestCancel = (reason) => {
        if (settled) return
        if (cancelRequested === undefined) cancelRequested = reason
        void writeFile(path.join(temporaryDirectory, 'cancel'), reason).catch(() => {
          stopChild()
          void finish({ ok: true, value: cancelValue() })
        })
        if (forceTimer !== undefined) return
        // The helper normally closes its form and restores a minimized DSH
        // window as soon as it sees this marker. Hard-kill only if it stalls.
        forceTimer = setTimeout(() => {
          stopChild()
          void finish({ ok: true, value: cancelValue() })
        }, this.cancelGraceMs)
      }

      const onAbort = () => {
        requestCancel('cancelled')
      }

      record = {
        stop: () => {
          requestCancel('cancelled')
        },
        done: undefined,
      }
      this.active = record

      try {
        child = this.spawn(this.powershellPath, [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-STA',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          this.helperPath,
          '-Mode',
          mode,
          '-OutputPath',
          outputPath,
          '-Hint',
          hint,
          '-CancelPath',
          path.join(temporaryDirectory, 'cancel'),
          '-ParentPid',
          String(this.parentPid),
        ], {
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        })
      } catch (error) {
        this.log('Could not start the capture helper.', error)
        void finish({ ok: true, value: errorValue('helper-start-failed') })
        return
      }

      record.child = child
      record.stop = () => {
        requestCancel('cancelled')
      }

      child.stderr?.setEncoding?.('utf8')
      child.stderr?.on?.('data', (chunk) => {
        if (stderr.length < 16_384) stderr += String(chunk)
      })
      child.once('error', (error) => {
        void finish({ ok: true, value: errorValue('helper-start-failed') }, `Capture helper failed to start: ${error.message}`)
      })
      child.once('exit', async (code, exitSignal) => {
        if (settled) return
        if (code === 2) {
          await finish({ ok: true, value: cancelValue() })
          return
        }
        if (code !== 0) {
          if (cancelRequested !== undefined) {
            await finish({ ok: true, value: cancelValue() })
            return
          }
          await finish(
            { ok: true, value: errorValue('capture-failed') },
            `Capture helper exited with code ${String(code)}${exitSignal ? ` (${exitSignal})` : ''}.`,
          )
          return
        }
        if (cancelRequested !== undefined) {
          await finish({ ok: true, value: cancelValue() })
          return
        }
        try {
          const bytes = await this.readBytes(outputPath)
          const size = readPngSize(bytes)
          if (size === undefined) {
            await finish({ ok: true, value: errorValue('invalid-capture') }, 'Capture helper produced invalid PNG output.')
            return
          }
          if (bytes.byteLength > MAX_PNG_BYTES) {
            await finish({ ok: true, value: errorValue('capture-too-large') }, `Screenshot is ${bytes.byteLength} bytes.`)
            return
          }
          await finish({
            ok: true,
            value: {
              status: 'captured',
              name: screenshotName(new Date()),
              width: size.width,
              height: size.height,
              bytes: null,
            },
            attachments: [{ path: ['bytes'], bytes }],
          })
        } catch (error) {
          this.log('Could not read the captured PNG.', error)
          await finish({ ok: true, value: errorValue('capture-read-failed') })
        }
      })

      if (signal !== undefined) {
        if (signal.aborted) {
          onAbort()
          return
        }
        signal.addEventListener('abort', onAbort, { once: true })
      }
      timer = setTimeout(() => {
        this.log(`Capture timed out after ${this.captureTimeoutMs} ms.`)
        requestCancel('timeout')
      }, this.captureTimeoutMs)
    })
    record.done = done

    return done
  }

  /** Stop any active helper and wait for its temporary files to be removed. */
  async dispose() {
    this.disposed = true
    const starting = this.starting
    if (starting !== undefined) {
      starting.cancel()
      await starting.done
    }
    const active = this.active
    if (active === undefined) return
    active.stop()
    await active.done
  }
}

/**
 * Build the authenticated Connection RPC handler for the screenshot service.
 * @param {RegionScreenshotService} service
 */
export function createRpcHandler(service) {
  return async (method, payload, signal, peer) => {
    if (peer?.principal?.kind !== 'owner') {
      return {
        ok: false,
        error: {
          code: 'region-screenshot/forbidden',
          message: 'Region screenshot requires owner access.',
          details: {},
        },
      }
    }
    if (method !== 'capture') {
      return {
        ok: false,
        error: {
          code: 'region-screenshot/not-found',
          message: 'Unknown region screenshot endpoint.',
          details: {},
        },
      }
    }
    const request = parseCaptureRequest(payload)
    if (request === undefined) {
      return { ok: true, value: errorValue('invalid-request') }
    }
    return service.capture(request.mode, request.hint, signal)
  }
}
