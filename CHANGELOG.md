# Change Log

All notable changes to the "Copilot Library" extension will be documented in this file.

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
