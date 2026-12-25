import assert from 'node:assert/strict'
import test from 'node:test'

let definition
globalThis.window = {
  __ModuleLoader__: {
    load(value) {
      definition = value
    },
  },
}
await import('../client.js')

const ReactStub = {
  createElement(type, props, ...children) {
    return { type, props, children }
  },
}
const plugin = definition.factory((id) => {
  if (id === 'react') return ReactStub
  throw new Error(`unexpected module: ${id}`)
})

// The popup closes asynchronously; the client paints two frames and waits
// 120 ms before freezing the desktop. Call frames immediately in unit tests.
globalThis.requestAnimationFrame = (callback) => {
  callback()
  return 1
}
globalThis.__DSH_HOST_PATHS__ = {}

const SESSION = { sessionId: 'session-test' }
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x03,
])

function makeHarness(options = {}) {
  const state = {
    cleanups: [],
    notices: [],
    rpcCalls: [],
    draftCalls: [],
    addCalls: [],
    releaseCalls: [],
    files: undefined,
    signals: [],
  }
  const noticesState = { value: options.legacyNotice ?? null }
  const existingDraft = new Map((options.existingAttachments ?? []).map(item => [item.id, item]))
  const inputState = {
    attachmentIds: (options.existingAttachments ?? []).map(item => item.id),
    phase: options.phase ?? 'plain',
  }
  const input = {
    state: { getSnapshot: () => inputState },
    addAttachments(ids) {
      state.addCalls.push(ids)
      if (options.refuseAdd === true) return false
      inputState.attachmentIds.push(...ids)
      return true
    },
    notify(level, text) {
      state.notices.push({ level, text })
    },
    notices: {
      getSnapshot: () => noticesState.value,
      set: (value) => { noticesState.value = value },
    },
  }
  const scope = { name: 'session-scope' }
  const limits = options.limits
  const binding = options.noBinding === true ? undefined : {
    session: {
      getSnapshot: () => ({ subagent: options.subagent === true ? { id: 'child' } : null }),
      projections: {
        faceOf: (name) => name === 'imageLimits'
          ? { getSnapshot: () => limits }
          : undefined,
      },
    },
  }
  const rpc = options.rpc ?? (async () => captureResult())

  let contribution
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') state.cleanups.push(cleanup)
      return cleanup
    },
    locale: {
      register() {
        return () => {}
      },
      bind() {
        return (key) => key
      },
    },
    sessions: {
      binding: (id) => id === SESSION.sessionId ? binding : undefined,
      scope: (id) => id === SESSION.sessionId ? scope : undefined,
      list: {
        getSnapshot: () => ({ ids: [SESSION.sessionId] }),
        subscribe: () => () => {},
      },
    },
    conversation: {
      draftAttachments: existingDraft,
      input: { for: (value) => value === scope ? input : undefined },
      createDrafts(sessionId, files, uploadImages) {
        state.draftCalls.push({ sessionId, files, uploadImages })
        state.files = files
        return files.map((file, index) => ({ id: `draft-${index}`, file }))
      },
      releaseDraftAttachments(drafts) {
        state.releaseCalls.push(drafts)
      },
    },
    connection: {
      rpc: {
        async call(...args) {
          state.rpcCalls.push(args)
          state.signals.push(args[3])
          return rpc(...args)
        },
      },
    },
    commandUi: {
      register(value) {
        contribution = value
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  return { state, contribution, inputState, noticesState }
}

function captureResult(overrides = {}) {
  return {
    ok: true,
    value: {
      status: 'captured',
      name: 'screenshot-20261225-120000.png',
      width: 2,
      height: 3,
      bytes: PNG_BYTES,
      ...overrides,
    },
  }
}

async function waitFor(predicate, message = 'condition') {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > 2_000) throw new Error(`Timed out waiting for ${message}`)
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

async function choose(contribution, state, option = 'keep', session = SESSION) {
  const prior = {
    rpc: state.rpcCalls.length,
    draft: state.draftCalls.length,
    add: state.addCalls.length,
    notices: state.notices.length,
  }
  const returned = contribution.ui.onSelect({ id: option }, session)
  assert.equal(returned, undefined, 'popupSelect must not await the capture')
  await waitFor(() => contribution.available(session)
    && (state.rpcCalls.length > prior.rpc
      || state.draftCalls.length > prior.draft
      || state.addCalls.length > prior.add
      || state.notices.length > prior.notices), `${option} capture to settle`)
}

test('registers a popup named screenshot with adjacent keep and minimize choices', async () => {
  const { contribution } = makeHarness()
  assert.equal(contribution.name, 'screenshot')
  assert.equal(contribution.ui.kind, 'popupSelect')
  assert.equal(contribution.label(), 'command.label')
  assert.equal(contribution.description(), 'command.description')
  assert.equal(contribution.available(SESSION), true)
  const options = await contribution.ui.options(SESSION, new AbortController().signal)
  assert.deepEqual(options.map(option => option.id), ['keep', 'minimize'])
  assert.deepEqual(options.map(option => option.label), ['mode.keep.label', 'mode.minimize.label'])
  assert.deepEqual(options.map(option => option.detail), ['mode.keep.detail', 'mode.minimize.detail'])
  assert.ok(options.every(option => option.group.name === 'mode' && option.group.label === 'popup.group'))
  assert.deepEqual(contribution.ui.searchLabels(), {
    placeholder: 'popup.placeholder',
    empty: 'popup.empty',
    noResults: 'popup.noResults',
  })
  assert.equal(contribution.available({ sessionId: 'unknown' }), false)
})

test('the browser-based Web client does not expose region capture', async () => {
  const previous = globalThis.__DSH_HOST_PATHS__
  delete globalThis.__DSH_HOST_PATHS__
  try {
    const { contribution, state } = makeHarness()
    assert.equal(contribution.available(SESSION), false)
    assert.equal(contribution.ui.onSelect({ id: 'keep' }, SESSION), undefined)
    await waitFor(() => state.notices.length === 1, 'unsupported notice')
    assert.deepEqual(state.notices, [{ level: 'error', text: 'notice.unsupported' }])
    assert.equal(state.rpcCalls.length, 0)
  } finally {
    globalThis.__DSH_HOST_PATHS__ = previous
  }
})

test('keep mode captures a PNG with the existing image uploader and preserves the draft', async () => {
  const { state, contribution } = makeHarness()
  const returned = contribution.ui.onSelect({ id: 'keep' }, SESSION)
  assert.equal(returned, undefined, 'popupSelect closes immediately')
  assert.equal(state.rpcCalls.length, 0, 'capture starts only after the chooser callback returns')
  assert.equal(contribution.available(SESSION), false)
  await waitFor(() => contribution.available(SESSION) && state.draftCalls.length === 1, 'keep capture to settle')

  assert.equal(state.rpcCalls.length, 1)
  const [channel, endpoint, payload, signal] = state.rpcCalls[0]
  assert.equal(channel, '/dsh-region-screenshot')
  assert.equal(endpoint, 'capture')
  assert.deepEqual(payload, { mode: 'keep', hint: 'hint.keep' })
  assert.ok(signal instanceof AbortSignal)
  assert.equal(state.draftCalls.length, 1)
  const { sessionId, files, uploadImages } = state.draftCalls[0]
  assert.equal(sessionId, SESSION.sessionId)
  assert.equal(uploadImages, true)
  assert.equal(files.length, 1)
  assert.ok(files[0] instanceof File)
  assert.equal(files[0].name, 'screenshot-20261225-120000.png')
  assert.equal(files[0].type, 'image/png')
  assert.equal(files[0].size, PNG_BYTES.byteLength)
  assert.deepEqual(state.addCalls, [['draft-0']])
  assert.deepEqual(state.notices, [])
  assert.deepEqual(state.releaseCalls, [])
  assert.equal(state.files, files)
})

test('minimize mode reaches the same capture path with its own hint', async () => {
  const { state, contribution } = makeHarness()
  await choose(contribution, state, 'minimize')
  assert.deepEqual(state.rpcCalls[0][2], { mode: 'minimize', hint: 'hint.minimize' })
  assert.equal(state.addCalls.length, 1)
})

test('a child continuation sends the PNG inline instead of staging an image upload', async () => {
  const { state, contribution } = makeHarness({ subagent: true })
  await choose(contribution, state)
  assert.equal(state.draftCalls[0].uploadImages, false)
})

test('cancellation changes nothing and shows no notice', async () => {
  const { state, contribution } = makeHarness({
    rpc: async (...args) => {
      return { ok: true, value: { status: 'cancelled' } }
    },
  })
  await choose(contribution, state)
  assert.deepEqual(state.notices, [])
  assert.equal(state.draftCalls.length, 0)
  assert.equal(state.addCalls.length, 0)
})

test('business errors are mapped to localized notices and never create drafts', async () => {
  for (const [code, notice] of [
    ['unsupported-platform', 'notice.unsupported'],
    ['busy', 'notice.busy'],
    ['timeout', 'notice.timeout'],
    ['invalid-capture', 'notice.failed'],
  ]) {
    const { state, contribution } = makeHarness({
      rpc: async (...args) => {
        return { ok: true, value: { status: 'error', code } }
      },
    })
    await choose(contribution, state)
    assert.deepEqual(state.notices, [{ level: 'error', text: notice }])
    assert.equal(state.draftCalls.length, 0)
  }
})

test('transport failures and malformed image results fail visibly without adding a draft', async () => {
  const failing = makeHarness({
    rpc: async () => {
      throw new Error('offline')
    },
  })
  const originalError = console.error
  console.error = () => {}
  try {
    await choose(failing.contribution, failing.state)
  } finally {
    console.error = originalError
  }
  assert.deepEqual(failing.state.notices, [{ level: 'error', text: 'notice.unavailable' }])

  const malformed = makeHarness({
    rpc: async () => ({ ok: true, value: { status: 'captured', name: '../evil.png', bytes: 'not bytes' } }),
  })
  await choose(malformed.contribution, malformed.state)
  assert.deepEqual(malformed.state.notices, [{ level: 'error', text: 'notice.failed' }])
  assert.equal(malformed.state.draftCalls.length, 0)
})

test('only one capture can run, and a second choice reports busy', async () => {
  let finish
  const pending = new Promise((resolve) => { finish = resolve })
  let calls = 0
  const { state, contribution } = makeHarness({
    rpc: async (...args) => {
      calls++
      return pending
    },
  })
  assert.equal(contribution.ui.onSelect({ id: 'keep' }, SESSION), undefined)
  assert.equal(contribution.ui.onSelect({ id: 'minimize' }, SESSION), undefined)
  assert.deepEqual(state.notices, [{ level: 'info', text: 'notice.busy' }])
  while (calls === 0) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(calls, 1)
  finish({ ok: true, value: { status: 'cancelled' } })
  await waitFor(() => contribution.available(SESSION), 'first capture to settle')
  assert.equal(contribution.available(SESSION), true)
})

test('a busy composer is rejected before the helper opens a screenshot overlay', async () => {
  const { state, contribution } = makeHarness({ phase: 'sending' })
  await choose(contribution, state)
  assert.deepEqual(state.notices, [{ level: 'error', text: 'notice.attachmentRefused' }])
  assert.equal(state.rpcCalls.length, 0)
  assert.equal(state.draftCalls.length, 0)
})

test('image limits and refused attachment insertion keep the draft unchanged', async () => {
  const existingFile = new File([new Uint8Array(4)], 'existing.png', { type: 'image/png' })
  const existing = { kind: 'image', id: 'existing', file: existingFile }
  const cases = [
    {
      limits: { mediaTypes: ['image/jpeg'], maxImagesPerMessage: 5, maxImageBytes: 100, maxMessageImageBytes: 100 },
      expected: 'notice.imageUnsupported',
    },
    {
      limits: { mediaTypes: ['image/png'], maxImagesPerMessage: 1, maxImageBytes: 100, maxMessageImageBytes: 100 },
      expected: 'notice.imageCount',
      attachments: [existing],
    },
    {
      limits: { mediaTypes: ['image/png'], maxImagesPerMessage: 5, maxImageBytes: 4, maxMessageImageBytes: 100 },
      expected: 'notice.imageBytes',
    },
    {
      limits: { mediaTypes: ['image/png'], maxImagesPerMessage: 5, maxImageBytes: 100, maxMessageImageBytes: 5 },
      expected: 'notice.imageTotal',
      attachments: [existing],
    },
    { refuseAdd: true, expected: 'notice.attachmentRefused' },
  ]
  for (const item of cases) {
    const { state, contribution } = makeHarness({
      limits: item.limits,
      existingAttachments: item.attachments,
      refuseAdd: item.refuseAdd,
    })
    await choose(contribution, state)
    assert.deepEqual(state.notices, [{ level: 'error', text: item.expected }])
    if (item.refuseAdd === true) {
      assert.equal(state.releaseCalls.length, 1)
      assert.equal(state.releaseCalls[0][0].id, 'draft-0')
    } else {
      assert.equal(state.draftCalls.length, 0)
    }
  }
})

test('plugin disposal aborts an in-flight capture signal', async () => {
  let finish
  const pending = new Promise((resolve) => { finish = resolve })
  const { state, contribution } = makeHarness({
    rpc: async (...args) => {
      return pending
    },
  })
  assert.equal(contribution.ui.onSelect({ id: 'keep' }, SESSION), undefined)
  await waitFor(() => state.signals.length === 1, 'capture signal')
  assert.equal(state.signals.length, 1)
  for (const cleanup of state.cleanups) cleanup()
  assert.equal(state.signals[0].aborted, true)
  finish({ ok: true, value: { status: 'cancelled' } })
  await waitFor(() => contribution.available(SESSION), 'aborted capture to settle')
})

test('a retired success notice is cleared on load, while unrelated notices are untouched', () => {
  const retired = makeHarness({
    legacyNotice: { level: 'info', text: '截图已添加到输入框', seq: 4 },
  })
  assert.equal(retired.noticesState.value, null)
  const unrelated = makeHarness({
    legacyNotice: { level: 'info', text: '另一条提示', seq: 5 },
  })
  assert.deepEqual(unrelated.noticesState.value, { level: 'info', text: '另一条提示', seq: 5 })
})
