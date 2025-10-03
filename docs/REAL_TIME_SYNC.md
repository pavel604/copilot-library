# Real-Time Training Data Synchronization

## Overview

This document describes the real-time synchronization feature that enables multiple VS Code instances to stay synchronized when working with the Copilot Library extension's training data.

## Problem Solved

Previously, when multiple VS Code instances were running:
- Adding a record in one instance wasn't visible in others until manual refresh
- If you switched instances without refreshing and added a different record, it would overwrite records from other instances
- Data conflicts occurred with "last-write-wins" behavior

## Solution Architecture

### 1. File System Watchers

The extension now uses VS Code's `FileSystemWatcher` API to monitor changes to the data files:
- `training-records.json` - Contains all training records
- `folders.json` - Contains folder structure
- `extension-config.json` - Contains extension configuration

### 2. Smart Change Detection

To avoid infinite loops and unnecessary reloads:
- **Self-change prevention**: Tracks save timestamps to ignore changes made by the same instance
- **Debouncing**: Small delay after file changes to ensure write completion
- **Reload protection**: Prevents multiple simultaneous reload operations

### 3. Intelligent Data Merging

When external changes are detected, the system:
- Loads the latest data from disk
- Merges with local in-memory changes
- Uses timestamp-based conflict resolution
- Preserves unsaved local records

### 4. User Experience Enhancements

- **Automatic UI refresh**: Tree view updates immediately when external changes occur
- **Status notifications**: Subtle status bar messages inform users of sync events
- **Form synchronization**: Open training record forms stay updated with folder changes

## Implementation Details

### TrainingDataManager Changes

```typescript
// New properties for synchronization
private fileWatchers: vscode.FileSystemWatcher[] = [];
private isReloading: boolean = false;
private lastSaveTimestamp: number = 0;
private readonly _onDataChanged: vscode.EventEmitter<'records' | 'folders' | 'config'>;
public readonly onDataChanged: vscode.Event<'records' | 'folders' | 'config'>;
```

### File Watching Setup

The extension creates watchers for each data file:
```typescript
private setupFileWatchers(context: vscode.ExtensionContext): void {
    // Watch training-records.json
    const recordsWatcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(this.storageUri.fsPath, 'training-records.json')
    );
    recordsWatcher.onDidChange(() => this.handleFileChange('records'));
    recordsWatcher.onDidCreate(() => this.handleFileChange('records'));
    
    // Similar setup for folders.json and extension-config.json
}
```

### Conflict Resolution

When multiple instances modify the same data:
1. **Timestamp comparison**: Records with newer timestamps take precedence
2. **New record preservation**: Unsaved local records are always preserved
3. **Smart merging**: Combines external changes with local state

### Backup System

The extension now creates automatic backups:
- Before adding new records
- Timestamped backup files in `backups/` directory
- Automatic cleanup of old backups (keeps last 10)

## Benefits

### For Individual Users
- **Seamless multi-window workflow**: Work across multiple VS Code windows without data loss
- **Automatic synchronization**: No need to manually refresh or worry about conflicts
- **Data protection**: Automatic backups prevent accidental data loss

### For Teams (Future Enhancement)
The architecture is designed to support future enhancements:
- Network-based synchronization
- Team sharing of training datasets
- Collaborative record editing

## Usage Examples

### Scenario 1: Multi-Window Development
1. Open VS Code instance A with a React project
2. Open VS Code instance B with a Node.js project
3. Add training records in both instances
4. Both instances automatically stay synchronized
5. Status bar shows sync notifications

### Scenario 2: Configuration Changes
1. Open extension config file in instance A
2. Modify metadata fields
3. Instance B automatically reloads configuration
4. Forms in instance B update with new metadata fields

## Technical Considerations

### Performance
- **Minimal overhead**: File watchers are lightweight
- **Efficient reloading**: Only affected data types are reloaded
- **Debounced operations**: Prevents excessive file system operations

### Reliability
- **Error handling**: Graceful fallback if file operations fail
- **State consistency**: Maintains data integrity during reload operations
- **Recovery mechanisms**: Backup system provides data recovery options

## Migration and Compatibility

- **Backward compatible**: Existing data files continue to work unchanged
- **Automatic upgrade**: New synchronization features activate automatically
- **No user action required**: Works transparently with existing workflows

## Monitoring and Debugging

### Status Bar Messages
- `$(sync) Training data synchronized: training records updated`
- `$(sync) Training data synchronized: folders updated`
- `$(sync) Training data synchronized: configuration updated`

### Console Logging
Error conditions are logged to the VS Code developer console:
- File watching setup failures
- Reload operation errors
- Merge conflict warnings

## Future Enhancements

1. **Conflict Resolution UI**: Visual interface for handling complex conflicts
2. **Cloud Synchronization**: Sync across different machines
3. **Real-time Collaboration**: Multiple users editing the same dataset
4. **Change History**: Track and visualize data changes over time
5. **Selective Sync**: Choose which data types to synchronize

## Troubleshooting

### Common Issues

**Sync not working**
- Check VS Code developer console for file watcher errors
- Verify storage directory permissions
- Restart VS Code if file watchers become unresponsive

**Data conflicts**
- Check `backups/` directory for recent backup files
- Newer records (by timestamp) take precedence in conflicts
- Manual recovery possible from backup files

**Performance issues**
- File watchers are automatically disposed when extension deactivates
- Backup cleanup prevents storage bloat
- Reload operations are debounced to prevent excessive I/O

### Support

For issues related to real-time synchronization:
1. Check the VS Code Output panel (select "Copilot Library")
2. Review backup files in the extension's storage directory
3. Report issues with specific error messages and reproduction steps