# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and releases use
[Semantic Versioning](https://semver.org/).

## [0.1.1] - 2026-12-26

### Distribution

- Published as `dsh-region-screenshot@0.1.1` on npm for installation by
  `npm install dsh-region-screenshot` or DSH's **Add plugin** flow.
- Source, issues, release notes, and CI live at
  <https://github.com/LHXcoco/dsh-region-screenshot>.

### Fixed

- Dismiss the screenshot-mode chooser immediately when a mode is selected.
  The native capture now starts after the `popupSelect` callback returns, so
  the chooser can no longer be frozen into a keep-window screenshot or remain
  visible with an "Applying…" state during selection.
- Stop showing the sticky success notice after a screenshot is attached. Only
  the image thumbnail is used as success feedback. A retired notice left by
  version 0.1.0 is also cleared for loaded sessions when the plugin reloads.

### Tests

- Added coverage for immediate popup dismissal, no success notice, and removal
  of the retired notice without touching unrelated notices.

## [0.1.0] - 2026-12-25

### Added

- A **Screenshot** command in the DeepSeek Harness composer's plus menu, with
  two adjacent, keyboard-accessible choices: **Include DSH window** and
  **Minimize DSH temporarily**.
- A Windows desktop capture helper: freezes the screen, dims the area outside
  the selection, shows dimensions while dragging, supports Escape/right-click
  cancellation, and crops the chosen region to PNG.
- Automatic restore of the previous DSH window state after minimize mode,
  including cancellation, failure, and helper exit.
- Attachment of the PNG through DSH's existing image intake, upload, preview,
  limit checks, and send path. Existing draft text and attachments stay intact,
  and nothing is sent automatically.
- Owner-only local RPC, single-capture guard, original-session binding,
  cleanup on cancellation/disposal, and localized Chinese and English UI.
- Repository documentation, metadata, original icon, MIT license, package
  checks, and Node tests for Host and Client logic.
