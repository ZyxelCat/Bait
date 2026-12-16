# extract-icon.ps1 - take the icon out of Bait.exe and save it as a real .ico
# (Inno Setup needs a .ico file of its own; SetupIconFile does not accept an exe).
#   powershell -File tools\extract-icon.ps1
# Result: installer\bait.ico with 256/64/48/32/16 frames.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$exe = "C:\BaitDev\dist\Bait\Bait.exe"
$out = "C:\BaitDev\installer\bait.ico"
if (-not (Test-Path $exe)) { throw "no exe: $exe" }

$code = @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class IconGrabber
{
    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    private static extern uint PrivateExtractIcons(string szFileName, int nIconIndex, int cxIcon, int cyIcon,
        IntPtr[] phicon, uint[] piconid, uint nIcons, uint flags);
    [DllImport("user32.dll")]
    private static extern bool DestroyIcon(IntPtr hIcon);

    public static byte[] Png(string exe, int size)
    {
        IntPtr[] icons = new IntPtr[1];
        uint[] ids = new uint[1];
        uint got = PrivateExtractIcons(exe, 0, size, size, icons, ids, 1, 0);
        if (got == 0 || icons[0] == IntPtr.Zero) return null;
        try
        {
            using (Icon ic = Icon.FromHandle(icons[0]))
            using (Bitmap bmp = ic.ToBitmap())
            using (MemoryStream ms = new MemoryStream())
            {
                bmp.Save(ms, ImageFormat.Png);
                return ms.ToArray();
            }
        }
        finally { DestroyIcon(icons[0]); }
    }

    public static int Build(string exe, string outPath, int[] sizes)
    {
        System.Collections.Generic.List<byte[]> pngs = new System.Collections.Generic.List<byte[]>();
        System.Collections.Generic.List<int> which = new System.Collections.Generic.List<int>();
        foreach (int s in sizes)
        {
            byte[] p = Png(exe, s);
            if (p != null && p.Length > 0) { pngs.Add(p); which.Add(s); }
        }
        if (pngs.Count == 0) return 0;

        using (FileStream fs = new FileStream(outPath, FileMode.Create, FileAccess.Write))
        using (BinaryWriter w = new BinaryWriter(fs))
        {
            w.Write((ushort)0);            // reserved
            w.Write((ushort)1);            // type: icon
            w.Write((ushort)pngs.Count);   // count
            int offset = 6 + 16 * pngs.Count;
            for (int i = 0; i < pngs.Count; i++)
            {
                int s = which[i];
                w.Write((byte)(s >= 256 ? 0 : s));  // width (0 = 256)
                w.Write((byte)(s >= 256 ? 0 : s));  // height
                w.Write((byte)0);          // colors
                w.Write((byte)0);          // reserved
                w.Write((ushort)1);        // planes
                w.Write((ushort)32);       // bpp
                w.Write((uint)pngs[i].Length);
                w.Write((uint)offset);
                offset += pngs[i].Length;
            }
            foreach (byte[] p in pngs) w.Write(p);
        }
        return pngs.Count;
    }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing, System.IO

$n = [IconGrabber]::Build($exe, $out, @(256, 64, 48, 32, 16))
if ($n -le 0) { throw "no icons in $exe" }
Write-Host ("ok: {0} frames -> {1} ({2} bytes)" -f $n, $out, (Get-Item $out).Length)
