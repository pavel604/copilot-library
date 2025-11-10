# Change Log

All notable changes to the "Copilot Library" extension will be documented in this file.

## [0.1.0] - 2025-11-10

### Added

- **Notebook Management System**: New dedicated tree view for organizing and managing notebooks
  - Support for Jupyter Notebooks (`.ipynb`), Julia (`.jl`), R (`.r`), R Markdown (`.rmd`), and Quarto (`.qmd`) files
  - Hierarchical folder organization with nested subfolders
  - Drag-and-drop support for reorganizing notebooks
  - Multiple view modes: Folders, Languages, Recently Opened, and Search
  - Metadata tracking: tags, descriptions, last opened timestamps
  - Real-time synchronization across VS Code instances
  - Context menu integration in Explorer for adding notebooks to library
- **Unified Context Menu**: Smart context-aware menu system
  - Shows notebook options for notebook files (`.ipynb`, `.jl`, `.r`, `.rmd`, `.qmd`)
  - Shows training record options for other files
  - Allows adding code snippets from notebooks as training data when text is selected
- **Improved Folder Management**:
  - Consistent folder organization across training records and notebooks

### Fixed

- Context menu now appears correctly on notebook files in file tree and tabs
- Notebook tree items now open correctly when clicked (not just from icon)
- Better command parameter handling for notebook operations

### Removed

- Notebook statistics feature (streamlined UI)

## [0.0.3] - 2025-10-08

### Added

- **Backup System**: Create backups consistently across all destructive operations
  - Added backup creation for record updates (`updateTrainingRecord`)
  - Added backup creation for record deletions (`deleteTrainingRecord`)
  - Added backup creation for folder deletions (`deleteFolder`)
  - Added backup creation for clearing all records (`clear`)
  - Added backup creation for record moves (`moveRecordToFolder`)
  - Added backup creation for folder moves (`moveFolder`)
- **Automatic Backup Cleanup**: Backup cleanup now runs more frequently, preventing backup file accumulation

## [0.0.2] - 2025-10-08

### Added

- **Enhanced Context Menu Commands for Training Records:**
  - `Send to Copilot Chat` - Inject training record content into chat input without auto-sending
  - `Ask Copilot to Explain Pattern` - Automatically request explanations of code patterns and techniques
  - `Implement This Feature` - Get step-by-step implementation guidance for your current project
- Context menu integration in training records tree view for quick access to Copilot features
- Pre-formatted, optimized prompts for different interaction patterns with GitHub Copilot
- Configuration option to enable/disable enhanced commands (`copilotLibrary.copilot.enhancedCommands.enabled`)

### Improved

- Better integration with GitHub Copilot Chat through specialized command workflows
- Enhanced user experience for leveraging training data with AI assistance

## [0.0.1] - 2025-10-02

### Added

- Initial release of Copilot Library extension
- **Core Features:**

  - Collect code snippets by selecting text and using right-click context menu
  - Automatic metadata collection (file path, language, timestamp, line numbers)
  - Tree view in Explorer sidebar organized by programming language
  - Interactive webview for snippet preview and editing
  - JSONL export functionality for training dataset generation
  - Copilot integration

### Use Cases

- Fine-tuning coding models on specific codebases
- Augmenting domain knowledge and context grounding of coding
