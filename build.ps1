$ErrorActionPreference = 'Stop'
$todoCompiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $todoCompiler)) { throw 'Windows .NET Framework C# compiler was not found.' }
$todoOutput = Join-Path $PSScriptRoot 'ToDo.exe'
$todoSource = Join-Path $PSScriptRoot 'launcher\ToDo.cs'
& $todoCompiler /nologo /target:exe /optimize+ /platform:anycpu /codepage:65001 "/out:$todoOutput" $todoSource
if ($LASTEXITCODE -ne 0) { throw 'ToDo.exe build failed.' }
Write-Output "Built $PSScriptRoot/ToDo.exe"
