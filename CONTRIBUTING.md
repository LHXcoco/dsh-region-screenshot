# Contributing

Thanks for helping improve Region Screenshot for DeepSeek Harness.

1. Open an issue for bugs and substantial UI changes. Include your Windows
   version, DSH version, display layout (count, resolution, scaling), and the
   exact menu label you selected.
2. Fork the repository, create a focused branch, and keep changes small.
3. Run `npm run verify` with Node.js 20.11 or newer.
4. For changes to the native helper, compile `native/RegionCapture.cs` with
   Windows PowerShell and test both modes, Escape/right-click cancellation, a
   busy composer, and restore after minimize on a real DSH Desktop instance.
   Unit tests do not open the overlay.

When reporting a screenshot-related problem, do not attach a capture that
contains private information. A description or a redacted image is enough.

Code should preserve these invariants:

- never send a message automatically;
- never replace or reorder existing draft text or attachments;
- never touch the system clipboard;
- never expose capture to an agent tool or to a non-owner RPC peer;
- always restore a temporarily minimized DSH window and remove temporary files.
