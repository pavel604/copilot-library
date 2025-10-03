@echo off
REM Build and Package Script for Copilot Library Extension
REM This script mimics what the GitHub Actions workflow does locally

echo 🔧 Installing dependencies...
call npm ci
if %errorlevel% neq 0 goto :error

echo 📝 Running type check...
call npm run check-types
if %errorlevel% neq 0 goto :error

echo 🔍 Running linter...
call npm run lint
if %errorlevel% neq 0 goto :error

echo 🏗️ Building extension...
call npm run package
if %errorlevel% neq 0 goto :error

echo 📦 Installing vsce if not present...
where vsce >nul 2>nul
if %errorlevel% neq 0 (
    echo Installing @vscode/vsce globally...
    call npm install -g @vscode/vsce
    if %errorlevel% neq 0 goto :error
)

echo 📦 Packaging extension...
call vsce package --no-dependencies
if %errorlevel% neq 0 goto :error

for %%f in (*.vsix) do set VSIX_FILE=%%f

if exist "%VSIX_FILE%" (
    echo ✅ Extension packaged successfully: %VSIX_FILE%
    echo.
    echo To install the extension:
    echo 1. Open VS Code
    echo 2. Go to Extensions view ^(Ctrl+Shift+X^)
    echo 3. Click the '...' menu and select 'Install from VSIX...'
    echo 4. Select the file: %VSIX_FILE%
    echo.
    echo To publish to marketplace ^(requires VSCE_PAT environment variable^):
    echo   vsce publish --no-dependencies
) else (
    echo ❌ Failed to create VSIX package
    exit /b 1
)

goto :end

:error
echo ❌ Build failed with error level %errorlevel%
exit /b %errorlevel%

:end