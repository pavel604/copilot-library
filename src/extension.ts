// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import { TrainingDataManager, TrainingRecord } from './trainingDataManager';
import { TrainingRecordFormProvider } from './trainingRecordFormProvider';
import { TrainingRecordTreeDataProvider, TrainingRecordTreeItem } from './snippetTreeProvider';
import { TreeViewMode } from './trainingDataModel';
import { TabViewProvider } from './tabViewProvider';
import { TrainingDataSearchManager, SearchQuery, SearchMode } from './trainingDataSearchManager';
import { SearchField } from './searchEngine';
import { CopilotChatParticipantProvider } from './copilotChatParticipantProvider';
import { SettingsViewProvider } from './settingsViewProvider';
import { CopilotEnhancedCommandsManager } from './copilotEnhancedCommands';
import { NotebookDataManager } from './notebookDataManager';
import { NotebookTreeDataProvider, NotebookTreeItem } from './notebookTreeProvider';
import { NotebookViewMode, NotebookMetadata } from './notebookDataModel';
import { GoogleDriveAuthManager } from './storage/googleDrive/googleDriveAuth';
import { GoogleDriveStorageProvider } from './storage/googleDrive/googleDriveProvider';
import { LocalStorageProvider } from './storage/local/localStorageProvider';
import { StorageMigrationManager } from './storage/storageMigration';

export type SelectedCode = {
    content: string;
    language: string;
    filePath: string;
    fileName: string;
    startLine: number;
    endLine: number;
};

const fileNameFromPath = (filePath: string): string => {
    return filePath.split(/[\\/]/).pop() || 'untitled';
};

export const createSelectedCode = (
    document: Pick<vscode.TextDocument, 'languageId' | 'fileName'>,
    content: string,
    startLine: number,
    endLine: number
): SelectedCode | undefined => {
    if (!content.trim()) {
        return undefined;
    }

    return {
        content,
        language: document.languageId,
        filePath: document.fileName,
        fileName: fileNameFromPath(document.fileName),
        startLine,
        endLine
    };
};

export const getSelectedCodeFromEditor = (editor: vscode.TextEditor): SelectedCode | undefined => {
    let content = '';
    let startLine = 1;
    let endLine = 1;

    if (!editor.selection.isEmpty) {
        const selection = editor.selection;
        content = editor.document.getText(selection);
        startLine = selection.start.line + 1;
        endLine = selection.end.line + 1;
    } else {
        content = editor.document.getText();
        endLine = editor.document.lineCount;
    }

    return createSelectedCode(editor.document, content, startLine, endLine);
};

export const getSelectedCodeFromUri = async (uri: vscode.Uri): Promise<SelectedCode | undefined> => {
    const document = await vscode.workspace.openTextDocument(uri);
    const content = document.getText();
    return createSelectedCode(document, content, 1, document.lineCount);
};

/** Extract URI from array argument */
const extractUriFromArray = (arg: any[]): vscode.Uri | undefined => {
    for (const item of arg) {
        if (item instanceof vscode.Uri) {
            return item;
        }
    }
    return undefined;
};

/** Extract URI from object argument */
const extractUriFromObject = (arg: object): vscode.Uri | undefined => {
    const potential = arg as { resourceUri?: vscode.Uri; uri?: vscode.Uri };

    if (potential.resourceUri instanceof vscode.Uri) {
        return potential.resourceUri;
    }

    if (potential.uri instanceof vscode.Uri) {
        return potential.uri;
    }

    return undefined;
};

export const extractUriFromArgs = (args: any[]): vscode.Uri | undefined => {
    for (const arg of args) {
        if (!arg) {
            continue;
        }

        if (arg instanceof vscode.Uri) {
            return arg;
        }

        if (Array.isArray(arg)) {
            const uriFromArray = extractUriFromArray(arg);
            if (uriFromArray) {
                return uriFromArray;
            }
        } else if (typeof arg === 'object') {
            const uriFromObject = extractUriFromObject(arg);
            if (uriFromObject) {
                return uriFromObject;
            }
        }
    }

    return undefined;
};

export const isSameUri = (left?: vscode.Uri, right?: vscode.Uri): boolean => {
    if (!left || !right) {
        return false;
    }

    return left.toString() === right.toString();
};

export const shouldPreferEditorSelection = (
    editor: vscode.TextEditor | undefined,
    resourceUri: vscode.Uri | undefined
): boolean => {
    return !!(editor && !editor.selection.isEmpty && (!resourceUri || isSameUri(editor.document.uri, resourceUri)));
};

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
export function activate(context: vscode.ExtensionContext) {
    try {
        // Initialize managers and providers
        const trainingDataManager = new TrainingDataManager(context);
        const searchManager = new TrainingDataSearchManager(trainingDataManager);
        
        const copilotChatProvider = new CopilotChatParticipantProvider(trainingDataManager, searchManager);
        const copilotEnhancedCommands = new CopilotEnhancedCommandsManager(trainingDataManager);
        
        const formProvider = new TrainingRecordFormProvider(context, trainingDataManager);
        const settingsProvider = new SettingsViewProvider(context, trainingDataManager);
        const treeDataProvider = new TrainingRecordTreeDataProvider(trainingDataManager);

        // Initialize notebook management
        const notebookDataManager = new NotebookDataManager(context);
        const notebookTreeDataProvider = new NotebookTreeDataProvider(notebookDataManager);

    // Register tree view with drag and drop support
    const treeView = vscode.window.createTreeView('snippetLibraryView', {
        treeDataProvider: treeDataProvider,
        showCollapseAll: true,
        canSelectMany: true,
        dragAndDropController: treeDataProvider
    });

    // Register notebook tree view with drag and drop support
    const notebookTreeView = vscode.window.createTreeView('notebooksView', {
        treeDataProvider: notebookTreeDataProvider,
        showCollapseAll: true,
        canSelectMany: true,
        dragAndDropController: notebookTreeDataProvider
    });

    // Setup real-time synchronization: refresh tree view when data changes from other instances
    context.subscriptions.push(
        trainingDataManager.onDataChanged((changeType) => {
            // Refresh tree view when data changes from external sources
            treeDataProvider.refresh();
            
            // Show subtle notification to user about external changes
            let changeTypeText: string;
            if (changeType === 'records') {
                changeTypeText = 'training records';
            } else if (changeType === 'folders') {
                changeTypeText = 'folders';
            } else {
                changeTypeText = 'configuration';
            }
            
            // Show status bar notification about the sync
            vscode.window.setStatusBarMessage(
                `$(sync) Training data synchronized: ${changeTypeText} updated`,
                3000
            );
            
            // Optionally refresh any open form panels with updated folder list
            if (changeType === 'folders') {
                formProvider.refreshActivePanel();
            }
        })
    );

    // Setup real-time synchronization for notebooks
    context.subscriptions.push(
        notebookDataManager.onDataChanged((changeType) => {
            notebookTreeDataProvider.refresh();
            
            let changeTypeText: string;
            if (changeType === 'notebooks') {
                changeTypeText = 'notebooks';
            } else if (changeType === 'folders') {
                changeTypeText = 'notebook folders';
            } else {
                changeTypeText = 'notebook configuration';
            }
            
            vscode.window.setStatusBarMessage(
                `$(sync) Notebook library synchronized: ${changeTypeText} updated`,
                3000
            );
        })
    );

    // Register tab view provider
    const tabViewProvider = new TabViewProvider(context.extensionUri, treeDataProvider);
    const tabViewRegistration = vscode.window.registerWebviewViewProvider(
        TabViewProvider.viewType, 
        tabViewProvider
    );

    // Command: Add Incorrect Snippet
    const addIncorrectSnippetCommand = vscode.commands.registerCommand('copilot-library.addIncorrectSnippet', async (...args: any[]) => {
        const resourceUri = extractUriFromArgs(args);
        const editor = vscode.window.activeTextEditor;
        const preferEditorSelection = shouldPreferEditorSelection(editor, resourceUri);
        let selectedCode: SelectedCode | undefined;

        if (preferEditorSelection && editor) {
            selectedCode = getSelectedCodeFromEditor(editor);
        } else if (resourceUri) {
            try {
                selectedCode = await getSelectedCodeFromUri(resourceUri);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to read file: ${error}`);
                return;
            }
        } else if (editor) {
            selectedCode = getSelectedCodeFromEditor(editor);
        }

        // Show the comprehensive training record form with incorrect snippet pre-populated
        await formProvider.showCreateForm(selectedCode, 'incorrect');
    });

    // Command: Add Correct Snippet
    const addCorrectSnippetCommand = vscode.commands.registerCommand('copilot-library.addCorrectSnippet', async (...args: any[]) => {
        const resourceUri = extractUriFromArgs(args);
        const editor = vscode.window.activeTextEditor;
        const preferEditorSelection = shouldPreferEditorSelection(editor, resourceUri);
        let selectedCode: SelectedCode | undefined;

        if (preferEditorSelection && editor) {
            selectedCode = getSelectedCodeFromEditor(editor);
        } else if (resourceUri) {
            try {
                selectedCode = await getSelectedCodeFromUri(resourceUri);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to read file: ${error}`);
                return;
            }
        } else if (editor) {
            selectedCode = getSelectedCodeFromEditor(editor);
        }

        // Show the comprehensive training record form with correct snippet pre-populated
        await formProvider.showCreateForm(selectedCode, 'correct');
    });

    // Command: Add Incorrect Snippet From File (Explorer context)
    const addIncorrectSnippetFromFileCommand = vscode.commands.registerCommand('copilot-library.addIncorrectSnippetFromFile', async (uri: vscode.Uri) => {
        let selectedCode: SelectedCode | undefined;

        if (uri?.fsPath) {
            try {
                selectedCode = await getSelectedCodeFromUri(uri);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to read file: ${error}`);
                return;
            }
        }

        // Show the comprehensive training record form with incorrect snippet pre-populated
        await formProvider.showCreateForm(selectedCode, 'incorrect');
    });

    // Command: Add Correct Snippet From File (Explorer context)
    const addCorrectSnippetFromFileCommand = vscode.commands.registerCommand('copilot-library.addCorrectSnippetFromFile', async (uri: vscode.Uri) => {
        let selectedCode: SelectedCode | undefined;

        if (uri?.fsPath) {
            try {
                selectedCode = await getSelectedCodeFromUri(uri);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to read file: ${error}`);
                return;
            }
        }

        // Show the comprehensive training record form with correct snippet pre-populated
        await formProvider.showCreateForm(selectedCode, 'correct');
    });

    // Command: Add to Existing Record
    const addToExistingRecordCommand = vscode.commands.registerCommand('copilot-library.addToExistingRecord', async (...args: any[]) => {
        let selectedCode: SelectedCode | undefined;
        const sourceUri = extractUriFromArgs(args);
        const editor = vscode.window.activeTextEditor;
        const preferEditorSelection = shouldPreferEditorSelection(editor, sourceUri);

        if (preferEditorSelection && editor) {
            selectedCode = getSelectedCodeFromEditor(editor);
        } else if (sourceUri) {
            try {
                selectedCode = await getSelectedCodeFromUri(sourceUri);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to read file: ${error}`);
                return;
            }
        }

        if (!selectedCode && editor) {
            selectedCode = getSelectedCodeFromEditor(editor);
        }

        if (!selectedCode) {
            vscode.window.showErrorMessage('No code content found to add to existing record.');
            return;
        }

        // Get all existing training records
        const records = trainingDataManager.getTrainingRecords();
        
        if (records.length === 0) {
            vscode.window.showInformationMessage('No existing training records found. Create a new record first.');
            return;
        }

        // Group records by folder
        const recordsByFolder: { [folder: string]: TrainingRecord[] } = {};
        records.forEach((record: TrainingRecord) => {
            const folder = record.folder || 'Uncategorized';
            if (!recordsByFolder[folder]) {
                recordsByFolder[folder] = [];
            }
            recordsByFolder[folder].push(record);
        });

        // Step 1: Show folder selection
        const folderItems: vscode.QuickPickItem[] = Object.keys(recordsByFolder)
            .sort((a, b) => a.localeCompare(b))
            .map(folderName => ({
                label: `📁 ${folderName}`,
                description: `${recordsByFolder[folderName].length} record${recordsByFolder[folderName].length === 1 ? '' : 's'}`,
                detail: folderName
            }));

        const selectedFolder = await vscode.window.showQuickPick(folderItems, {
            placeHolder: 'Select a folder to see its training records...',
            matchOnDescription: true
        });

        if (!selectedFolder?.detail) {
            return;
        }

        const folderName = selectedFolder.detail;
        const recordsInFolder = recordsByFolder[folderName];

        // Step 2: Show records in the selected folder
        const sortedRecords = [...recordsInFolder].sort((a, b) => a.name.localeCompare(b.name));
        const recordItems: vscode.QuickPickItem[] = sortedRecords
            .map(record => ({
                label: record.name,
                description: record.description || '',
                detail: `${Object.keys(record.correct_response?.files || {}).length} valid, ${Object.keys(record.incorrect_response?.files || {}).length} invalid responses`,
                // Store record data in the item
                data: record
            } as any));

        const selectedItem = await vscode.window.showQuickPick(recordItems, {
            placeHolder: `Select a training record from "${folderName}" to add the code to...`,
            matchOnDescription: true,
            matchOnDetail: true
        });

        if (!selectedItem || !(selectedItem as any).data) {
            return;
        }

        const selectedRecord = (selectedItem as any).data as TrainingRecord;

        // Show QuickPick to choose between valid/invalid response
        const responseTypeItems: vscode.QuickPickItem[] = [
            {
                label: '✅ Add as Valid Response',
                description: 'Add this code as an example of what the model SHOULD generate',
                detail: 'correct'
            },
            {
                label: '❌ Add as Invalid Response', 
                description: 'Add this code as an example of what the model should NOT generate',
                detail: 'incorrect'
            }
        ];

        const responseChoice = await vscode.window.showQuickPick(responseTypeItems, {
            placeHolder: 'How should this code be added to the training record?'
        });

        if (!responseChoice) {
            return;
        }

        const responseType = responseChoice.detail as 'correct' | 'incorrect';

        // Load the existing record into the form for editing with automatic code addition
        await formProvider.showEditForm(selectedRecord);
        
        // Automatically add the selected code snippet to the form after it loads
        setTimeout(() => {
            formProvider.addCodeToCurrentForm(selectedCode, responseType);
        }, 1000); // Give the form time to fully load
    });

    // Command: Show Training Records
    const showRecordsCommand = vscode.commands.registerCommand('copilot-library.showSnippets', () => {
        vscode.commands.executeCommand('workbench.view.explorer');
        vscode.commands.executeCommand('snippetLibraryView.focus');
    });

    // Command: Export Training Dataset
    const exportCommand = vscode.commands.registerCommand('copilot-library.exportToJsonl', async () => {
        try {
            // Check if we're in tag search mode and should export filtered results
            let filePath: string;
            const currentViewMode = treeDataProvider.getCurrentViewMode();
            
            if (currentViewMode === TreeViewMode.TagSearch) {
                // Get filtered records from tree data provider
                const filteredRecords = treeDataProvider.getFilteredRecords();
                
                if (filteredRecords.length === 0) {
                    vscode.window.showWarningMessage('No records match the current search criteria. Nothing to export.');
                    return;
                }
                
                // Confirm export of filtered results
                const userChoice = await vscode.window.showInformationMessage(
                    `Export ${filteredRecords.length} filtered record(s) from tag search?`,
                    { modal: true },
                    'Export Filtered',
                    'Export All Records'
                );
                
                if (userChoice === 'Export Filtered') {
                    filePath = await trainingDataManager.exportFilteredRecords(filteredRecords);
                } else if (userChoice === 'Export All Records') {
                    filePath = await trainingDataManager.exportToJsonl();
                } else {
                    // User cancelled
                    return;
                }
            } else {
                // Normal export - all records
                filePath = await trainingDataManager.exportToJsonl();
            }
            
            const openFile = await vscode.window.showInformationMessage(
                `Training dataset exported to: ${filePath}`,
                'Open File',
                'Open Folder'
            );
            
            if (openFile === 'Open File') {
                await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(filePath));
            } else if (openFile === 'Open Folder') {
                const folderPath = filePath.substring(0, filePath.lastIndexOf('\\') >= 0 ? filePath.lastIndexOf('\\') : filePath.lastIndexOf('/'));
                await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(folderPath));
            }
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to export training dataset: ${error}`);
        }
    });

    // Command: Refresh view
    const refreshCommand = vscode.commands.registerCommand('copilot-library.refreshSnippets', () => {
        treeDataProvider.refresh();
    });

    // Command: Open Extension Config (Settings View)
    const openConfigCommand = vscode.commands.registerCommand('copilot-library.openConfig', async () => {
        try {
            await settingsProvider.show();
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to open settings: ${error}`);
        }
    });

    // Command: Show Dataset Statistics
    const showStatsCommand = vscode.commands.registerCommand('copilot-library.showStats', () => {
        const stats = trainingDataManager.getStats();
        
        const statsMessage = `
Training Dataset Statistics:
• Total Records: ${stats.totalRecords}
• Languages: ${Object.keys(stats.languageDistribution).join(', ')}
• Average Quality: ${stats.averageQuality.toFixed(1)}/5
• Recently Added: ${stats.recentlyAdded}
        `.trim();

        vscode.window.showInformationMessage(statsMessage, 'Export Dataset', 'View Details')
            .then(async selection => {
                if (selection === 'Export Dataset') {
                    vscode.commands.executeCommand('copilot-library.exportToJsonl');
                } else if (selection === 'View Details') {
                    // Show detailed statistics in a new document
                    const detailedStats = JSON.stringify(stats, null, 2);
                    const doc = await vscode.workspace.openTextDocument({
                        content: detailedStats,
                        language: 'json'
                    });
                    await vscode.window.showTextDocument(doc);
                }
            });
    });

    // Command: Clear all training records
    const clearRecordsCommand = vscode.commands.registerCommand('copilot-library.clearSnippets', async () => {
        const result = await vscode.window.showWarningMessage(
            'Are you sure you want to clear all training records? This action cannot be undone.',
            'Clear All',
            'Cancel'
        );
        
        if (result === 'Clear All') {
            trainingDataManager.clear();
            vscode.window.showInformationMessage('All training records cleared');
        }
    });

    // Command: Open Training Record (for tree item clicks)
    const openTrainingRecordCommand = vscode.commands.registerCommand('copilot-library.openTrainingRecord', async (record: TrainingRecord) => {
        await formProvider.showEditForm(record);
    });

    // Command: Edit Training Record (from context menu)
    const editTrainingRecordCommand = vscode.commands.registerCommand('copilot-library.editSnippet', async (item: TrainingRecordTreeItem) => {
        if (item?.record) {
            await formProvider.showEditForm(item.record);
        }
    });

    // Command: Delete Training Record (from context menu)
    const deleteTrainingRecordCommand = vscode.commands.registerCommand('copilot-library.deleteSnippet', async (item: TrainingRecordTreeItem) => {
        if (item?.record) {
            const result = await vscode.window.showWarningMessage(
                `Are you sure you want to delete the training record "${item.record.name}"?`,
                'Delete',
                'Cancel'
            );
            
            if (result === 'Delete') {
                if (trainingDataManager.deleteTrainingRecord(item.record.id)) {
                    vscode.window.showInformationMessage('Training record deleted successfully');
                    treeDataProvider.refresh();
                } else {
                    vscode.window.showErrorMessage('Failed to delete training record');
                }
            }
        }
    });

    // Command: View by Folders
    const viewByFoldersCommand = vscode.commands.registerCommand('copilot-library.viewByFolders', () => {
        treeDataProvider.setViewMode(TreeViewMode.Folders);
        vscode.window.showInformationMessage('Training records grouped by folders');
    });

    // Command: View by Languages
    const viewByLanguagesCommand = vscode.commands.registerCommand('copilot-library.viewByLanguages', () => {
        treeDataProvider.setViewMode(TreeViewMode.Languages);
        vscode.window.showInformationMessage('Training records grouped by languages');
    });

    // Command: Search by Tags
    const searchByTagsCommand = vscode.commands.registerCommand('copilot-library.searchByTags', async () => {
        const searchTerm = await vscode.window.showInputBox({
            prompt: 'Enter tag, keyword, or phrase to search for',
            placeHolder: 'e.g., authentication, react, blazor'
        });

        if (searchTerm !== undefined) { // User didn't cancel
            treeDataProvider.setTagSearchFilter(searchTerm);
            treeDataProvider.setViewMode(TreeViewMode.TagSearch);
            
            if (searchTerm.trim()) {
                vscode.window.showInformationMessage(`Searching for: "${searchTerm}"`);
            } else {
                vscode.window.showInformationMessage('Search cleared');
            }
        }
    });

    // Command: Create Folder
    const createFolderCommand = vscode.commands.registerCommand('copilot-library.createFolder', async (contextItem?: any) => {
        let parentPath: string | null = null;
        let isSubfolderCreation = false;
        
        // Check if this is a valid folder context (right-click on folder)
        if (contextItem?.folderNode?.fullPath) {
            const folderPath = contextItem.folderNode.fullPath;
            // "Uncategorized" represents root level, so don't set parent path
            if (folderPath !== 'Uncategorized') {
                parentPath = folderPath;
            }
            isSubfolderCreation = true;
        } else if (contextItem?.folder) {
            const folderPath = contextItem.folder;
            // "Uncategorized" represents root level, so don't set parent path
            if (folderPath !== 'Uncategorized') {
                parentPath = folderPath;
            }
            isSubfolderCreation = true;
        }
        // If no valid folder context, create at root level (toolbar click)
        
        // Determine the appropriate prompt message
        let prompt: string;
        if (isSubfolderCreation && parentPath) {
            prompt = `Enter name for the new folder inside "${parentPath}"`;
        } else {
            prompt = 'Enter name for the new folder (will be created at root level)';
        }
            
        const folderName = await vscode.window.showInputBox({
            prompt,
            placeHolder: 'e.g., Authentication, Data Access, UI Components'
        });

        if (folderName?.trim()) {
            try {
                const fullPath = trainingDataManager.addFolder(folderName.trim(), parentPath);
                
                // Switch to folders view and refresh to show the new folder
                treeDataProvider.setViewMode(TreeViewMode.Folders);
                treeDataProvider.refresh();
                
                const location = parentPath ? `inside "${parentPath}"` : 'at root level';
                vscode.window.showInformationMessage(`Folder "${fullPath}" created successfully ${location}.`);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to create folder: ${error}`);
            }
        }
    });

    // Command: Delete Folder
    const deleteFolderCommand = vscode.commands.registerCommand('copilot-library.deleteFolder', async (folderItem: any) => {
        // Get folder path from either folderNode (new nested structure) or folder (legacy)
        const folderPath = folderItem?.folderNode?.fullPath || folderItem?.folder;
        
        if (!folderPath) {
            vscode.window.showErrorMessage('No folder selected for deletion.');
            return;
        }
        
        // Prevent deletion of uncategorized folder
        if (folderPath.toLowerCase() === 'uncategorized' || folderPath === '') {
            vscode.window.showWarningMessage('Cannot delete the "Uncategorized" folder.');
            return;
        }

        // Confirm deletion with two options
        const confirmation = await vscode.window.showWarningMessage(
            `What would you like to do with the folder "${folderPath}" and all its subfolders?`,
            { modal: true },
            'Delete folder and files',
            'Delete folder, keep files'
        );

        if (confirmation) {
            try {
                const deleteFiles = confirmation === 'Delete folder and files';
                const result = trainingDataManager.deleteFolder(folderPath, deleteFiles);

                // Refresh the tree view
                treeDataProvider.refresh();
                
                if (deleteFiles) {
                    vscode.window.showInformationMessage(
                        `Folder "${folderPath}" and ${result.deletedCount} training record(s) deleted.`
                    );
                } else {
                    vscode.window.showInformationMessage(
                        `Folder "${folderPath}" deleted. ${result.movedCount} record(s) moved to "Uncategorized".`
                    );
                }
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to delete folder: ${error}`);
            }
        }
    });

    // === SEARCH COMMANDS ===
    
    const searchRecordsCommand = vscode.commands.registerCommand('copilot-library.searchRecords', async () => {
        const query = await vscode.window.showInputBox({
            prompt: 'Search training records',
            placeHolder: 'Enter search terms...'
        });
        
        if (!query) {
            return;
        }
        
        try {
            const results = await searchManager.quickSearch(query, 20);
            
            if (results.length === 0) {
                vscode.window.showInformationMessage('No training records found matching your search.');
                return;
            }
            
            // Show results in a quick pick
            const quickPickItems = results.map(result => ({
                label: result.record.name,
                description: `Score: ${(result.score * 100).toFixed(1)}% - ${result.matchedFields.join(', ')}`,
                detail: result.record.description || result.record.prompt.substring(0, 100) + '...',
                record: result.record
            }));
            
            const selected = await vscode.window.showQuickPick(quickPickItems, {
                placeHolder: `Found ${results.length} training records`,
                matchOnDescription: true,
                matchOnDetail: true
            });
            
            if (selected) {
                // Open the selected record
                vscode.commands.executeCommand('copilot-library.openTrainingRecord', selected.record);
            }
            
        } catch (error) {
            vscode.window.showErrorMessage(`Search failed: ${error}`);
        }
    });
    
    const advancedSearchCommand = vscode.commands.registerCommand('copilot-library.advancedSearch', async () => {
        // Get search configuration
        const searchMode = await vscode.window.showQuickPick(
            [
                { label: 'Exact Match', description: 'Exact string matching', value: 'exact' as SearchMode },
                { label: 'Fuzzy Match', description: 'Approximate matching with typo tolerance', value: 'fuzzy' as SearchMode }
            ],
            { placeHolder: 'Select search mode' }
        );
        
        if (!searchMode) {
            return;
        }
        
        const query = await vscode.window.showInputBox({
            prompt: `Search training records (${searchMode.label})`,
            placeHolder: 'Enter search terms...'
        });
        
        if (!query) {
            return;
        }
        
        // Get search field
        const searchField = await vscode.window.showQuickPick(
            [
                { label: 'All Fields', description: 'Search in all fields', value: SearchField.ALL },
                { label: 'Name', description: 'Search in record names only', value: SearchField.NAME },
                { label: 'Description', description: 'Search in descriptions only', value: SearchField.DESCRIPTION },
                { label: 'Prompt', description: 'Search in prompts only', value: SearchField.PROMPT },
                { label: 'Code Responses', description: 'Search in code responses', value: SearchField.CORRECT_RESPONSE },
                { label: 'Metadata', description: 'Search in metadata (languages, frameworks, topics, custom fields)', value: SearchField.METADATA },
                { label: 'Folder', description: 'Search in folder names', value: SearchField.FOLDER }
            ],
            { placeHolder: 'Select search field' }
        );
        
        if (!searchField) {
            return;
        }
        
        try {
            const searchQuery: SearchQuery = {
                text: query,
                mode: searchMode.value,
                options: {
                    fields: [searchField.value],
                    maxResults: 50
                }
            };
            
            const response = await searchManager.search(searchQuery);
            
            if (response.results.length === 0) {
                vscode.window.showInformationMessage(
                    `No training records found matching "${query}" in ${searchField.label.toLowerCase()}.`
                );
                return;
            }
            
            // Show search statistics
            const statsMessage = `Found ${response.results.length} results in ${response.stats.executionTime}ms using ${response.stats.engine} search`;
            vscode.window.showInformationMessage(statsMessage);
            
            // Show results in a quick pick
            const quickPickItems = response.results.map(result => ({
                label: result.record.name,
                description: `Score: ${(result.score * 100).toFixed(1)}% - ${result.matchedFields.join(', ')}`,
                detail: result.record.description || result.record.prompt.substring(0, 100) + '...',
                record: result.record
            }));
            
            const selected = await vscode.window.showQuickPick(quickPickItems, {
                placeHolder: `Found ${response.results.length} training records`,
                matchOnDescription: true,
                matchOnDetail: true
            });
            
            if (selected) {
                // Open the selected record
                vscode.commands.executeCommand('copilot-library.openTrainingRecord', selected.record);
            }
            
        } catch (error) {
            vscode.window.showErrorMessage(`Advanced search failed: ${error}`);
        }
    });
    
    const findSimilarCommand = vscode.commands.registerCommand('copilot-library.findSimilar', async (item: TrainingRecordTreeItem) => {
        if (!item?.record) {
            vscode.window.showErrorMessage('Please select a training record first.');
            return;
        }
        
        try {
            const similarRecords = await searchManager.findSimilar(item.record, 10);
            
            if (similarRecords.length === 0) {
                vscode.window.showInformationMessage('No similar training records found.');
                return;
            }
            
            // Show similar records in a quick pick
            const quickPickItems = similarRecords.map(result => ({
                label: result.record.name,
                description: `Similarity: ${(result.score * 100).toFixed(1)}% - ${result.matchedFields.join(', ')}`,
                detail: result.record.description || result.record.prompt.substring(0, 100) + '...',
                record: result.record
            }));
            
            const selected = await vscode.window.showQuickPick(quickPickItems, {
                placeHolder: `Found ${similarRecords.length} similar records to "${item.record.name}"`,
                matchOnDescription: true,
                matchOnDetail: true
            });
            
            if (selected) {
                // Open the selected record
                vscode.commands.executeCommand('copilot-library.openTrainingRecord', selected.record);
            }
            
        } catch (error) {
            vscode.window.showErrorMessage(`Find similar failed: ${error}`);
        }
    });
    
    const searchStatsCommand = vscode.commands.registerCommand('copilot-library.searchStats', () => {
        const stats = searchManager.getSearchStats();
        
        const message = `Training Data Search Statistics:
        
📊 Total Records: ${stats.totalRecords}
🔧 Languages: ${stats.languages.length} (${stats.languages.join(', ')})
⚙️ Frameworks: ${stats.frameworks.length} (${stats.frameworks.join(', ')})
📂 Topics: ${stats.topics.length} (${stats.topics.join(', ')})
📁 Folders: ${stats.folders.length} (${stats.folders.join(', ')})

Available Search Engines:
${searchManager.getAvailableEngines().map(engine => '• ' + engine.name + ': ' + engine.description).join('\n')}`;
        
        vscode.window.showInformationMessage(message, { modal: true });
    });

    // Show storage location command
    const showStorageLocationCommand = vscode.commands.registerCommand('copilot-library.showStorageLocation', async () => {
        const currentStoragePath = trainingDataManager.getStoragePath();
        const config = vscode.workspace.getConfiguration('copilotLibrary');
        const customStoragePath = config.get<string>('storagePath', '').trim();
        
        const message = customStoragePath 
            ? `Training data is stored in custom location:\n${currentStoragePath}\n\nTo change this, modify the 'copilotLibrary.storagePath' setting.`
            : `Training data is stored in default extension storage:\n${currentStoragePath}\n\nTo use a cloud-synced folder, set the 'copilotLibrary.storagePath' setting.`;
        
        const action = await vscode.window.showInformationMessage(
            message, 
            { modal: true },
            'Open Settings',
            'Open Storage Folder',
            'Refresh Storage'
        );
        
        if (action === 'Open Settings') {
            await vscode.commands.executeCommand('workbench.action.openSettings', 'copilotLibrary.storagePath');
        } else if (action === 'Open Storage Folder') {
            await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(currentStoragePath), { forceNewWindow: true });
        } else if (action === 'Refresh Storage') {
            await trainingDataManager.handleStoragePathChange();
        }
    });

    // === NOTEBOOK COMMANDS ===

    // Command: Add Notebook
    const addNotebookCommand = vscode.commands.registerCommand('copilot-library.addNotebook', async (uri: vscode.Uri) => {
        if (!uri?.fsPath) {
            vscode.window.showErrorMessage('No notebook file selected.');
            return;
        }

        try {
            // Prompt for folder
            const folders = notebookDataManager.getFolders();
            const folderItems: vscode.QuickPickItem[] = [
                { label: 'Uncategorized', description: 'No folder' }
            ];
            
            const sortedFolders = [...folders].sort((a, b) => a.fullPath.localeCompare(b.fullPath));
            for (const folder of sortedFolders) {
                folderItems.push({
                    label: folder.fullPath,
                    description: folder.name
                });
            }

            const selectedFolder = await vscode.window.showQuickPick(folderItems, {
                placeHolder: 'Select a folder for this notebook'
            });

            if (!selectedFolder) {
                return;
            }

            const folder = selectedFolder.label === 'Uncategorized' ? 'Uncategorized' : selectedFolder.label;

            // Prompt for tags (optional)
            const tagsInput = await vscode.window.showInputBox({
                prompt: 'Enter tags for this notebook (comma-separated, optional)',
                placeHolder: 'e.g., machine-learning, data-analysis, tutorial'
            });

            const tags = tagsInput ? tagsInput.split(',').map(t => t.trim()).filter(Boolean) : [];

            // Prompt for description (optional)
            const description = await vscode.window.showInputBox({
                prompt: 'Enter a description for this notebook (optional)',
                placeHolder: 'e.g., Customer churn prediction model'
            });

            const notebook = notebookDataManager.addNotebook(uri.fsPath, folder, {
                tags,
                description
            });

            notebookTreeDataProvider.refresh();
            vscode.window.showInformationMessage(`Notebook "${notebook.name}" added to library.`);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to add notebook: ${error}`);
        }
    });

    // Command: Open Notebook
    const openNotebookCommand = vscode.commands.registerCommand('copilot-library.openNotebook', async (item: NotebookTreeItem | NotebookMetadata) => {
        // Handle both NotebookTreeItem and direct NotebookMetadata
        const notebook = item instanceof NotebookTreeItem ? item.notebook : item;
        
        if (!notebook) {
            vscode.window.showErrorMessage('No notebook selected.');
            return;
        }

        try {
            const uri = vscode.Uri.file(notebook.filePath);
            await vscode.commands.executeCommand('vscode.open', uri);
            
            // Update last opened timestamp
            notebookDataManager.updateLastOpened(notebook.id);
        } catch (error) {
            vscode.window.showErrorMessage(`Failed to open notebook: ${error}`);
        }
    });

    // Command: Delete Notebook
    const deleteNotebookCommand = vscode.commands.registerCommand('copilot-library.deleteNotebook', async (item: NotebookTreeItem) => {
        if (!item?.notebook) {
            vscode.window.showErrorMessage('No notebook selected.');
            return;
        }

        const result = await vscode.window.showWarningMessage(
            `Are you sure you want to remove "${item.notebook.name}" from the library? (The file will not be deleted)`,
            'Remove',
            'Cancel'
        );

        if (result === 'Remove') {
            if (notebookDataManager.deleteNotebook(item.notebook.id)) {
                notebookTreeDataProvider.refresh();
                vscode.window.showInformationMessage('Notebook removed from library.');
            } else {
                vscode.window.showErrorMessage('Failed to remove notebook.');
            }
        }
    });

    // Command: Edit Notebook Metadata
    const editNotebookMetadataCommand = vscode.commands.registerCommand('copilot-library.editNotebookMetadata', async (item: NotebookTreeItem) => {
        if (!item?.notebook) {
            vscode.window.showErrorMessage('No notebook selected.');
            return;
        }

        const notebook = item.notebook;

        // Edit description
        const description = await vscode.window.showInputBox({
            prompt: 'Edit notebook description',
            value: notebook.description || '',
            placeHolder: 'Enter a description for this notebook'
        });

        if (description === undefined) {
            return; // User cancelled
        }

        // Edit tags
        const tagsInput = await vscode.window.showInputBox({
            prompt: 'Edit tags (comma-separated)',
            value: notebook.tags?.join(', ') || '',
            placeHolder: 'e.g., machine-learning, data-analysis'
        });

        if (tagsInput === undefined) {
            return; // User cancelled
        }

        const tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);

        // Update notebook
        if (notebookDataManager.updateNotebook(notebook.id, { description, tags })) {
            notebookTreeDataProvider.refresh();
            vscode.window.showInformationMessage('Notebook metadata updated.');
        } else {
            vscode.window.showErrorMessage('Failed to update notebook metadata.');
        }
    });

    // Command: Refresh Notebooks
    const refreshNotebooksCommand = vscode.commands.registerCommand('copilot-library.refreshNotebooks', () => {
        notebookTreeDataProvider.refresh();
    });

    // Command: View by Folders
    const viewNotebooksByFoldersCommand = vscode.commands.registerCommand('copilot-library.viewNotebooksByFolders', () => {
        notebookTreeDataProvider.setViewMode(NotebookViewMode.Folders);
        vscode.window.showInformationMessage('Notebooks grouped by folders');
    });

    // Command: View by Languages
    const viewNotebooksByLanguagesCommand = vscode.commands.registerCommand('copilot-library.viewNotebooksByLanguages', () => {
        notebookTreeDataProvider.setViewMode(NotebookViewMode.Languages);
        vscode.window.showInformationMessage('Notebooks grouped by languages');
    });

    // Command: View Recently Opened
    const viewNotebooksByRecentlyOpenedCommand = vscode.commands.registerCommand('copilot-library.viewNotebooksByRecentlyOpened', () => {
        notebookTreeDataProvider.setViewMode(NotebookViewMode.RecentlyOpened);
        vscode.window.showInformationMessage('Showing recently opened notebooks');
    });

    // Command: Search Notebooks by Tags
    const searchNotebooksByTagsCommand = vscode.commands.registerCommand('copilot-library.searchNotebooksByTags', async () => {
        const searchTerm = await vscode.window.showInputBox({
            prompt: 'Enter tag, keyword, or phrase to search notebooks',
            placeHolder: 'e.g., machine-learning, tutorial, data-analysis'
        });

        if (searchTerm !== undefined) {
            notebookTreeDataProvider.setTagSearchFilter(searchTerm);
            notebookTreeDataProvider.setViewMode(NotebookViewMode.TagSearch);
            
            if (searchTerm.trim()) {
                vscode.window.showInformationMessage(`Searching notebooks for: "${searchTerm}"`);
            } else {
                vscode.window.showInformationMessage('Notebook search cleared');
            }
        }
    });

    // Command: Create Notebook Folder
    const createNotebookFolderCommand = vscode.commands.registerCommand('copilot-library.createNotebookFolder', async (contextItem?: any) => {
        let parentPath: string | null = null;
        let isSubfolderCreation = false;
        
        if (contextItem?.folderNode?.fullPath) {
            const folderPath = contextItem.folderNode.fullPath;
            if (folderPath !== 'Uncategorized') {
                parentPath = folderPath;
            }
            isSubfolderCreation = true;
        }
        
        let prompt: string;
        if (isSubfolderCreation && parentPath) {
            prompt = `Enter name for the new notebook folder inside "${parentPath}"`;
        } else {
            prompt = 'Enter name for the new notebook folder (will be created at root level)';
        }
            
        const folderName = await vscode.window.showInputBox({
            prompt,
            placeHolder: 'e.g., Machine Learning, Data Analysis, Tutorials'
        });

        if (folderName?.trim()) {
            try {
                const fullPath = notebookDataManager.addFolder(folderName.trim(), parentPath);
                notebookTreeDataProvider.setViewMode(NotebookViewMode.Folders);
                notebookTreeDataProvider.refresh();
                
                const location = parentPath ? `inside "${parentPath}"` : 'at root level';
                vscode.window.showInformationMessage(`Notebook folder "${fullPath}" created successfully ${location}.`);
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to create notebook folder: ${error}`);
            }
        }
    });

    // Command: Delete Notebook Folder
    const deleteNotebookFolderCommand = vscode.commands.registerCommand('copilot-library.deleteNotebookFolder', async (folderItem: any) => {
        const folderPath = folderItem?.folderNode?.fullPath;
        
        if (!folderPath) {
            vscode.window.showErrorMessage('No folder selected for deletion.');
            return;
        }
        
        if (folderPath.toLowerCase() === 'uncategorized' || folderPath === '') {
            vscode.window.showWarningMessage('Cannot delete the "Uncategorized" folder.');
            return;
        }

        const confirmation = await vscode.window.showWarningMessage(
            `What would you like to do with the notebook folder "${folderPath}" and all its subfolders?`,
            { modal: true },
            'Delete folder and remove notebooks',
            'Delete folder, keep notebooks'
        );

        if (confirmation) {
            try {
                const deleteNotebooks = confirmation === 'Delete folder and remove notebooks';
                const result = notebookDataManager.deleteFolder(folderPath, deleteNotebooks);

                notebookTreeDataProvider.refresh();
                
                if (deleteNotebooks) {
                    vscode.window.showInformationMessage(
                        `Notebook folder "${folderPath}" and ${result.deletedCount} notebook(s) removed.`
                    );
                } else {
                    vscode.window.showInformationMessage(
                        `Notebook folder "${folderPath}" deleted. ${result.movedCount} notebook(s) moved to "Uncategorized".`
                    );
                }
            } catch (error) {
                vscode.window.showErrorMessage(`Failed to delete notebook folder: ${error}`);
            }
        }
    });

    // === GOOGLE DRIVE STORAGE COMMANDS ===

    // Command: Connect to Google Drive (combines setup and connect)
    const googleDriveSetupCommand = vscode.commands.registerCommand('copilot-library.googleDrive.setup', async () => {
        try {
            const authManager = new GoogleDriveAuthManager(context);
            
            // Show informational message
            await vscode.window.showInformationMessage(
                'You will be prompted to sign in to Google with your email and password. VS Code will handle the authentication securely.',
                'Continue'
            );
            
            // Authenticate using VS Code's built-in Google auth
            await authManager.authenticate();
            
            vscode.window.showInformationMessage('Successfully signed in to Google Drive! You can now use Google Drive storage.');
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to sign in to Google Drive: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    });

    // Command: Connect to Google Drive
    const googleDriveConnectCommand = vscode.commands.registerCommand('copilot-library.googleDrive.connect', async () => {
        try {
            const config = vscode.workspace.getConfiguration('copilotLibrary.storage');
            const currentType = config.get<string>('type', 'local');

            if (currentType === 'googleDrive') {
                vscode.window.showInformationMessage('Already using Google Drive storage.');
                return;
            }

            // Switch to Google Drive storage
            await config.update('type', 'googleDrive', vscode.ConfigurationTarget.Global);

            const migrate = await vscode.window.showInformationMessage(
                'Switched to Google Drive storage. Would you like to migrate your existing data?',
                'Migrate Now',
                'Later'
            );

            if (migrate === 'Migrate Now') {
                await vscode.commands.executeCommand('copilot-library.migrateToGoogleDrive');
            } else {
                vscode.window.showInformationMessage(
                    'You can migrate your data later using "Migrate Data to Google Drive" command.'
                );
            }
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to connect to Google Drive: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    });

    // Command: Disconnect from Google Drive
    const googleDriveDisconnectCommand = vscode.commands.registerCommand('copilot-library.googleDrive.disconnect', async () => {
        try {
            const config = vscode.workspace.getConfiguration('copilotLibrary.storage');
            const currentType = config.get<string>('type', 'local');

            if (currentType !== 'googleDrive') {
                vscode.window.showInformationMessage('Not currently using Google Drive storage.');
                return;
            }

            const result = await vscode.window.showWarningMessage(
                'Disconnect from Google Drive? Your data will remain in Google Drive but won\'t sync anymore.',
                { modal: true },
                'Switch to Local',
                'Just Disconnect',
                'Cancel'
            );

            if (result === 'Switch to Local') {
                await config.update('type', 'local', vscode.ConfigurationTarget.Global);
                vscode.window.showInformationMessage('Switched to local storage. Use migration command to copy data from Google Drive.');
            } else if (result === 'Just Disconnect') {
                const authManager = new GoogleDriveAuthManager(context);
                await authManager.disconnect();
                vscode.window.showInformationMessage('Disconnected from Google Drive (storage type unchanged).');
            }
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to disconnect from Google Drive: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    });

    // Command: Clear Google Drive Credentials
    const clearGoogleDriveCredentialsCommand = vscode.commands.registerCommand('copilot-library.googleDrive.clearCredentials', async () => {
        try {
            const result = await vscode.window.showWarningMessage(
                'This will remove your stored Google Cloud OAuth credentials. You will need to re-enter them to use Google Drive.',
                { modal: true },
                'Clear Credentials',
                'Cancel'
            );

            if (result === 'Clear Credentials') {
                const authManager = new GoogleDriveAuthManager(context);
                await authManager.clearCredentials();
                vscode.window.showInformationMessage('Google Drive credentials cleared.');
            }
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to clear credentials: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    });

    // Command: Migrate to Google Drive
    const migrateToGoogleDriveCommand = vscode.commands.registerCommand('copilot-library.migrateToGoogleDrive', async () => {
        try {
            // Create storage providers
            const localPath = trainingDataManager.getStoragePath();
            const localProvider = new LocalStorageProvider(localPath);
            await localProvider.initialize();

            const authManager = new GoogleDriveAuthManager(context);
            const config = vscode.workspace.getConfiguration('copilotLibrary.storage.googleDrive');
            const folderName = config.get<string>('folderName', 'Copilot Library');
            const googleDriveProvider = new GoogleDriveStorageProvider(authManager, folderName);
            await googleDriveProvider.initialize();

            // Migrate data
            const migrationManager = new StorageMigrationManager();
            await migrationManager.migrateWithProgress(localProvider, googleDriveProvider);

            vscode.window.showInformationMessage(
                'Data migration to Google Drive completed successfully! Reload the window for changes to take effect.',
                'Reload Window'
            ).then(selection => {
                if (selection === 'Reload Window') {
                    vscode.commands.executeCommand('workbench.action.reloadWindow');
                }
            });
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to migrate to Google Drive: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    });

    // Command: Migrate to Local Storage
    const migrateToLocalCommand = vscode.commands.registerCommand('copilot-library.migrateToLocal', async () => {
        try {
            // Create storage providers
            const authManager = new GoogleDriveAuthManager(context);
            const config = vscode.workspace.getConfiguration('copilotLibrary.storage.googleDrive');
            const folderName = config.get<string>('folderName', 'Copilot Library');
            const googleDriveProvider = new GoogleDriveStorageProvider(authManager, folderName);
            await googleDriveProvider.initialize();

            const localPath = trainingDataManager.getStoragePath();
            const localProvider = new LocalStorageProvider(localPath);
            await localProvider.initialize();

            // Migrate data
            const migrationManager = new StorageMigrationManager();
            await migrationManager.migrateWithProgress(googleDriveProvider, localProvider);

            vscode.window.showInformationMessage(
                'Data migration to local storage completed successfully! Reload the window for changes to take effect.',
                'Reload Window'
            ).then(selection => {
                if (selection === 'Reload Window') {
                    vscode.commands.executeCommand('workbench.action.reloadWindow');
                }
            });
        } catch (error) {
            vscode.window.showErrorMessage(
                `Failed to migrate to local storage: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    });

    // Register enhanced Copilot commands
    copilotEnhancedCommands.registerCommands(context);



    // Register all commands and providers
    context.subscriptions.push(
        addIncorrectSnippetCommand,
        addCorrectSnippetCommand,
        addIncorrectSnippetFromFileCommand,
        addCorrectSnippetFromFileCommand,
        addToExistingRecordCommand,
        showRecordsCommand,
        exportCommand,
        refreshCommand,
        openConfigCommand,
        showStatsCommand,
        clearRecordsCommand,
        openTrainingRecordCommand,
        editTrainingRecordCommand,
        deleteTrainingRecordCommand,
        viewByFoldersCommand,
        viewByLanguagesCommand,
        searchByTagsCommand,
        createFolderCommand,
        deleteFolderCommand,
        searchRecordsCommand,
        advancedSearchCommand,
        findSimilarCommand,
        searchStatsCommand,
        showStorageLocationCommand,
        addNotebookCommand,
        openNotebookCommand,
        deleteNotebookCommand,
        editNotebookMetadataCommand,
        refreshNotebooksCommand,
        viewNotebooksByFoldersCommand,
        viewNotebooksByLanguagesCommand,
        viewNotebooksByRecentlyOpenedCommand,
        searchNotebooksByTagsCommand,
        createNotebookFolderCommand,
        deleteNotebookFolderCommand,
        googleDriveSetupCommand,
        googleDriveConnectCommand,
        googleDriveDisconnectCommand,
        clearGoogleDriveCredentialsCommand,
        migrateToGoogleDriveCommand,
        migrateToLocalCommand,
        treeView,
        notebookTreeView,
        tabViewRegistration,
        // Dispose chat participant when extension deactivates
        { dispose: () => copilotChatProvider.dispose() }
    );

    // Register configuration change listener
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(async e => {
            if (e.affectsConfiguration('copilotLibrary')) {
                // Handle storage path changes
                if (e.affectsConfiguration('copilotLibrary.storagePath')) {
                    await trainingDataManager.handleStoragePathChange();
                    notebookDataManager.handleStoragePathChange();
                }
                
                // Handle chat participant configuration changes
                if (e.affectsConfiguration('copilotLibrary.copilot.chatParticipant')) {
                    copilotChatProvider.updateConfiguration();
                }
            }
        })
    );

    } catch (error) {
        console.error('Failed to activate Copilot Library extension:', error);
        vscode.window.showErrorMessage(
            `Copilot Library failed to activate: ${error instanceof Error ? error.message : 'Unknown error'}`
        );
    }
}

// This method is called when your extension is deactivated
export function deactivate() {
    // Cleanup will be handled automatically by VS Code disposing the context subscriptions
}
