/**
 * Settings View Provider
 * 
 * Provides a dedicated settings interface for the Copilot Library extension,
 * allowing users to manage storage configuration and access extension config file.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { TrainingDataManager } from './trainingDataManager';
import type { SettingsMessage } from './webview/settingsView/types';

export class SettingsViewProvider {
    private panel: vscode.WebviewPanel | undefined;

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly trainingDataManager: TrainingDataManager
    ) {}

    /** Opens the settings view */
    public async show(): Promise<void> {
        await this.createPanel();
    }

    private async createPanel(): Promise<void> {
        if (this.panel) {
            this.panel.reveal();
            return;
        }

        this.panel = vscode.window.createWebviewPanel(
            'copilotLibrarySettings',
            'Copilot Library Settings',
            vscode.ViewColumn.Active,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    this.context.extensionUri,
                    vscode.Uri.joinPath(this.context.extensionUri, 'dist')
                ]
            }
        );

        this.panel.webview.html = await this.getHtmlForWebview();
        this.panel.webview.onDidReceiveMessage(this.handleMessage.bind(this));
        
        this.panel.onDidDispose(() => {
            this.panel = undefined;
        });

        // Initial data will be sent when the webview signals it's ready
    }

    /** Handles messages from the webview */
    private async handleMessage(message: SettingsMessage): Promise<void> {
        try {
            switch (message.type) {
                case 'ready':
                    await this.sendInitialData();
                    break;

                case 'openConfig':
                    await this.handleOpenConfig();
                    break;

                case 'selectStorageFolder':
                    await this.handleSelectStorageFolder();
                    break;

                default:
                    console.warn('[SettingsViewProvider] Unknown message type:', message);
            }
        } catch (error) {
            console.error('[SettingsViewProvider] Error handling message:', error);
            vscode.window.showErrorMessage(`Settings error: ${error}`);
        }
    }

    /** Sends initial data to the webview */
    private async sendInitialData(): Promise<void> {
        if (!this.panel) {
            return;
        }

        const currentStoragePath = this.trainingDataManager.getStoragePath();
        const configPath = this.trainingDataManager.getConfigFilePath();
        const customStoragePath = vscode.workspace.getConfiguration('copilotLibrary').get<string>('storagePath');
        
        // Check if config file exists
        let configExists = false;
        try {
            await vscode.workspace.fs.stat(vscode.Uri.file(configPath));
            configExists = true;
        } catch {
            // File doesn't exist
        }

        this.panel.webview.postMessage({
            type: 'updateState',
            state: {
                storagePath: currentStoragePath,
                isCustomStoragePath: !!customStoragePath,
                configExists: configExists,
                configPath: configPath
            }
        });
    }

    /** Opens the extension config file for editing */
    private async handleOpenConfig(): Promise<void> {
        try {
            const configPath = this.trainingDataManager.getConfigFilePath();
            const configUri = vscode.Uri.file(configPath);
            
            // Create the file if it doesn't exist
            try {
                await vscode.workspace.fs.stat(configUri);
            } catch {
                // File doesn't exist, create it with default config
                const defaultConfig = this.trainingDataManager.getConfiguration();
                const configContent = JSON.stringify(defaultConfig, null, 2);
                await vscode.workspace.fs.writeFile(configUri, Buffer.from(configContent, 'utf8'));
            }
            
            await vscode.window.showTextDocument(configUri);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to open extension config: ${error}`);
        }
    }

    /** Opens folder selection dialog and migrates data to new location */
    private async handleSelectStorageFolder(): Promise<void> {
        try {
            // Show folder selection dialog
            const folderUri = await vscode.window.showOpenDialog({
                canSelectFiles: false,
                canSelectFolders: true,
                canSelectMany: false,
                openLabel: 'Select Storage Folder',
                title: 'Select Storage Folder for Copilot Library'
            });

            if (!folderUri || folderUri.length === 0) {
                return; // User cancelled the dialog
            }

            const selectedPath = folderUri[0].fsPath;
            const currentStoragePath = this.trainingDataManager.getStoragePath();

            // Check if the selected folder is different from current
            if (selectedPath === currentStoragePath) {
                vscode.window.showInformationMessage('The selected folder is already your current storage location.');
                return;
            }

            // Show progress notification
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: 'Migrating storage location',
                cancellable: false
            }, async (progress) => {
                progress.report({ message: 'Copying data to new location...' });

                // Update the configuration first
                const config = vscode.workspace.getConfiguration('copilotLibrary');
                await config.update('storagePath', selectedPath, vscode.ConfigurationTarget.Global);

                progress.report({ message: 'Migrating existing data...' });

                // Perform data migration
                const migrated = await this.trainingDataManager.migrateStorageLocation(currentStoragePath, selectedPath);
                
                progress.report({ message: 'Updating storage path...' });

                // Handle storage path change to update internal state
                await this.trainingDataManager.handleStoragePathChange();

                // Always clean up old location when changing storage paths
                // (regardless of whether files were migrated)
                progress.report({ message: 'Cleaning up old location...' });
                await this.cleanupOldStorageLocation(currentStoragePath);

                // Refresh the webview with new data
                await this.sendInitialData();

                if (migrated) {
                    vscode.window.showInformationMessage(
                        `Storage location changed and data migrated successfully to: ${selectedPath}. Old files have been removed.`
                    );
                } else {
                    vscode.window.showInformationMessage(
                        `Storage location changed to: ${selectedPath}. Old location has been cleaned up.`
                    );
                }
            });

        } catch (error) {
            console.error('[SettingsViewProvider] Error selecting storage folder:', error);
            vscode.window.showErrorMessage(`Failed to change storage location: ${error}`);
        }
    }

    /** Cleans up old storage location by removing all extension-related files and folders */
    private async cleanupOldStorageLocation(oldStoragePath: string): Promise<void> {
        try {
            // Check if old storage path exists
            if (!fs.existsSync(oldStoragePath)) {
                return;
            }

            // List of files and folders to remove from old location
            const itemsToRemove = [
                'training-records.json',
                'extension-config.json', 
                'folders.json',
                'backups' // This will remove the entire backups folder
            ];

            for (const item of itemsToRemove) {
                const itemPath = path.join(oldStoragePath, item);
                
                try {
                    if (!fs.existsSync(itemPath)) {
                        continue;
                    }

                    const stats = fs.statSync(itemPath);
                    
                    if (stats.isDirectory()) {
                        // Remove directory recursively
                        fs.rmSync(itemPath, { recursive: true, force: true });
                    } else if (stats.isFile()) {
                        // Remove file
                        fs.unlinkSync(itemPath);
                    }
                } catch (error) {
                    // Item couldn't be removed - continue with other items
                    const errorMessage = error instanceof Error ? error.message : String(error);
                    console.error(`[SettingsViewProvider] Failed to remove ${itemPath}: ${errorMessage}`);
                }
            }

        } catch (error) {
            console.error('[SettingsViewProvider] Error during cleanup of old storage location:', error);
            // Don't throw error here as migration was successful, cleanup is just housekeeping
        }
    }

    /** Generates HTML content for the webview */
    private async getHtmlForWebview(): Promise<string> {
        try {
            if (!this.panel) {
                throw new Error('Panel not available');
            }

            // Get the script URI for the webview module
            const scriptUri = this.panel.webview.asWebviewUri(
                vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'settingsView', 'main.js')
            );

            // Get VS Code CSS for styling
            const vscodeStylesUri = this.panel.webview.asWebviewUri(
                vscode.Uri.joinPath(this.context.extensionUri, 'node_modules', '@vscode', 'webview-ui-toolkit', 'dist', 'toolkit.css')
            );

            // Generate HTML content
            const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${this.panel.webview.cspSource} 'unsafe-inline'; style-src ${this.panel.webview.cspSource} 'unsafe-inline'; font-src ${this.panel.webview.cspSource};">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Copilot Library Settings</title>
    <style>
        body {
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size);
            font-weight: var(--vscode-font-weight);
            color: var(--vscode-foreground);
            background-color: var(--vscode-editor-background);
            margin: 0;
            padding: 20px;
            line-height: 1.5;
        }

        .settings-container {
            max-width: 800px;
            margin: 0 auto;
        }

        .settings-header {
            border-bottom: 1px solid var(--vscode-widget-border);
            padding-bottom: 16px;
            margin-bottom: 24px;
        }

        .settings-header h1 {
            margin: 0;
            font-size: 24px;
            display: flex;
            align-items: center;
            gap: 8px;
        }

        .codicon {
            font-family: codicon;
            font-size: 16px;
        }

        .settings-content {
            display: flex;
            flex-direction: column;
            gap: 32px;
        }

        .settings-section {
            background-color: var(--vscode-editor-widget-background);
            border: 1px solid var(--vscode-widget-border);
            border-radius: 4px;
            padding: 20px;
        }

        .settings-section h2 {
            margin: 0 0 16px 0;
            font-size: 18px;
            color: var(--vscode-foreground);
        }

        .setting-item {
            margin-bottom: 20px;
        }

        .setting-item:last-child {
            margin-bottom: 0;
        }

        .setting-item label {
            display: block;
            font-weight: 600;
            margin-bottom: 8px;
            color: var(--vscode-foreground);
        }

        .storage-path, .config-info {
            display: flex;
            align-items: center;
            gap: 12px;
            margin-bottom: 8px;
        }

        .storage-path code, .config-info code {
            background-color: var(--vscode-textCodeBlock-background);
            color: var(--vscode-textPreformat-foreground);
            padding: 4px 8px;
            border-radius: 4px;
            font-family: var(--vscode-editor-font-family);
            font-size: var(--vscode-editor-font-size);
            flex: 1;
            word-break: break-all;
        }

        .storage-type {
            color: var(--vscode-descriptionForeground);
            font-size: 12px;
            font-weight: 500;
        }

        .config-status {
            font-size: 12px;
            font-weight: 600;
            padding: 2px 6px;
            border-radius: 3px;
        }

        .config-status.exists {
            color: var(--vscode-testing-iconPassed);
        }

        .config-status.missing {
            color: var(--vscode-testing-iconFailed);
        }

        .setting-description {
            color: var(--vscode-descriptionForeground);
            font-size: 13px;
            margin: 8px 0 16px 0;
            line-height: 1.4;
        }

        .button-group {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }

        .primary-button, .secondary-button {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 8px 16px;
            border: 1px solid transparent;
            border-radius: 4px;
            font-size: 13px;
            font-weight: 500;
            cursor: pointer;
            text-decoration: none;
            transition: all 0.1s ease;
        }

        .primary-button {
            background-color: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border-color: var(--vscode-button-background);
        }

        .primary-button:hover {
            background-color: var(--vscode-button-hoverBackground);
        }

        .secondary-button {
            background-color: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
            border-color: var(--vscode-button-border);
        }

        .secondary-button:hover {
            background-color: var(--vscode-button-secondaryHoverBackground);
        }

        .about-text {
            color: var(--vscode-foreground);
            line-height: 1.6;
            margin: 0;
        }

        @media (max-width: 600px) {
            body {
                padding: 12px;
            }
            
            .button-group {
                flex-direction: column;
            }
            
            .primary-button, .secondary-button {
                justify-content: center;
            }
        }
    </style>
</head>
<body>
    <settings-view></settings-view>
    <script type="module" src="${scriptUri.toString()}"></script>
</body>
</html>`;

            return htmlContent;
        } catch (error) {
            console.error('[SettingsViewProvider] Error generating HTML:', error);
            return `<html><body><h1>Error loading settings</h1><p>${error}</p></body></html>`;
        }
    }
}