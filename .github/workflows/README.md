# GitHub Actions Workflows

This repository contains two GitHub Actions workflows for building and releasing the Training Data Library VS Code extension.

## Workflows

### 1. CI Workflow (`.github/workflows/ci.yml`)

**Triggers:**
- Push to any branch except `releases`
- Pull requests to `master` or `main` branches

**Purpose:**
- Continuous integration testing
- Ensures code quality and buildability
- Provides fast feedback on every code change

**Matrix Strategy:**
- Runs on Node.js 18.x and 20.x
- Tests compatibility across supported Node.js versions

**Steps:**
1. **Type checking** - `npm run check-types`
2. **Code linting** - `npm run lint` 
3. **Extension compilation** - `npm run compile`
4. **Unit tests** - `npm test` (only on Node.js 20.x with xvfb)
5. **Package verification** - Creates `.vsix` to verify packaging works

### 2. Build and Release Workflow (`.github/workflows/build-release.yml`)

**Triggers:**
- Push to `releases` branch
- Tags starting with `v` (e.g., `v1.0.0`)
- Manual workflow dispatch with optional release creation

**Permissions:**
- `contents: write` - Required for creating releases and uploading assets
- `actions: read` - Required for reading action artifacts

**Jobs:**

#### Build Job
- Runs the same validation as CI workflow
- Tests on Node.js 18.x and 20.x
- Must pass before packaging job runs

#### Package Job
- Only runs for releases branch, version tags, or manual triggers
- Creates production-ready `.vsix` extension package
- Uploads package as GitHub artifact (30-day retention)
- **Creates GitHub releases** with:
  - Automatic release notes and installation instructions
  - `.vsix` file attached as release asset
  - Proper versioning from `package.json`
  - Prerelease flag for beta/alpha versions

#### Publish Job (Currently Disabled)
The workflow includes a commented-out publish job that would:
- Publish to VS Code Marketplace (requires `VSCE_PAT` secret)
- Publish to Open VSX Registry (requires `OVSX_PAT` secret)
- Only run for version tags

## Usage

### For Regular Development

1. Push to any branch (except `releases`)
2. CI workflow runs automatically
3. Check Actions tab for build status and any failures
4. No artifacts are created (verification only)

### For Releases

#### Method 1: Version Tags (Recommended)

1. Update version in `package.json`
2. Commit and create a version tag:
   ```bash
   git add package.json
   git commit -m "Bump version to 1.0.0"
   git tag v1.0.0
   git push origin v1.0.0
   ```
3. Workflow automatically:
   - Builds and tests the extension
   - Creates GitHub release
   - Attaches `.vsix` file to release

#### Method 2: Releases Branch

1. Push or merge changes to `releases` branch
2. Workflow builds and creates artifacts
3. No GitHub release created (artifacts only)

#### Method 3: Manual Workflow

1. Go to Actions tab → "Build and Release Extension"
2. Click "Run workflow"
3. Optionally check "Create a GitHub release"
4. Choose branch and run

## Permissions Fix

The workflow includes proper GitHub permissions:
- `contents: write` - Allows creating releases and uploading assets  
- `actions: read` - Allows reading artifacts

This fixes common "Resource not accessible by integration" errors when creating releases.

## Setup Requirements

### For Publishing (Currently Disabled)

The workflow includes commented-out publishing capabilities that would require:

- `VSCE_PAT`: Personal Access Token for VS Code Marketplace
- `OVSX_PAT`: Personal Access Token for Open VSX Registry

To enable publishing:
1. Uncomment the `publish` job in `build-release.yml`
2. Add the required secrets to repository settings
3. Publishing will run automatically for version tags

### Creating VS Code Marketplace PAT

1. Go to [Visual Studio Marketplace Publishing Portal](https://marketplace.visualstudio.com/manage)
2. Create a Personal Access Token with "Marketplace (publish)" scope
3. Add it as `VSCE_PAT` secret in repository settings

### Creating Open VSX PAT

1. Go to [Open VSX Registry](https://open-vsx.org/)
2. Create an account and generate an access token
3. Add it as `OVSX_PAT` secret in repository settings

## Artifacts and Releases

### CI Workflow
- **Artifacts**: None (verification only)
- **Purpose**: Fast feedback on code changes

### Build and Release Workflow
- **GitHub Artifacts**: `.vsix` extension package (30-day retention)
- **GitHub Releases**: Created for version tags with:
  - Release notes and installation instructions
  - `.vsix` file attachment
  - Automatic versioning from `package.json`

## Extension Installation

To install the extension from a `.vsix` file:

1. Download the `.vsix` file from GitHub release or Actions artifacts
2. Open VS Code
3. Go to Extensions view (`Ctrl+Shift+X`)
4. Click the "..." menu and select "Install from VSIX..."
5. Select the downloaded `.vsix` file
6. Reload VS Code when prompted

## Version Management

The extension version is automatically read from `package.json`. To release a new version:

1. Update the version in `package.json`
2. Commit the change
3. Create and push a version tag matching the package.json version
4. The workflow will handle the rest

Example:

```bash
# Update package.json version to 1.0.0
git add package.json
git commit -m "Bump version to 1.0.0"
git tag v1.0.0
git push origin master
git push origin v1.0.0
```
