/**
 * Tab View Provider
 * 
 * Provides a webview-based tab interface for switching between different view modes
 * (folders, languages, tag search) in the VS Code extension. Handles user interactions
 * and coordinates with the tree data provider to update the main tree view display.
 */

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { TreeViewMode } from './trainingDataModel';
import { TrainingRecordTreeDataProvider } from './snippetTreeProvider';

export class TabViewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'snippetLibraryTabView';

    private _view?: vscode.WebviewView;
    private _currentMode: TreeViewMode = TreeViewMode.Folders;

    /** Initializes the tab view provider with extension URI and tree data provider references */
    constructor(
        private readonly _extensionUri: vscode.Uri,
        private readonly _treeDataProvider: TrainingRecordTreeDataProvider
    ) {}

    /** Sets up the webview with HTML content, message handling, and initial state */
    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;

        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                this._extensionUri,
                vscode.Uri.file(path.join(this._extensionUri.fsPath, 'src'))
            ]
        };

        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

        webviewView.webview.onDidReceiveMessage(data => {
            switch (data.type) {
                case 'switchTab':
                    this._switchTab(data.mode);
                    break;
                case 'searchByTags':
                    this._searchByTags(data.searchTerm);
                    break;
            }
        });

        // Set initial mode to Folders and update tree provider
        this._currentMode = TreeViewMode.Folders;
        this._treeDataProvider.setViewMode(TreeViewMode.Folders);
        
        // Set initial context for conditional UI elements
        vscode.commands.executeCommand('setContext', 'snippetLibraryView.viewMode', TreeViewMode.Folders);
    }

    /** Changes the tree view mode and updates context for conditional UI elements */
    private _switchTab(mode: TreeViewMode) {
        
        // Only proceed if mode actually changed
        if (this._currentMode === mode) {
            return;
        }
        
        this._currentMode = mode;
        
        // Update the tree data provider
        this._treeDataProvider.setViewMode(mode);

        // Set context variable for conditional UI elements
        vscode.commands.executeCommand('setContext', 'snippetLibraryView.viewMode', mode);
    }

    /** Activates tag search mode with the provided search term */
    private async _searchByTags(searchTerm: string) {
        this._treeDataProvider.setTagSearchFilter(searchTerm);
        this._treeDataProvider.setViewMode(TreeViewMode.TagSearch);
        this._currentMode = TreeViewMode.TagSearch;

        // Set context variable for conditional UI elements
        vscode.commands.executeCommand('setContext', 'snippetLibraryView.viewMode', TreeViewMode.TagSearch);

        // Log the search for debugging (no user notification needed)
    }

    /** Loads HTML content for the webview with fallback error handling */
    private _getHtmlForWebview(webview: vscode.Webview): string {
        try {
            // Get path to HTML file - check both development and production locations
            let htmlPath = path.join(this._extensionUri.fsPath, 'src', 'tabView.html');
            
            // If in production (compiled), look in dist folder
            if (!fs.existsSync(htmlPath)) {
                htmlPath = path.join(this._extensionUri.fsPath, 'dist', 'src', 'tabView.html');
            }
            
            // Read HTML file
            const htmlContent = fs.readFileSync(htmlPath, 'utf8');
            
            return htmlContent;
        } catch (error) {
            // Log the error and fallback to basic HTML if file can't be loaded
            console.error('Failed to load tabView.html:', error);
            return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>View Tabs</title>
    <style>
        body {
            margin: 0;
            padding: 0;
            font-family: var(--vscode-font-family);
            color: var(--vscode-foreground);
            background-color: var(--vscode-sideBar-background);
        }
    </style>
</head>
<body>
    <div>Failed to load tab view. Please check the extension installation.</div>
</body>
</html>`;
        }
    }
}