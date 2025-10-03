#!/bin/bash

# Build and Package Script for Copilot Library Extension
# This script mimics what the GitHub Actions workflow does locally

set -e

echo "🔧 Installing dependencies..."
npm ci

echo "📝 Running type check..."
npm run check-types

echo "🔍 Running linter..."
npm run lint

echo "🏗️ Building extension..."
npm run package

echo "📦 Installing vsce if not present..."
if ! command -v vsce &> /dev/null; then
    echo "Installing @vscode/vsce globally..."
    npm install -g @vscode/vsce
fi

echo "📦 Packaging extension..."
vsce package --no-dependencies

# Get the generated VSIX file name
VSIX_FILE=$(ls *.vsix | head -n 1)

if [ -f "$VSIX_FILE" ]; then
    echo "✅ Extension packaged successfully: $VSIX_FILE"
    echo ""
    echo "To install the extension:"
    echo "1. Open VS Code"
    echo "2. Go to Extensions view (Ctrl+Shift+X)"
    echo "3. Click the '...' menu and select 'Install from VSIX...'"
    echo "4. Select the file: $VSIX_FILE"
    echo ""
    echo "To publish to marketplace (requires VSCE_PAT environment variable):"
    echo "  vsce publish --no-dependencies"
else
    echo "❌ Failed to create VSIX package"
    exit 1
fi