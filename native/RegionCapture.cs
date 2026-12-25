using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace DshRegionScreenshot
{
    public static class RegionCapture
    {
        private const int ExitCaptured = 0;
        private const int ExitFailed = 1;
        private const int ExitCancelled = 2;

        public static int Run(string mode, string outputPath, string hint, int parentPid, string cancelPath)
        {
            IntPtr targetWindow = IntPtr.Zero;
            bool minimizedTarget = false;
            NativeMethods.WINDOWPLACEMENT placement = new NativeMethods.WINDOWPLACEMENT();
            placement.length = Marshal.SizeOf(typeof(NativeMethods.WINDOWPLACEMENT));

            try
            {
                EnableDpiAwareness();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                if (string.Equals(mode, "minimize", StringComparison.Ordinal))
                {
                    targetWindow = NativeMethods.GetForegroundWindow();
                    if (targetWindow == IntPtr.Zero)
                    {
                        Console.Error.WriteLine("No foreground window is available to minimize.");
                        return ExitFailed;
                    }

                    NativeMethods.GetWindowPlacement(targetWindow, ref placement);
                    if (!NativeMethods.ShowWindowAsync(targetWindow, NativeMethods.SW_MINIMIZE))
                    {
                        Console.Error.WriteLine("The foreground window could not be minimized.");
                        return ExitFailed;
                    }
                    minimizedTarget = true;
                    // Let the minimize animation finish before freezing the desktop.
                    Thread.Sleep(360);
                }

                using (CaptureForm form = new CaptureForm(hint, parentPid, cancelPath))
                {
                    Application.Run(form);

                    if (form.Cancelled || form.Selection.Width < 2 || form.Selection.Height < 2)
                    {
                        return ExitCancelled;
                    }

                    using (Bitmap crop = form.Screenshot.Clone(form.Selection, PixelFormat.Format32bppArgb))
                    {
                        crop.Save(outputPath, ImageFormat.Png);
                    }
                    return ExitCaptured;
                }
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.ToString());
                return ExitFailed;
            }
            finally
            {
                if (minimizedTarget && NativeMethods.IsWindow(targetWindow))
                {
                    int restoreCommand = placement.showCmd == NativeMethods.SW_SHOWMAXIMIZED
                        ? NativeMethods.SW_SHOWMAXIMIZED
                        : NativeMethods.SW_RESTORE;
                    NativeMethods.ShowWindowAsync(targetWindow, restoreCommand);
                    NativeMethods.SetForegroundWindow(targetWindow);
                }
            }
        }

        private static void EnableDpiAwareness()
        {
            try
            {
                // Per-monitor v2 keeps WinForms coordinates in physical pixels on mixed-DPI desktops.
                if (NativeMethods.SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    return;
                }
            }
            catch (EntryPointNotFoundException)
            {
                // Windows versions before 10 1703 fall through to system DPI awareness.
            }
            catch (DllNotFoundException)
            {
            }
            NativeMethods.SetProcessDPIAware();
        }
    }

    internal sealed class CaptureForm : Form
    {
        private readonly Bitmap screenshot;
        private readonly string hint;
        private readonly int parentPid;
        private readonly string cancelPath;
        private readonly Font hintFont;
        private readonly Font sizeFont;
        private Point dragStart;
        private Point dragCurrent;
        private bool dragging;
        private Rectangle selection;
        private bool hasSelection;
        private bool cancelled;
        private System.Windows.Forms.Timer watchdog;

        public Rectangle Selection
        {
            get { return selection; }
        }

        public bool Cancelled
        {
            get { return cancelled; }
        }

        public Bitmap Screenshot
        {
            get { return screenshot; }
        }

        public CaptureForm(string hint, int parentPid, string cancelPath)
        {
            this.hint = string.IsNullOrWhiteSpace(hint) ? "Drag to capture a region  •  Esc to cancel" : hint;
            this.parentPid = parentPid;
            this.cancelPath = cancelPath ?? "";
            Text = "Region screenshot";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            TopMost = true;
            KeyPreview = true;
            AutoScaleMode = AutoScaleMode.None;
            Cursor = Cursors.Cross;
            BackColor = Color.Black;
            DoubleBuffered = true;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);

            Rectangle virtualScreen = SystemInformation.VirtualScreen;
            Bounds = virtualScreen;

            screenshot = new Bitmap(virtualScreen.Width, virtualScreen.Height, PixelFormat.Format32bppPArgb);
            using (Graphics screenGraphics = Graphics.FromImage(screenshot))
            {
                screenGraphics.CopyFromScreen(
                    virtualScreen.Left,
                    virtualScreen.Top,
                    0,
                    0,
                    virtualScreen.Size,
                    CopyPixelOperation.SourceCopy);
            }

            hintFont = new Font("Microsoft YaHei UI", 10f, FontStyle.Regular, GraphicsUnit.Point);
            sizeFont = new Font("Segoe UI", 9f, FontStyle.Regular, GraphicsUnit.Point);

            if (parentPid > 0 || this.cancelPath.Length > 0)
            {
                watchdog = new System.Windows.Forms.Timer();
                watchdog.Interval = 250;
                watchdog.Tick += delegate
                {
                    if (this.cancelPath.Length > 0 && File.Exists(this.cancelPath))
                    {
                        cancelled = true;
                        watchdog.Stop();
                        Close();
                        return;
                    }
                    try
                    {
                        Process.GetProcessById(parentPid);
                    }
                    catch (ArgumentException)
                    {
                        cancelled = true;
                        Close();
                    }
                };
                watchdog.Start();
            }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            BringToFront();
            NativeMethods.FocusWindow(Handle);
            Activate();
            Focus();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!hasSelection && !cancelled && e.CloseReason == CloseReason.UserClosing)
            {
                cancelled = true;
            }
            base.OnFormClosing(e);
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            if (watchdog != null)
            {
                watchdog.Stop();
                watchdog.Dispose();
            }
            hintFont.Dispose();
            sizeFont.Dispose();
            base.OnFormClosed(e);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Right)
            {
                cancelled = true;
                Close();
                return;
            }
            if (e.Button != MouseButtons.Left)
            {
                return;
            }
            dragStart = e.Location;
            dragCurrent = e.Location;
            dragging = true;
            hasSelection = false;
            Capture = true;
            Invalidate();
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (!dragging)
            {
                return;
            }
            dragCurrent = e.Location;
            selection = NormalizeSelection(dragStart, dragCurrent, ClientSize);
            hasSelection = true;
            Invalidate();
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (!dragging || e.Button != MouseButtons.Left)
            {
                return;
            }
            dragging = false;
            Capture = false;
            selection = NormalizeSelection(dragStart, e.Location, ClientSize);
            if (selection.Width < 2 || selection.Height < 2)
            {
                cancelled = true;
            }
            hasSelection = selection.Width >= 2 && selection.Height >= 2;
            Close();
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Escape)
            {
                cancelled = true;
                e.Handled = true;
                Close();
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            Graphics graphics = e.Graphics;
            graphics.CompositingMode = CompositingMode.SourceOver;
            graphics.DrawImageUnscaled(screenshot, 0, 0);

            Rectangle full = new Rectangle(0, 0, ClientSize.Width, ClientSize.Height);
            Rectangle active = hasSelection ? Rectangle.Intersect(selection, full) : Rectangle.Empty;
            bool hasVisibleSelection = active.Width >= 2 && active.Height >= 2;
            using (SolidBrush dim = new SolidBrush(Color.FromArgb(hasVisibleSelection ? 116 : 86, 8, 13, 28)))
            {
                if (!hasVisibleSelection)
                {
                    graphics.FillRectangle(dim, full);
                }
                else
                {
                    graphics.FillRectangle(dim, 0, 0, ClientSize.Width, active.Top);
                    graphics.FillRectangle(dim, 0, active.Bottom, ClientSize.Width, ClientSize.Height - active.Bottom);
                    graphics.FillRectangle(dim, 0, active.Top, active.Left, active.Height);
                    graphics.FillRectangle(dim, active.Right, active.Top, ClientSize.Width - active.Right, active.Height);
                }
            }

            if (hasVisibleSelection)
            {
                using (Pen outer = new Pen(Color.FromArgb(245, 255, 255, 255), 3f))
                using (Pen accent = new Pen(Color.FromArgb(255, 70, 126, 245), 2f))
                {
                    outer.Alignment = PenAlignment.Inset;
                    accent.Alignment = PenAlignment.Inset;
                    graphics.DrawRectangle(outer, active);
                    Rectangle inset = Rectangle.Inflate(active, -2, -2);
                    if (inset.Width > 0 && inset.Height > 0)
                    {
                        graphics.DrawRectangle(accent, inset);
                    }
                }
                DrawSizeBadge(graphics, active);
            }
            else
            {
                DrawHint(graphics, hint);
            }
        }

        private void DrawHint(Graphics graphics, string text)
        {
            SizeF measured = graphics.MeasureString(text, hintFont);
            int width = (int)Math.Ceiling(measured.Width) + 30;
            int height = (int)Math.Ceiling(measured.Height) + 16;
            int x = Math.Max(16, (ClientSize.Width - width) / 2);
            int y = Math.Max(18, Math.Min(64, ClientSize.Height / 9));

            using (GraphicsPath path = RoundedRectangle(new Rectangle(x, y, width, height), 12))
            using (SolidBrush back = new SolidBrush(Color.FromArgb(232, 20, 26, 41)))
            using (SolidBrush textBrush = new SolidBrush(Color.FromArgb(255, 246, 248, 255)))
            {
                FillRoundedPath(graphics, path, back);
                graphics.DrawString(text, hintFont, textBrush, x + 15, y + 7);
            }
        }

        private void DrawSizeBadge(Graphics graphics, Rectangle active)
        {
            string text = active.Width + " × " + active.Height;
            SizeF measured = graphics.MeasureString(text, sizeFont);
            int width = (int)Math.Ceiling(measured.Width) + 14;
            int height = (int)Math.Ceiling(measured.Height) + 6;
            int x = active.Left;
            int y = active.Top - height - 7;
            if (y < 6)
            {
                y = Math.Min(ClientSize.Height - height - 6, active.Top + 7);
            }
            if (x + width > ClientSize.Width - 6)
            {
                x = Math.Max(6, ClientSize.Width - width - 6);
            }
            using (GraphicsPath path = RoundedRectangle(new Rectangle(x, y, width, height), 6))
            using (SolidBrush back = new SolidBrush(Color.FromArgb(240, 37, 99, 235)))
            using (SolidBrush textBrush = new SolidBrush(Color.White))
            {
                FillRoundedPath(graphics, path, back);
                graphics.DrawString(text, sizeFont, textBrush, x + 7, y + 3);
            }
        }

        private static Rectangle NormalizeSelection(Point from, Point to, Size bounds)
        {
            int left = Math.Max(0, Math.Min(from.X, to.X));
            int top = Math.Max(0, Math.Min(from.Y, to.Y));
            int right = Math.Min(bounds.Width, Math.Max(from.X, to.X));
            int bottom = Math.Min(bounds.Height, Math.Max(from.Y, to.Y));
            return Rectangle.FromLTRB(left, top, Math.Max(left, right), Math.Max(top, bottom));
        }

        private static GraphicsPath RoundedRectangle(Rectangle bounds, int radius)
        {
            int diameter = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.Left, bounds.Top, diameter, diameter, 180, 90);
            path.AddArc(bounds.Right - diameter, bounds.Top, diameter, diameter, 270, 90);
            path.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(bounds.Left, bounds.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }

        private static void FillRoundedPath(Graphics graphics, GraphicsPath path, Brush brush)
        {
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.FillPath(brush, path);
            graphics.SmoothingMode = SmoothingMode.Default;
        }
    }

    internal static class NativeMethods
    {
        public const int SW_SHOWMAXIMIZED = 3;
        public const int SW_MINIMIZE = 6;
        public const int SW_RESTORE = 9;

        [StructLayout(LayoutKind.Sequential)]
        public struct POINT
        {
            public int x;
            public int y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int left;
            public int top;
            public int right;
            public int bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct WINDOWPLACEMENT
        {
            public int length;
            public int flags;
            public int showCmd;
            public POINT ptMinPosition;
            public POINT ptMaxPosition;
            public RECT rcNormalPosition;
        }

        [DllImport("user32.dll")]
        public static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        public static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern bool ShowWindowAsync(IntPtr window, int command);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr window);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr window);

        [DllImport("user32.dll")]
        public static extern bool GetWindowPlacement(IntPtr window, ref WINDOWPLACEMENT placement);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint attachFrom, uint attachTo, bool attach);

        public static void FocusWindow(IntPtr window)
        {
            IntPtr foreground = GetForegroundWindow();
            uint ignored;
            uint foregroundThread = foreground == IntPtr.Zero ? 0 : GetWindowThreadProcessId(foreground, out ignored);
            uint currentThread = GetCurrentThreadId();
            bool attached = foregroundThread != 0
                && foregroundThread != currentThread
                && AttachThreadInput(foregroundThread, currentThread, true);
            try
            {
                SetForegroundWindow(window);
            }
            finally
            {
                if (attached)
                {
                    AttachThreadInput(foregroundThread, currentThread, false);
                }
            }
        }
    }
}
