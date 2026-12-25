# Design and maintenance notes

This document explains how the plugin is put together, which DSH contracts it
uses, and what was verified. It is aimed at contributors and future maintainers.

## Overview

The plugin is a local DSH bundle with two runtime halves and one native helper:

```text
DSH Web GUI (Client)                         DSH Host process (Windows)
┌──────────────────────────────┐             ┌───────────────────────────────┐
│ + menu → Screenshot          │             │ RegionScreenshotService       │
│   ├─ Include DSH window      │  RPC        │   single-flight state         │
│   └─ Minimize DSH temporarily│ ───────────▶│   temp dir + timeout + cancel │
│                              │  /dsh-region│   PNG bytes ◀──┐              │
│ existing image intake ◀──────┼─────────────┤                │              │
└──────────────────────────────┘             └────────────────┼──────────────┘
                                                              │ temp PNG
                                                   ┌──────────┴──────────┐
                                                   │ region-capture.ps1  │
                                                   │ WinForms overlay    │
                                                   │ + window restore    │
                                                   └─────────────────────┘
```

Everything stays on the same Windows machine. The Host opens no listening
socket for this feature; it registers one channel on DSH Connection's existing
authenticated `/api` transport.

## Files and responsibilities

| File | Responsibility |
| --- | --- |
| `client.js` | Registers the Client command and two-choice popup. Preflights the composer, invokes the RPC, builds a `File`, and hands it to DSH's normal image intake. Localizes all visible text. |
| `index.js` | Host glue. Creates the service, owns its disposal, and registers the RPC handler under `/dsh-region-screenshot`. |
| `host/screenshot-service.js` | Pure, testable helper orchestration: request validation, single-flight execution, secure temp directories, child spawning, graceful cancellation/hard-kill fallback, response framing, PNG parsing. |
| `native/region-capture.ps1` | Loads WinForms/Drawing and compiles `RegionCapture.cs`, then calls `RegionCapture.Run`. |
| `native/RegionCapture.cs` | Freezes the virtual desktop, paints the selection layer, saves the crop, and restores a minimized DSH window in `finally`. |
| `tests/host.test.mjs` | Tests service behavior with a fake child and temporary directories. No overlay is shown. |
| `tests/client.test.mjs` | Loads the actual `client.js` with a mocked DSH Client context. Exercises command registration and the capture/attachment state machine. |
| `scripts/check-package.mjs` | Fails on missing release files, invalid metadata, malformed icon, syntax errors, or broken Host exports. |

## Client extension points

The command is registered with `ctx.commandUi.register({ name: 'screenshot',
ui: { kind: 'popupSelect', ... } })`. A `popupSelect` is a built-in DSH command
UI kind: choosing the row opens a second chooser without submitting a message
or writing a slash command into the draft. Its options are exactly:

- `keep` — include DSH's current visible window.
- `minimize` — temporarily minimize DSH and restore it afterward.

This was chosen over registering two independent action rows because it keeps
the plus menu clean and literally presents the two choices only after clicking
Screenshot. Because the command is a Client contribution, DSH places it in its
existing **Commands** group and also allows `/screenshot`. There is no supported
plugin API to insert a row into the built-in **Add** group.

### Composer attachment path

After a successful RPC, the Client:

1. Constructs `new File([bytes], name, { type: 'image/png' })`.
2. Checks the session's `imageLimits` projection and current image drafts when
   available, so an obvious count/byte/type violation is rejected before a draft
   is created.
3. Calls `ctx.conversation.createDrafts(sessionId, [file], ordinary)`.
   `ordinary` is true for normal sessions and false for subagent continuations;
   that is the same rule DSH's file intake uses.
4. Calls `SessionInput.addAttachments(ids)` on the input facade for the original
   session scope.
5. If insertion is refused, calls `releaseDraftAttachments` and reports the
   reason. It never edits the document text.

The public command, locale, sessions, and RPC services are used first. The
composer calls above mirror DSH 0.3.0-rc.5's own plus-menu File action
(`dsh-client-ui-conversation/src/client/apply.ts`). `createDrafts`,
`releaseDraftAttachments`, and the runtime `draftAttachments` map are not part
of the public `IConversation` TypeScript interface. They are feature-detected
by the try/catch path and may need adjustment after a DSH upgrade. A failure
leaves the draft unchanged and tells the user. Keep this coupling in mind when
reviewing new DSH versions.

### Timing and concurrency

- The `capturing` flag is set before any await. A second choice reports busy
  without starting another helper.
- `popupSelect` awaits the value returned by `onSelect` before closing its
  chooser. `onSelect` therefore returns synchronously after setting `capturing`
  and launching an internal async task; it never returns the capture promise.
  The task waits for two animation frames and 120 ms before starting the native
  helper, so the dismissed chooser and clean composer are painted before the
  desktop is frozen. No popup, "Applying…" state, or success banner is present
  in a keep-window screenshot.
- Successful attachment deliberately posts no composer notice: the thumbnail
  is the feedback. On reload, and again when a capture starts, the Client
  clears only the exact retired 0.1.0 success notice from loaded sessions; any
  unrelated composer notice is left untouched.
- The composer phase is checked before capture and again when adding the image.
  Busy admission phases are `adjudicating`, `submitting`, and `sending`.
- The target is captured from the command's session argument. No global active
  session is consulted when the image arrives.

## Local RPC protocol

Channel: `/dsh-region-screenshot`

Endpoint: `capture`

Request payload:

```json
{ "mode": "keep", "hint": "Drag to capture a region  •  Esc to cancel" }
```

`mode` must be `keep` or `minimize`. The optional hint is stripped of control
characters, newlines/tabs become spaces, and it is capped at 160 characters.
The Host substitutes its own default when the hint is empty.

The handler requires `peer.principal.kind === 'owner'`; other principals receive
the structured error `region-screenshot/forbidden`. Unknown endpoints return
`region-screenshot/not-found`. Invalid payloads return a normal result with
`status: "error", code: "invalid-request"`.

Successful capture result on the wire:

```json
{
  "ok": true,
  "value": {
    "status": "captured",
    "name": "screenshot-20261225-230839.png",
    "width": 600,
    "height": 210,
    "bytes": null
  },
  "attachments": [{ "path": ["bytes"], "bytes": "<PNG as a Uint8Array>" }]
}
```

DSH Connection turns the byte attachment into a multipart part and restores it
as a `Uint8Array` at `result.value.bytes` in the browser. Cancel is
`{ ok: true, value: { status: "cancelled" } }`. Expected failures are
`{ ok: true, value: { status: "error", code } }`, allowing the Client to show a
localized message without treating normal cancellation as an exception.

Error codes emitted by the service include `unsupported-platform`, `busy`,
`unavailable`, `invalid-request`, `temporary-directory-failed`,
`helper-start-failed`, `capture-failed`, `invalid-capture`, `capture-read-failed`,
`capture-too-large`, and `timeout`.

## Native capture helper

The Host spawns:

```text
powershell.exe -NoLogo -NoProfile -NonInteractive -STA -ExecutionPolicy Bypass
  -File native/region-capture.ps1
  -Mode keep|minimize -OutputPath <temp>/region.png -Hint <text>
  -CancelPath <temp>/cancel -ParentPid <host pid>
```

It is started without a shell, with `windowsHide: true`, and receives no user
text other than the sanitized hint. The helper is an external process so a
native fault cannot block the Host event loop. PowerShell is built into
Windows; `RegionCapture.cs` uses only `System.Windows.Forms`, `System.Drawing`,
and `System.Runtime.InteropServices`.

### State flow

1. The helper requests per-monitor DPI awareness v2 before any window exists
   (with fallback to system DPI awareness), enables visual styles, and sets
   compatible text rendering before constructing the first WinForms control.
2. In `minimize` mode, it records the foreground window's placement, calls
   `ShowWindowAsync(SW_MINIMIZE)`, and waits 360 ms for the animation/repaint.
   In `keep` mode this step is skipped.
3. It captures `SystemInformation.VirtualScreen` with `CopyFromScreen` into an
   in-memory bitmap inside a borderless topmost 100%-virtual-screen WinForms
   window. The form grabs focus before the user can drag.
4. Mouse down (left) anchors a selection; dragging updates it; mouse up closes
   the form. Pressing Escape, pressing the right mouse button, or closing the
   form sets the cancel path. The crop must be at least 2×2 pixels.
5. `Run` crops with `Bitmap.Clone` and saves PNG. `finally` restores the saved
   target placement: `SW_SHOWMAXIMIZED` if it was maximized, otherwise
   `SW_RESTORE`, followed by `SetForegroundWindow`.

Exit codes are `0` = PNG written, `2` = cancelled, `1` = failure with details
on stderr. The Host logs stderr (bounded) to its console for diagnostics.

### Cancellation, timeout, and cleanup

- The service creates a unique temporary directory with `mkdtemp` under the
  system temp directory (`dsh-region-shot-*`).
- It writes a cancel marker into that directory when the caller aborts, the
  plugin disposes, or the 10-minute cap expires. The form's 250 ms watchdog
  sees the marker and closes normally, so `finally` can restore DSH.
- If the helper does not exit within a 3-second grace period, or the marker
  cannot be written, the Host kills it and still resolves the request. A
  timeout is reported as `timeout`; explicit abort/dispose returns cancelled.
- The watchdog also closes the form and restores DSH if the parent process
  disappears.
- The service removes the whole temporary directory in every terminal path.
  It clears its timers and abort listener, and releases the single-flight slot.
- A successful response has no timeout or temporary file outstanding when the
  Client receives it. PNG dimensions come from the IHDR chunk and output is
  capped at 64 MiB.

## Verification record

Verified interactively on the packaged DSH Desktop app against `0.3.0-rc.5` on
Windows:

- The plus menu shows **截图 screenshot** under **指令**; activating it opens the
  adjacent two-row chooser with **包含 DSH 窗口** and **临时最小化 DSH**.
- **包含 DSH 窗口** left DSH visible, froze the desktop with a dimmed mask, and
  a drag added a PNG thumbnail. A toast was initially shown on success; it was
  removed because it could be captured by the next frozen frame — the thumbnail
  is sufficient feedback.
- In 0.1.1 the mode chooser was verified to close before the native selection
  overlay appeared, and a successful 0.1.1 build left no success banner above
  the composer. The persistent banner established by 0.1.0 is removed on
  reload for loaded sessions.
- `Esc` and right-click each closed the overlay without adding an attachment;
  the Host result was `{ status: "cancelled" }` and the temp directory was
  removed.
- **临时最小化 DSH** produced a frame without DSH. After selecting a desktop
  region, the original DSH window bounds were restored and the image appeared
  in the original composer. The test attachment was then removed.
- Pressing `Esc` in minimize mode restored DSH without adding an attachment.
  Disabling the plugin while a minimize-mode overlay was open also closed the
  helper through the cancel marker and restored DSH; the plugin was re-enabled
  afterward.
- During development, two real defects were found and fixed: WinForms requires
  `SetCompatibleTextRenderingDefault` before constructing a window; and
  stopping a helper had to actually resolve its pending promise. Regression
  tests cover both the service state machine and the Client attachment path.

Multimonitor and mixed-DPI hardware was not available for verification. The
implementation includes virtual-desktop capture, per-monitor DPI awareness, and
raw coordinate handling, but that remains a best-effort area until tested.
