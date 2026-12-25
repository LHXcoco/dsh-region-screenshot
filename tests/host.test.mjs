import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'

import {
  createRpcHandler,
  parseCaptureRequest,
  readPngSize,
  RegionScreenshotService,
} from '../host/screenshot-service.js'

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

class FakeChild extends EventEmitter {
  constructor(onStart) {
    super()
    this.stderr = new PassThrough()
    this.exitCode = null
    this.signalCode = null
    this.killed = false
    this.killCalls = 0
    this.onStart = onStart
  }

  start() {
    setImmediate(() => this.onStart(this))
    return this
  }

  kill() {
    this.killCalls++
    this.killed = true
    this.signalCode = 'SIGTERM'
    return true
  }
}

function argumentAfter(args, flag) {
  return args[args.indexOf(flag) + 1]
}

function successfulSpawn(extra) {
  let invocation
  const spawn = (command, args, options) => {
    invocation = { command, args, options }
    return new FakeChild(async (child) => {
      const outputPath = argumentAfter(args, '-OutputPath')
      await writeFile(outputPath, extra?.bytes ?? PNG_1X1)
      await extra?.beforeExit?.(child)
      if (child.killed) return
      child.exitCode = 0
      child.emit('exit', 0, null)
    }).start()
  }
  return { spawn, invocation: () => invocation }
}

function tempDirectoryFactory() {
  const created = []
  return {
    created,
    make: async (prefix) => {
      const directory = await mkdtemp(path.join(tmpdir(), prefix))
      created.push(directory)
      return directory
    },
  }
}

test('parseCaptureRequest accepts both modes and normalizes the overlay hint', () => {
  assert.deepEqual(parseCaptureRequest({ mode: 'keep', hint: '  第一行\n\t第二行  ' }), {
    mode: 'keep',
    hint: '第一行 第二行',
  })
  assert.equal(parseCaptureRequest({ mode: 'minimize' }).mode, 'minimize')
  assert.ok(parseCaptureRequest({ mode: 'keep' }).hint.length > 0)
  assert.equal(parseCaptureRequest({ mode: 'close' }), undefined)
  assert.equal(parseCaptureRequest(null), undefined)
  assert.equal(parseCaptureRequest([]), undefined)
  assert.equal(parseCaptureRequest('keep'), undefined)
  const long = parseCaptureRequest({ mode: 'keep', hint: 'x'.repeat(500) }).hint
  assert.ok(long.length <= 160)
})

test('readPngSize reads IHDR and rejects non-PNG or truncated data', () => {
  assert.deepEqual(readPngSize(PNG_1X1), { width: 1, height: 1 })
  assert.equal(readPngSize(PNG_1X1.subarray(0, 23)), undefined)
  assert.equal(readPngSize(Buffer.from('not a png file at all')), undefined)
  const zeroWidth = Buffer.from(PNG_1X1)
  zeroWidth.writeUInt32BE(0, 16)
  assert.equal(readPngSize(zeroWidth), undefined)
})

test('capture succeeds with the keep mode and removes its temporary directory', async () => {
  const temps = tempDirectoryFactory()
  const { spawn, invocation } = successfulSpawn()
  const service = new RegionScreenshotService({
    platform: 'win32',
    powershellPath: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    helperPath: 'C:\\plugin\\native\\region-capture.ps1',
    spawn,
    makeTempDirectory: temps.make,
  })

  const result = await service.capture('keep', 'Drag to capture', undefined)

  assert.equal(result.ok, true)
  assert.equal(result.value.status, 'captured')
  assert.equal(result.value.width, 1)
  assert.equal(result.value.height, 1)
  assert.match(result.value.name, /^screenshot-\d{8}-\d{6}\.png$/)
  assert.equal(result.value.bytes, null)
  assert.equal(result.attachments.length, 1)
  assert.deepEqual(result.attachments[0].path, ['bytes'])
  assert.deepEqual(Buffer.from(result.attachments[0].bytes), PNG_1X1)

  const launched = invocation()
  assert.equal(launched.command, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  assert.ok(launched.args.includes('-STA'))
  assert.equal(argumentAfter(launched.args, '-File'), 'C:\\plugin\\native\\region-capture.ps1')
  assert.equal(argumentAfter(launched.args, '-Mode'), 'keep')
  assert.equal(argumentAfter(launched.args, '-Hint'), 'Drag to capture')
  assert.equal(argumentAfter(launched.args, '-ParentPid'), String(process.pid))
  assert.equal(argumentAfter(launched.args, '-CancelPath'), path.join(temps.created[0], 'cancel'))
  assert.equal(launched.options.windowsHide, true)

  await assert.rejects(access(temps.created[0]), { code: 'ENOENT' })
  assert.equal(service.active, undefined)
})

test('capture passes minimize mode and treats exit code 2 as cancellation', async () => {
  const temps = tempDirectoryFactory()
  let argsSeen
  const service = new RegionScreenshotService({
    platform: 'win32',
    spawn: (_command, args) => {
      argsSeen = args
      return new FakeChild((child) => {
        child.exitCode = 2
        child.emit('exit', 2, null)
      }).start()
    },
    makeTempDirectory: temps.make,
  })

  const result = await service.capture('minimize', 'Drag to capture', undefined)

  assert.deepEqual(result, { ok: true, value: { status: 'cancelled' } })
  assert.equal(argumentAfter(argsSeen, '-Mode'), 'minimize')
  await assert.rejects(access(temps.created[0]), { code: 'ENOENT' })
})

test('unexpected helper failures return a stable error code and preserve stderr for diagnostics', async () => {
  const temps = tempDirectoryFactory()
  let logged
  const service = new RegionScreenshotService({
    platform: 'win32',
    spawn: () => new FakeChild((child) => {
      child.stderr.write('synthetic native failure')
      child.exitCode = 7
      child.emit('exit', 7, null)
    }).start(),
    makeTempDirectory: temps.make,
    log: (message, detail) => { logged = { message, detail } },
  })

  const result = await service.capture('keep', 'hint', undefined)

  assert.deepEqual(result, { ok: true, value: { status: 'error', code: 'capture-failed' } })
  assert.match(logged.message, /code 7/)
  assert.match(logged.detail, /synthetic native failure/)
  await assert.rejects(access(temps.created[0]), { code: 'ENOENT' })
})

test('invalid PNG output is rejected rather than handed to the composer', async () => {
  const temps = tempDirectoryFactory()
  const { spawn } = successfulSpawn({ bytes: Buffer.from('not an image') })
  const service = new RegionScreenshotService({
    platform: 'win32',
    spawn,
    makeTempDirectory: temps.make,
    log: () => {},
  })

  const result = await service.capture('keep', 'hint', undefined)

  assert.deepEqual(result, { ok: true, value: { status: 'error', code: 'invalid-capture' } })
})

test('only one capture runs at a time and disposal cancels it', async () => {
  const temps = tempDirectoryFactory()
  let firstChild
  const service = new RegionScreenshotService({
    platform: 'win32',
    spawn: () => new FakeChild((child) => {
      firstChild = child
      // Stay open until dispose cancels the capture.
      child.exitCode = null
    }).start(),
    makeTempDirectory: temps.make,
    cancelGraceMs: 20,
  })

  const first = service.capture('keep', 'hint', undefined)
  await new Promise(resolve => setImmediate(resolve))
  const second = await service.capture('minimize', 'hint', undefined)
  assert.deepEqual(second, { ok: true, value: { status: 'error', code: 'busy' } })

  while (firstChild === undefined) await new Promise(resolve => setImmediate(resolve))
  await service.dispose()
  assert.deepEqual(await first, { ok: true, value: { status: 'cancelled' } })
  assert.equal(firstChild.killCalls, 1)
  await assert.rejects(access(temps.created[0]), { code: 'ENOENT' })
  assert.equal((await service.capture('keep', 'hint', undefined)).value.code, 'unavailable')
})

test('aborting a capture kills the helper and cleans up', async () => {
  const temps = tempDirectoryFactory()
  let child
  const service = new RegionScreenshotService({
    platform: 'win32',
    spawn: () => new FakeChild(value => { child = value }).start(),
    makeTempDirectory: temps.make,
    cancelGraceMs: 20,
  })
  const controller = new AbortController()

  const pending = service.capture('keep', 'hint', controller.signal)
  while (child === undefined) await new Promise(resolve => setImmediate(resolve))
  controller.abort()
  assert.deepEqual(await pending, { ok: true, value: { status: 'cancelled' } })
  assert.equal(child.killCalls, 1)
  await assert.rejects(access(temps.created[0]), { code: 'ENOENT' })
})

test('capture timeout returns a distinct error and cleans up the helper', async () => {
  const temps = tempDirectoryFactory()
  let child
  const service = new RegionScreenshotService({
    platform: 'win32',
    spawn: () => new FakeChild(value => { child = value }).start(),
    makeTempDirectory: temps.make,
    captureTimeoutMs: 25,
    cancelGraceMs: 20,
    log: () => {},
  })

  const result = await service.capture('keep', 'hint', undefined)

  assert.deepEqual(result, { ok: true, value: { status: 'error', code: 'timeout' } })
  assert.equal(child.killCalls, 1)
  await assert.rejects(access(temps.created[0]), { code: 'ENOENT' })
})

test('non-Windows hosts fail closed without creating a temp directory or spawning', async () => {
  let spawned = false
  let made = false
  const service = new RegionScreenshotService({
    platform: 'linux',
    spawn: () => { spawned = true; throw new Error('should not spawn') },
    makeTempDirectory: async () => { made = true; return tmpdir() },
  })
  assert.deepEqual(await service.capture('keep', 'hint', undefined), {
    ok: true,
    value: { status: 'error', code: 'unsupported-platform' },
  })
  assert.equal(spawned, false)
  assert.equal(made, false)
})

test('RPC handler requires an owner, a known method, and a valid request', async () => {
  let calls = 0
  const service = {
    capture: async (mode, hint, signal) => {
      calls++
      return { ok: true, value: { status: 'captured', mode, hint, signal } }
    },
  }
  const handler = createRpcHandler(service)
  const owner = { principal: { kind: 'owner' } }
  const visitor = { principal: { kind: 'visitor' } }

  const denied = await handler('capture', { mode: 'keep' }, undefined, visitor)
  assert.equal(denied.ok, false)
  assert.equal(denied.error.code, 'region-screenshot/forbidden')
  assert.equal(calls, 0)

  const unknown = await handler('takeEverything', {}, undefined, owner)
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, 'region-screenshot/not-found')
  assert.equal(calls, 0)

  const invalid = await handler('capture', { mode: 'what' }, undefined, owner)
  assert.deepEqual(invalid, { ok: true, value: { status: 'error', code: 'invalid-request' } })
  assert.equal(calls, 0)

  const signal = new AbortController().signal
  const accepted = await handler('capture', { mode: 'minimize', hint: '  hi\nthere ' }, signal, owner)
  assert.equal(accepted.value.status, 'captured')
  assert.equal(accepted.value.mode, 'minimize')
  assert.equal(accepted.value.hint, 'hi there')
  assert.equal(accepted.value.signal, signal)
  assert.equal(calls, 1)
})

test.after(async () => {
  // Every test asserts its own directory is cleaned. This is a final guard in
  // case an assertion fails before that cleanup check.
  await rm(path.join(tmpdir(), 'dsh-region-shot-*'), { recursive: true, force: true }).catch(() => {})
})
