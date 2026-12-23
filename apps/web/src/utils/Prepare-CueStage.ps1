# Windows PowerShell / PowerShell 7 + Microsoft PowerPoint. Run only on trusted local files.
# Output is a new import copy, preserving the original Office XML and media.
[CmdletBinding()]
param([string]$Source, [string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (!$Source) {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Filter = 'PowerPoint (*.pptx)|*.pptx'
    if ($dialog.ShowDialog() -ne 'OK') { return }
    $Source = $dialog.FileName
}
$Source = (Get-Item -LiteralPath $Source).FullName
if ([IO.Path]::GetExtension($Source) -ne '.pptx') { throw 'Select a PPTX presentation.' }
if (!$Destination) { $Destination = [IO.Path]::ChangeExtension($Source, 'layers.pptx') }
$Destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if (Test-Path -LiteralPath $Destination) { throw "File already exists: $Destination" }

# Two independent renders give alpha = 1 - (white - black). Use the median
# channel to absorb antialiasing noise. Work in BGRA and return the ink bounds.
if (!('CueStageAlpha' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
public static class CueStageAlpha {
    public static int[] Extract(byte[] dark, byte[] light, byte[] under, byte[] reference, int w, int h) {
        int l = w, r = -1, t = h, b = -1;
        for (int i = 0; i < dark.Length; i += 4) {
            int u = light[i] - dark[i], v = light[i+1] - dark[i+1], z = light[i+2] - dark[i+2];
            int a = Math.Min(255,255 - (u + v + z - Math.Min(u,Math.Min(v,z)) - Math.Max(u,Math.Max(v,z))));
            dark[i+3] = (byte)a;
            if (a == 0) continue;
            // Quantising premultiplied colours can round a translucent pixel
            // by one step. Choose the closest representable channel only
            // where the entire predicted pixel agrees within that bound.
            bool near = a >= 64 && a < 255;
            for (int c = i; near && c < i+3; c++) {
                int value = dark[c] + (under[c]*(255-a)+127)/255;
                near = Math.Abs(value-reference[c]) <= 1;
            }
            // A saturated channel cannot exceed alpha in premultiplied form.
            // If necessary, choose the smallest neighbouring alpha that works.
            if (near) {
                for (int candidate = a; candidate <= Math.Min(254,a+4); candidate++) {
                    bool fits = true;
                    for (int c = i; c < i+3; c++) {
                        int fg = reference[c] - (under[c]*(255-candidate)+127)/255;
                        if (fg < 0 || fg > candidate) fits = false;
                    }
                    if (fits) { a = candidate; break; }
                }
                dark[i+3] = (byte)a;
            }
            for (int c = i; c < i + 3; c++) {
                int back = (under[c]*(255-a)+127)/255;
                int premul = near ? reference[c]-back : dark[c];
                int channel = Math.Max(0, Math.Min(255,(premul*255+a/2)/a));
                dark[c] = (byte)channel;
                under[c] = (byte)Math.Min(255,back+(channel*a+127)/255);
            }
            int x = (i/4) % w, y = (i/4) / w;
            l = Math.Min(l,x); r = Math.Max(r,x); t = Math.Min(t,y); b = Math.Max(b,y);
        }
        return new int[]{l,t,r-l+1,b-t+1};
    }
}
'@
}
function Read-CuePixels($Path) {
    $bmp = [Drawing.Bitmap]::new($Path)
    try {
        $rect = [Drawing.Rectangle]::new(0,0,$bmp.Width,$bmp.Height)
        $pixels = [byte[]]::new(4*$bmp.Width*$bmp.Height)
        $data = $bmp.LockBits($rect,'ReadOnly',[Drawing.Imaging.PixelFormat]::Format32bppArgb)
        try { [Runtime.InteropServices.Marshal]::Copy($data.Scan0,$pixels,0,$pixels.Length) }
        finally { $bmp.UnlockBits($data) }
        return ,$pixels
    } finally { $bmp.Dispose() }
}

function Save-CueLayer($Zip, $Prefix, $Black, $White, $Under, $Reference) {
    $pixels = Read-CuePixels $Black
    $whitePixels = Read-CuePixels $White
    $bounds = [CueStageAlpha]::Extract($pixels,$whitePixels,$Under,$Reference,$width,$height)
    if ($bounds[2] -le 0) { return }
    $format = [Drawing.Imaging.PixelFormat]::Format32bppArgb
    $bitmap = [Drawing.Bitmap]::new($width,$height,$format)
    try {
        $rect = [Drawing.Rectangle]::new(0,0,$width,$height)
        $data = $bitmap.LockBits($rect,'WriteOnly',$format)
        try { [Runtime.InteropServices.Marshal]::Copy($pixels,0,$data.Scan0,$pixels.Length) }
        finally { $bitmap.UnlockBits($data) }
        $crop = $bitmap.Clone([Drawing.Rectangle]::new($bounds[0],$bounds[1],$bounds[2],$bounds[3]),$format)
        $stream = $Zip.CreateEntry("$Prefix-$($bounds -join '-').png",'NoCompression').Open()
        try { $crop.Save($stream,[Drawing.Imaging.ImageFormat]::Png) }
        finally { $stream.Dispose(); $crop.Dispose() }
    } finally { $bitmap.Dispose() }
}

# The editor flattens groups, so each visible child needs its own snapshot.
function Get-CueShapes($Shapes) {
    foreach ($shape in $Shapes) {
        if (!$shape.Visible) { continue }
        if ($shape.Type -eq 6) { Get-CueShapes $shape.GroupItems }
        else { $shape }
    }
}

function Add-CueFrame($Zip, $Slide, $Name) {
    $Slide.Export($black,'PNG',$width,$height)
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip,$black,$Name,'NoCompression')
}

$temp = [IO.Directory]::CreateDirectory([IO.Path]::Combine([IO.Path]::GetTempPath(),[Guid]::NewGuid().ToString('N'))).FullName
$black = Join-Path $temp black.png
$white = Join-Path $temp white.png
$copy = Join-Path $temp input.pptx
$result = Join-Path $temp result.pptx
$presentation = $null
$zip = $null
try {
    [IO.File]::Copy($Source,$copy)
    [IO.File]::Copy($Source,$result)
    [IO.File]::SetAttributes($result,'Normal')
    $zip = [IO.Compression.ZipFile]::Open($result,'Update')
    if ($zip.GetEntry('cuestage/v1/1/reference.png')) { throw 'This copy already includes layers.' }
    $app = New-Object -ComObject PowerPoint.Application
    $previous = $app.AutomationSecurity
    try {
        $app.AutomationSecurity = 3
        $presentation = $app.Presentations.Open2007($copy,-1,0,0,-1)
    } finally { $app.AutomationSecurity = $previous }
    $ratio = $presentation.PageSetup.SlideWidth / $presentation.PageSetup.SlideHeight
    $width = [int][Math]::Min(1280.0,720.0*$ratio)
    $height = [int][Math]::Min(720.0,1280.0/$ratio)
    foreach ($slide in $presentation.Slides) {
        $index = $slide.SlideIndex
        $prefix = "cuestage/v1/$index"
        Write-Output "PowerPoint: $index / $($presentation.Slides.Count)"
        Add-CueFrame $zip $slide "$prefix/reference.png"
        $reference = Read-CuePixels $black
        $layers = @()
        foreach ($kind in 'master','layout','slide') {
            $shapes = switch ($kind) {
                'master' { $slide.Master.Shapes }
                'layout' { $slide.CustomLayout.Shapes }
                'slide'  { $slide.Shapes }
            }
            foreach ($shape in (Get-CueShapes $shapes)) {
                if (!$shape.Visible -or ($kind -ne 'slide' -and $shape.Type -eq 14)) { continue }
                $layers += @{ Shape=$shape; Name="$kind-$($shape.Id)" }
                $shape.Visible = 0
            }
        }
        try {
            Add-CueFrame $zip $slide "$prefix/background.png"
            $under = Read-CuePixels $black
            $slide.FollowMasterBackground = 0
            $slide.Background.Fill.Solid()
            $slide.Background.Fill.Transparency = 0
            foreach ($layer in $layers) {
                $layer.Shape.Visible = -1
                try {
                    $slide.Background.Fill.ForeColor.RGB = 0
                    $slide.Export($black,'PNG',$width,$height)
                    $slide.Background.Fill.ForeColor.RGB = 16777215
                    $slide.Export($white,'PNG',$width,$height)
                    Save-CueLayer $zip "$prefix/$($layer.Name)" $black $white $under $reference
                } finally { $layer.Shape.Visible = 0 }
            }
        } finally { foreach ($layer in $layers) { $layer.Shape.Visible = -1 } }
    }
    $zip.Dispose()
    [IO.File]::Copy($result,$Destination)
    Write-Output "Ready for CoreStudio: $Destination"
} finally {
    if ($zip) { $zip.Dispose() }
    if ($presentation) { $presentation.Saved = -1; $presentation.Close() }
    foreach ($file in $black,$white,$copy,$result) {
        if ([IO.File]::Exists($file)) { [IO.File]::SetAttributes($file,'Normal'); [IO.File]::Delete($file) }
    }
    [IO.Directory]::Delete($temp)
}
