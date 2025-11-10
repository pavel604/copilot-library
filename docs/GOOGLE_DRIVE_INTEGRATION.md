# Google Drive Storage Integration

## Overview

The Copilot Library extension now supports Google Drive as an optional cloud storage provider for your training data and notebooks. This allows you to:

- **Sync data across machines**: Access your training data from any computer
- **Backup to cloud**: Keep your data safe in Google Drive
- **Simple authentication**: Sign in with your Google account (email/password/2FA)
- **Seamless experience**: Uses VS Code's built-in Google authentication
- **Privacy first**: Your data is stored in YOUR Google Drive account

## Quick Setup (3 Steps)

### Step 1: Sign in to Google Drive

1. In VS Code, open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
2. Run command: **Copilot Library: Sign in to Google Drive**
3. Click "Continue" when prompted
4. Sign in with your Google account (email, password, 2FA if enabled)
5. Click "Allow" to grant access
6. Done! ✅

### Step 2: Switch to Google Drive Storage

1. Open Command Palette
2. Run: **Copilot Library: Switch to Google Drive Storage**
3. Choose whether to migrate existing data now or later

### Step 3: (Optional) Migrate Existing Data

If you have existing training data:

- Command: **Copilot Library: Migrate Data to Google Drive**
- Your local data will be copied to Google Drive

That's it! Your training data now syncs to Google Drive automatically.

## Usage

### Sign in to Google Drive

1. Open Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)
2. Run: **Copilot Library: Sign in to Google Drive**
3. Sign in with your Google account
4. Allow access when prompted

### Switch Storage Provider

**To Google Drive:**

1. Command: **Copilot Library: Switch to Google Drive Storage**
2. Choose whether to migrate existing data

**To Local Storage:**

1. Change setting: `"copilotLibrary.storage.type": "local"`
2. Or use the disconnect command

### Migrate Data

**To Google Drive:**

- Command: **Copilot Library: Migrate Data to Google Drive**
- Copies all local training data to Google Drive

**To Local Storage:**

- Command: **Copilot Library: Migrate Data to Local Storage**
- Copies all Google Drive data to local storage

### Sign Out

To sign out from Google Drive:

1. Command: **Copilot Library: Sign Out from Google Drive**
2. Your data remains in Google Drive but won't sync anymore

## How Authentication Works

VS Code provides a built-in Google authentication service that:

1. **Securely handles sign-in**: You sign in through Google's official OAuth flow
2. **Supports 2FA**: Works seamlessly with two-factor authentication
3. **Manages tokens**: VS Code automatically refreshes your access tokens
4. **Privacy-focused**: Your credentials never leave your machine
5. **No setup required**: No need to create OAuth apps or API credentials

When you run "Sign in to Google Drive":

- VS Code opens Google's sign-in page
- You enter your email/password (and 2FA if enabled)
- Google asks you to allow "VS Code" to access your Drive
- VS Code receives a secure token and stores it safely
- The extension uses this token to access your Google Drive

## Configuration

Available settings:

```json
{
  // Storage provider type
  "copilotLibrary.storage.type": "local", // "local" or "googleDrive"

  // Google Drive folder name
  "copilotLibrary.storage.googleDrive.folderName": "Copilot Library",

  // Auto-sync with Google Drive
  "copilotLibrary.storage.googleDrive.autoSync": true
}
```

## Security & Privacy

✅ **Simplified Authentication**: Uses VS Code's built-in Google sign-in  
✅ **No API Keys**: No need to create OAuth credentials  
✅ **Your Data**: Only you can access your Google Drive data  
✅ **Token Security**: OAuth tokens managed securely by VS Code  
✅ **2FA Support**: Works seamlessly with two-factor authentication  
✅ **Privacy First**: Data stored in YOUR Google Drive account

## Troubleshooting

### "Failed to sign in to Google Drive"

- Make sure you're connected to the internet
- Try the command again
- Check that you allowed VS Code to access your Google Drive

### "Authentication was cancelled"

- You cancelled the sign-in process
- Run the command again and complete the sign-in

### "Migration Failed"

- Check internet connection
- Verify you have sufficient Google Drive storage space
- Try signing out and signing back in

### Clear Session and Start Over

1. Run: **Copilot Library: Clear Google Drive Session**
2. Run: **Copilot Library: Sign in to Google Drive**
3. Complete the sign-in process

## Limitations

- Maximum 2MB per training record (Google Drive API limit)
- Rate limits apply based on Google Drive API quotas
- Requires internet connection for Google Drive operations
- OAuth tokens need periodic renewal (handled automatically)

## Future Enhancements

Potential future additions:

- Conflict resolution for concurrent edits
- Offline mode with sync queue
- Selective sync (only sync specific folders)
- Multiple Google accounts support
- Shared folders for team collaboration

## Support

For issues or questions:

- Check the [GitHub Issues](https://github.com/pavel604/copilot-library/issues)
- Consult [Google Cloud documentation](https://cloud.google.com/docs)
- Review VS Code [extension documentation](https://code.visualstudio.com/api)
