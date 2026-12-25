<p align="center">
  <img src="icon.svg" width="88" height="88" alt="dsh-region-screenshot icon">
</p>

<h1 align="center">Region Screenshot for DeepSeek Harness</h1>

<p align="center">
  Capture a screen region from the composer's plus menu and attach it as an image, without leaving the conversation.
</p>

<p align="center">
  <a href="README.zh.md">简体中文</a> · English
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-region-screenshot"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-region-screenshot?color=cb3837"></a>
  <a href="https://github.com/LHXcoco/dsh-region-screenshot/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/LHXcoco/dsh-region-screenshot/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

## What it does

- Adds a **Screenshot** command to the DeepSeek Harness (DSH) composer's **+** menu, in the **Commands** section. `/screenshot` opens the same command.
- Opens a chooser with two adjacent options:
  - **Include DSH window** — leaves DSH where it is, so DSH itself can be part of the capture.
  - **Minimize DSH temporarily** — minimizes the DSH window, freezes the desktop behind it, and restores DSH after capture or cancellation.
- Freezes the desktop for stable selection. Drag to mark a region; the dimmed area clears inside the selection and its pixel dimensions follow the pointer. Release to confirm.
- Adds the cropped PNG to the **same conversation's composer** as a pending image attachment. Existing text and attachments are left alone.
- Does **not** send the message, touch the system clipboard, or require an extra browser screen-share dialog.

## Requirements

| Item | Requirement |
| --- | --- |
| DSH | **Desktop** app, verified on `0.3.0-rc.5` |
| Operating system | Windows 10 or Windows 11 |
| Runtime | The built-in Windows PowerShell 5.1 and .NET Framework 4.x |
| Build tools / dependencies | None for use. The repository is plain JavaScript, PowerShell, and C# source embedded in the PowerShell script. |

The Web GUI and non-Windows desktops are not supported. On a browser-based Web client the command is intentionally hidden; on other desktop operating systems it reports that the platform is unsupported.

## Install

### From npm (recommended)

1. In DSH Desktop, open **Plugins** from the sidebar and choose **Add plugin**.
2. Enter `dsh-region-screenshot` and confirm the npm registry match.
3. Make sure the new plugin row is enabled. DSH installs the bundle into the current profile; there is no build step.

The package can also be installed with standard npm tooling in a DSH profile:

```sh
npm install dsh-region-screenshot
```

After installing into a profile with npm directly, select/enable the bundle in **Plugins**. For automatic package selection and updates, install it through DSH's own **Add plugin** flow.

### From GitHub source or a release ZIP

1. Download the repository ZIP (or clone it) and extract it to a **permanent folder**. There is nothing to build and no `npm install` step.
2. In DSH Desktop, open **Plugins** from the sidebar and choose **Add plugin**.
3. Select the extracted folder that contains `package.json` and `cordis.patch.yml`.
4. Make sure the plugin row is enabled. Restart DSH if the app asks you to.

DSH installs a local bundle by linking that folder, so keep it in place after installation. To update, replace the folder contents with a newer checkout and restart/re-enable the plugin. To remove it, first disable/remove it in DSH, then delete the folder.

## Use

1. Click **+** at the bottom-left of the message composer and choose **Screenshot**, or type `/screenshot` and accept the command.
2. Choose one of the two modes in the capture chooser:

   | Choice | What happens |
   | --- | --- |
   | **Include DSH window** | DSH stays visible and the frozen frame contains it. Great for capturing DSH itself or a region that does not overlap DSH. |
   | **Minimize DSH temporarily** | DSH minimizes, the frame shows what was behind it, and DSH returns to its previous normal/maximized state afterward. Great for capturing another app. |

3. Drag over the frozen screen and release. A new `screenshot-YYYYMMDD-HHMMSS.png` thumbnail appears above the composer.
4. Review it; remove it with its **×** button if needed, add or edit text, then press Send yourself.

**Cancel at any time:** press `Esc` or right-click. A drag shorter than 2×2 pixels is also treated as a cancel. Nothing is added to the draft in these cases.

### Good to know

- The result is an **image attachment**, not text in the message body.
- Existing draft text, references, and attachments are preserved. The plugin adds only the new image.
- DSH's normal image checks still apply: accepted media types, image count per message, per-image size, total image size, and upload state. If the composer is busy or locked, the plugin reports the reason instead of modifying the draft.
- If you switch conversations while the overlay is open, the result is still addressed to the conversation that launched it.
- Only one capture overlay can run at a time. After the overlay closes, the command becomes available again.

## Privacy and security

- The full frozen desktop exists only in the capture helper's memory. Only the selected crop is written to a temporary PNG, which the Host reads and then deletes on success, cancellation, or failure.
- The cropped image crosses a **loopback-only DSH RPC channel**. The handler accepts only an admitted `owner` peer.
- The plugin adds no agent tool. An agent cannot invoke the screenshot command or consent on your behalf.
- No screenshot is written to the system clipboard. No network request is made by this plugin.
- Once added to a normal DSH draft, the image participates in DSH's existing upload and send lifecycle. It is sent only when you send the message. Review the image before sending if it contains private information.
- No plugin configuration is currently required or persisted.

## Limitations

- **Windows Desktop only**, verified against DSH `0.3.0-rc.5`. DSH is moving quickly; the command/attachment integration intentionally uses the same composer APIs that DSH's own plus-menu actions use, and a future DSH release may require an update. Unsupported composer shapes fail visibly and do not alter the draft.
- Tested on a single-display Windows setup. The helper captures the Windows virtual desktop and opts into per-monitor DPI awareness v2, but multi-monitor and mixed-DPI configurations have not yet been exercised on physical hardware. Please include display layout details in an issue if you find an edge case.
- There is no annotation, scrolling capture, OCR, image editing, global hotkey, or automatic clipboard copy.
- The helper uses the built-in Windows PowerShell/.NET runtime. First use can take a moment while Windows loads those components.

## Development

Requires Node.js 20.11 or newer for checks and tests. The plugin itself has no npm dependencies.

```sh
npm run check   # manifest, metadata, icon, client syntax, Host export, patch
npm test        # Host service tests + Client command/attachment tests
npm run verify  # both
```

The tests avoid launching the real overlay. The real helper is validated through manual interaction on Windows; see [docs/DESIGN.md](docs/DESIGN.md) for the architecture, state machine, and verification notes.

### Repository layout

```text
dsh-region-screenshot/
├─ client.js                     # DSH Client command, two-choice popup, composer attachment
├─ index.js                      # DSH Host glue: helper service + owner-only RPC
├─ host/screenshot-service.js    # Validate, spawn, time out, cancel, clean up, encode PNG as bytes
├─ native/region-capture.ps1     # Built-in PowerShell entry
├─ native/RegionCapture.cs       # Zero-dependency WinForms capture overlay and window restore
├─ locale/{en,zh}.json           # Plugin Manager metadata and descriptions
├─ tests/                        # Node tests for Host and Client behavior
├─ scripts/check-package.mjs     # Release/package integrity check
├─ docs/DESIGN.md                # Architecture and maintenance notes
├─ .github/workflows/ci.yml      # Windows CI
├─ icon.svg
├─ cordis.patch.yml
├─ package.json
├─ CHANGELOG.md
└─ LICENSE (MIT)
```

### Publishing a release

1. Update the version in `package.json`, add the matching entry to `CHANGELOG.md`, and run `npm run verify`.
2. Run `npm pack --dry-run` to review the files that will be published.
3. Publish to npm with `npm publish --access public` (or with `--provenance` from a supported CI environment).
4. Commit the release, create a matching tag (`vX.Y.Z`), push it to `https://github.com/LHXcoco/dsh-region-screenshot`, and publish GitHub release notes.
5. GitHub Actions runs `npm run check` and `npm test` on Windows for every push and pull request.

## License

[MIT](LICENSE). The icon is original artwork included with this project.
