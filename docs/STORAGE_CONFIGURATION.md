# Storage Configuration Guide

The Copilot Library extension allows you to configure where your training data is stored, including support for cloud-synced folders. This enables you to sync your training records across multiple devices and have full control over your data location.

## 📁 Configuration Setting

### `copilotLibrary.storagePath`

- **Type**: `string`
- **Default**: `""` (empty - uses extension's default storage)
- **Description**: Custom path for storing training records and configuration files

## 🔧 How to Configure

1. Open VS Code Settings (`Ctrl+,` or `Cmd+,`)
2. Search for "Copilot Library storage"
3. Set the `Storage Path` field to your desired location
4. Restart VS Code to apply changes

### Alternative: JSON Settings

Add to your VS Code `settings.json`:

```json
{
    "copilotLibrary.storagePath": "your/custom/path/here"
}
```

## 📂 Path Types Supported

### 1. Default Storage (Empty Setting)
```json
"copilotLibrary.storagePath": ""
```
- Uses VS Code's extension storage directory
- Platform-specific default location
- No cross-device sync

### 2. Workspace-Relative Paths
```json
"copilotLibrary.storagePath": "${workspaceFolder}/.copilot-library"
```
- Stores data relative to your current workspace
- Great for project-specific training data
- Variables supported:
  - `${workspaceFolder}` - Current workspace root

### 3. Absolute Paths (Cloud Sync)
```json
"copilotLibrary.storagePath": "C:\\Users\\YourName\\OneDrive\\CopilotLibrary"
```
- Full path to any directory on your system
- Perfect for cloud-synced folders
- Cross-platform paths supported

## ☁️ Cloud Sync Examples

### Windows
```json
// OneDrive
"copilotLibrary.storagePath": "C:\\Users\\YourName\\OneDrive\\CopilotLibrary"

// Google Drive
"copilotLibrary.storagePath": "C:\\Users\\YourName\\Google Drive\\CopilotLibrary"

// Dropbox
"copilotLibrary.storagePath": "C:\\Users\\YourName\\Dropbox\\CopilotLibrary"

// iCloud Drive
"copilotLibrary.storagePath": "C:\\Users\\YourName\\iCloudDrive\\CopilotLibrary"
```

### macOS
```json
// iCloud Drive
"copilotLibrary.storagePath": "/Users/YourName/Library/Mobile Documents/com~apple~CloudDocs/CopilotLibrary"

// Google Drive
"copilotLibrary.storagePath": "/Users/YourName/Google Drive/CopilotLibrary"

// Dropbox
"copilotLibrary.storagePath": "/Users/YourName/Dropbox/CopilotLibrary"
```

### Linux
```json
// Google Drive (via client)
"copilotLibrary.storagePath": "/home/username/GoogleDrive/CopilotLibrary"

// Dropbox
"copilotLibrary.storagePath": "/home/username/Dropbox/CopilotLibrary"

// Custom sync folder
"copilotLibrary.storagePath": "/home/username/CloudSync/CopilotLibrary"
```

## 📋 Files Stored

When you configure a custom storage path, these files will be stored there:

- **`training-records.json`** - Your training data records
- **`extension-config.json`** - Extension configuration and metadata fields
- **`folders.json`** - Folder structure for organizing records

## 🔄 Data Migration

The extension automatically handles data migration when you change storage locations:

1. **Automatic Detection**: Detects when storage path changes
2. **Safe Migration**: Copies existing data to new location
3. **No Overwriting**: Won't overwrite existing files in the destination
4. **User Notification**: Shows confirmation when migration completes

### Manual Migration

If you need to manually migrate data:

1. Copy the files from your old location to the new location
2. Update the `copilotLibrary.storagePath` setting
3. Restart VS Code

## 🛠️ Managing Storage Location

### Show Current Storage Location

Use the **"Show Storage Location"** command:

1. Open Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`)
2. Type "Copilot Library: Show Storage Location"
3. View current path and access quick actions:
   - **Open Settings**: Jump to storage configuration
   - **Open Storage Folder**: View files in file explorer

## ⚠️ Important Notes

### Backup Recommendations
- Always backup your training data before changing storage locations
- Cloud sync provides automatic backup, but consider additional local backups
- Export your dataset regularly using the export feature

### Path Requirements
- Ensure the destination folder has write permissions
- Create the folder structure if it doesn't exist (extension will attempt to create it)
- Use appropriate path separators for your operating system

### Workspace Variables
- `${workspaceFolder}` requires an open workspace to resolve
- Falls back to default storage if workspace variables can't be resolved
- Use absolute paths when working without a specific workspace

## 🔧 Troubleshooting

### Common Issues

#### "No workspace folder found" Error
- **Cause**: Using `${workspaceFolder}` without an open workspace
- **Solution**: Open a workspace or use an absolute path

#### Permission Denied Errors
- **Cause**: Insufficient write permissions to the target directory
- **Solution**: Choose a directory you have write access to, or adjust folder permissions

#### Files Not Syncing
- **Cause**: Cloud sync client not running or path incorrect
- **Solution**: Verify cloud client is active and path is correct

#### Data Not Migrating
- **Cause**: Files already exist in destination or permission issues
- **Solution**: Manually copy files or check folder permissions

### Reset to Default Storage

To reset to default storage:

1. Set `copilotLibrary.storagePath` to empty string `""`
2. Restart VS Code
3. Manually copy your data files if needed

## 💡 Best Practices

### For Team Collaboration
- Use project-specific storage: `"${workspaceFolder}/.copilot-library"`
- Commit the `.copilot-library` folder to version control
- Share training data across team members

### For Personal Use Across Devices
- Use cloud-synced absolute paths
- Choose a cloud provider available on all your devices
- Ensure consistent path structure across platforms

### For Privacy-Sensitive Data
- Use local storage (default) for sensitive training data
- Avoid cloud sync for proprietary or confidential code examples
- Consider encrypted cloud storage solutions

## 🔗 Related Documentation

- [Main README](../README.md) - General extension overview
- [Training Data Management](TRAINING_DATA_MANAGEMENT.md) - Working with training records
- [Export and Import](EXPORT_IMPORT.md) - Dataset export/import features

## 📞 Support

If you encounter issues with storage configuration:

1. Check the VS Code Developer Console for error messages
2. Verify path permissions and accessibility
3. Test with a simple local path first
4. Report issues on the [GitHub repository](https://github.com/pavel604/copilot-library/issues)