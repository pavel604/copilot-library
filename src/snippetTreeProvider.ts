/**
 * Training Record Tree Provider
 * 
 * Provides tree view functionality for displaying training records in VS Code's explorer.
 * Supports multiple view modes (folders, languages, tag search) and hierarchical grouping
 * of training records with rich metadata display and interactive navigation.
 */

import * as vscode from 'vscode';
import { TrainingRecord, TrainingDataManager, FolderTreeNode } from './trainingDataManager';
import { TreeViewMode } from './trainingDataModel';

export class TrainingRecordTreeItem extends vscode.TreeItem {
    constructor(
        public readonly record: TrainingRecord,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(record.name, collapsibleState);
        
        const languages = Array.isArray(record.metadata.languages) ? record.metadata.languages : [];
        const languageText = languages.length > 0 ? languages.join(', ') : 'Other';
        
        // Build tooltip with metadata fields
        const tooltipParts: string[] = [record.name];
        if (record.description) {
            tooltipParts.push(`Description: ${record.description}`);
        }
        
        // Add all metadata fields
        Object.entries(record.metadata).forEach(([key, value]) => {
            if (Array.isArray(value) && value.length > 0) {
                const displayValue = value.join(', ');
                tooltipParts.push(`${key.charAt(0).toUpperCase() + key.slice(1)}: ${displayValue}`);
            } else if (typeof value === 'string' && value.trim()) {
                tooltipParts.push(`${key.charAt(0).toUpperCase() + key.slice(1)}: ${value}`);
            }
        });
        
        this.tooltip = tooltipParts.join('\n');
        this.description = languageText;
        this.contextValue = 'snippet';
        
        // Set icon based on primary language
        this.iconPath = new vscode.ThemeIcon(this.getRecordIcon(record));
        
        // Add command to open record when clicked
        this.command = {
            command: 'copilot-library.openTrainingRecord',
            title: 'Open Training Record',
            arguments: [record]
        };
    }

    /** Selects appropriate VS Code theme icon based on the record's primary programming language */
    private getRecordIcon(record: TrainingRecord): string {
        // Choose icon based on primary language or use default
        const languages = Array.isArray(record.metadata.languages) ? record.metadata.languages : [];
        if (languages.length > 0) {
            const primaryLang = languages[0].toLowerCase();
            switch (primaryLang) {
                case 'javascript':
                case 'typescript':
                    return 'symbol-variable';
                case 'csharp':
                    return 'symbol-class';
                case 'python':
                    return 'symbol-function';
                case 'html':
                    return 'symbol-markup';
                default:
                    return 'symbol-file';
            }
        }
        return 'symbol-file';
    }
}

export class LanguageGroupItem extends vscode.TreeItem {
    /** Creates a tree item for grouping training records by programming language */
    constructor(
        public readonly language: string,
        public readonly count: number,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(language, collapsibleState);
        
        this.tooltip = `${count} training records in ${language}`;
        this.description = `${count} record${count !== 1 ? 's' : ''}`;
        this.contextValue = 'languageGroup';
        this.iconPath = new vscode.ThemeIcon('folder');
    }
}

export class FolderGroupItem extends vscode.TreeItem {
    /** Creates a tree item for grouping training records by folder with context-sensitive actions */
    constructor(
        public readonly folder: string,
        public readonly count: number,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(folder, collapsibleState);
        
        this.tooltip = `${count} training records in folder "${folder}"`;
        this.description = `${count} record${count !== 1 ? 's' : ''}`;
        
        // Set different context values for deletable vs non-deletable folders
        const isUncategorized = folder.toLowerCase() === 'uncategorized' || folder === '';
        this.contextValue = isUncategorized ? 'folderGroupUncategorized' : 'folderGroup';
        
        this.iconPath = new vscode.ThemeIcon('folder');
    }
}

export class FolderTreeItem extends vscode.TreeItem {
    /** Creates a tree item for nested folder structure */
    constructor(
        public readonly folderNode: FolderTreeNode,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(folderNode.name, collapsibleState);
        
        // Build description showing folders and total records
        const parts: string[] = [];
        if (folderNode.folderCount > 0) {
            parts.push(`${folderNode.folderCount} folder${folderNode.folderCount !== 1 ? 's' : ''}`);
        }
        if (folderNode.totalRecordCount > 0) {
            parts.push(`${folderNode.totalRecordCount} record${folderNode.totalRecordCount !== 1 ? 's' : ''}`);
        }
        
        this.description = parts.length > 0 ? parts.join(', ') : 'empty';
        
        // Set different context values for deletable vs non-deletable folders
        const isUncategorized = folderNode.fullPath.toLowerCase() === 'uncategorized';
        this.contextValue = isUncategorized ? 'folderGroupUncategorized' : 'folderGroup';
        
        this.iconPath = new vscode.ThemeIcon('folder');
        
        // Store the full path for folder operations
        this.id = folderNode.fullPath;
    }
}



type TreeItem = TrainingRecordTreeItem | LanguageGroupItem | FolderGroupItem | FolderTreeItem;
type TreeDataChangeEvent = TreeItem | undefined | null | void;

export class TrainingRecordTreeDataProvider implements vscode.TreeDataProvider<TreeItem>, vscode.TreeDragAndDropController<TreeItem> {
    private readonly _onDidChangeTreeData: vscode.EventEmitter<TreeDataChangeEvent> = new vscode.EventEmitter<TreeDataChangeEvent>();
    readonly onDidChangeTreeData: vscode.Event<TreeDataChangeEvent> = this._onDidChangeTreeData.event;
    
    private currentViewMode: TreeViewMode = TreeViewMode.Languages;
    private tagSearchFilter: string = '';

    // Drag and drop configuration
    readonly dropMimeTypes = ['application/vnd.code.tree.trainingRecord', 'application/vnd.code.tree.folder'];
    readonly dragMimeTypes = ['application/vnd.code.tree.trainingRecord', 'application/vnd.code.tree.folder'];

    constructor(private readonly trainingDataManager: TrainingDataManager) {}

    /** Triggers a complete refresh of the tree view display */
    refresh(): void {
        this._onDidChangeTreeData.fire(undefined);
    }

    /** Changes the tree view grouping mode and refreshes the display */
    setViewMode(mode: TreeViewMode): void {
        this.currentViewMode = mode;
        this.refresh();
    }

    /** Sets the search filter for tag-based filtering and refreshes if in tag search mode */
    setTagSearchFilter(filter: string): void {
        this.tagSearchFilter = filter;
        if (this.currentViewMode === TreeViewMode.TagSearch) {
            this.refresh();
        }
    }

    /** Returns the currently active tree view mode */
    getCurrentViewMode(): TreeViewMode {
        return this.currentViewMode;
    }

    /** Returns training records filtered by current search criteria or all records */
    getFilteredRecords(): TrainingRecord[] {
        const allRecords = this.trainingDataManager.getTrainingRecords();
        
        if (this.currentViewMode === TreeViewMode.TagSearch && this.tagSearchFilter.trim()) {
            const searchTerm = this.tagSearchFilter.toLowerCase();
            return allRecords.filter(record => {
                // Search in metadata fields and record properties
                const searchFields = [
                    record.name,
                    record.description || ''
                ];

                // Add all metadata fields that are arrays of strings
                Object.values(record.metadata).forEach(value => {
                    if (Array.isArray(value)) {
                        searchFields.push(...value.filter(item => typeof item === 'string'));
                    }
                });

                return searchFields.some(field => 
                    field.toLowerCase().includes(searchTerm)
                );
            });
        }
        
        // If not in tag search mode, return all records
        return allRecords;
    }

    /** Returns the tree item representation for VS Code's tree view */
    getTreeItem(element: TreeItem): vscode.TreeItem {
        return element;
    }

    /** Returns child items for tree hierarchy based on element type and view mode */
    getChildren(element?: TreeItem): Thenable<TreeItem[]> {
        if (!element) {
            // Root level - return main categories based on view mode
            return Promise.resolve(this.getRootItems());
        } else if (element instanceof LanguageGroupItem) {
            // Language group - return records for that language
            return Promise.resolve(this.getRecordsForLanguage(element.language));
        } else if (element instanceof FolderGroupItem) {
            // Legacy folder group - return records for that folder
            return Promise.resolve(this.getRecordsForFolder(element.folder));
        } else if (element instanceof FolderTreeItem) {
            // Nested folder tree item - return child folders and records
            const children: TreeItem[] = [];
            
            // Add child folders
            element.folderNode.children.forEach(childNode => {
                const hasChildren = childNode.children.length > 0 || childNode.recordCount > 0;
                children.push(new FolderTreeItem(
                    childNode,
                    hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
                ));
            });
            
            // Add records for this folder
            const records = this.getRecordsForFolder(element.folderNode.fullPath);
            children.push(...records);
            
            return Promise.resolve(children);
        } else {
            // Training record item - no children
            return Promise.resolve([]);
        }
    }

    /** Returns top-level tree items based on current view mode */
    private getRootItems(): TreeItem[] {
        const records = this.trainingDataManager.getTrainingRecords();
        
        switch (this.currentViewMode) {
            case TreeViewMode.Folders:
                return this.getFolderGroupItems(records);
            case TreeViewMode.Languages:
                return this.getLanguageGroupItems(records);
            case TreeViewMode.TagSearch:
                return this.getTagSearchItems(records);
            default:
                return this.getLanguageGroupItems(records);
        }
    }

    /** Creates folder group items with record counts, including nested folder structure */
    private getFolderGroupItems(records: TrainingRecord[]): TreeItem[] {
        const folderTree = this.trainingDataManager.getFolderTree();
        
        return folderTree.map(folderNode => {
            const hasChildren = folderNode.children.length > 0 || folderNode.recordCount > 0;
            return new FolderTreeItem(
                folderNode,
                hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
            );
        });
    }

    /** Creates language group items sorted alphabetically with 'Other' at the end */
    private getLanguageGroupItems(records: TrainingRecord[]): TreeItem[] {
        const items: TreeItem[] = [];
        const languageGroups = new Map<string, number>();

        records.forEach(record => {
            const languages = Array.isArray(record.metadata.languages) ? record.metadata.languages : [];
            
            // If no languages are specified, add to a default "Other" category
            if (languages.length === 0) {
                const count = languageGroups.get('Other') || 0;
                languageGroups.set('Other', count + 1);
            } else {
                languages.forEach((lang: string) => {
                    const count = languageGroups.get(lang) || 0;
                    languageGroups.set(lang, count + 1);
                });
            }
        });

        // Add language groups
        Array.from(languageGroups.entries())
            .sort(([a], [b]) => {
                // Sort "Other" to the end, alphabetical for the rest
                if (a === 'Other' && b !== 'Other') {
                    return 1;
                }
                if (b === 'Other' && a !== 'Other') {
                    return -1;
                }
                return a.localeCompare(b);
            })
            .forEach(([language, count]) => {
                items.push(new LanguageGroupItem(
                    language,
                    count,
                    vscode.TreeItemCollapsibleState.Collapsed
                ));
            });

        return items;
    }

    /** Returns flat list of training records matching current search filter */
    private getTagSearchItems(records: TrainingRecord[]): TreeItem[] {
        if (!this.tagSearchFilter.trim()) {
            return []; // Show nothing if no search filter
        }

        const searchTerm = this.tagSearchFilter.toLowerCase();
        const filteredRecords = records.filter(record => {
            // Search in metadata fields and record properties
            const searchFields = [
                record.name,
                record.description || ''
            ];

            // Add all metadata fields that are arrays of strings
            Object.values(record.metadata).forEach(value => {
                if (Array.isArray(value)) {
                    searchFields.push(...value.filter(item => typeof item === 'string'));
                }
            });

            return searchFields.some(field => 
                field.toLowerCase().includes(searchTerm)
            );
        });

        return filteredRecords.map(record => 
            new TrainingRecordTreeItem(record, vscode.TreeItemCollapsibleState.None)
        );
    }

    /** Returns training records for a specific language, sorted by timestamp */
    private getRecordsForLanguage(language: string): TrainingRecordTreeItem[] {
        let records: TrainingRecord[];
        
        if (language === 'Other') {
            // Get records that have no languages specified
            records = this.trainingDataManager.getTrainingRecords().filter(record => 
                !Array.isArray(record.metadata.languages) || record.metadata.languages.length === 0
            );
        } else {
            records = this.trainingDataManager.getTrainingRecordsByLanguage(language);
        }
        
        const sortedRecords = [...records];
        sortedRecords.sort((a: TrainingRecord, b: TrainingRecord) => 
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
        return sortedRecords.map((record: TrainingRecord) => new TrainingRecordTreeItem(
            record,
            vscode.TreeItemCollapsibleState.None
        ));
    }

    /** Returns training records for a specific folder, sorted by timestamp */
    private getRecordsForFolder(folder: string): TrainingRecordTreeItem[] {
        const records = this.trainingDataManager.getTrainingRecords().filter(record => {
            const recordFolder = record.folder || 'Uncategorized';
            return recordFolder === folder;
        });
        
        const sortedRecords = [...records];
        sortedRecords.sort((a: TrainingRecord, b: TrainingRecord) => 
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
        return sortedRecords.map((record: TrainingRecord) => new TrainingRecordTreeItem(
            record,
            vscode.TreeItemCollapsibleState.None
        ));
    }

    /** Handle drag operation - allow dragging training records and folders */
    handleDrag(source: TreeItem[], dataTransfer: vscode.DataTransfer): void | Thenable<void> {
        // Separate training records and folders
        const recordItems = source.filter(item => item instanceof TrainingRecordTreeItem);
        const folderItems = source.filter(item => item instanceof FolderTreeItem);
        
        // Don't allow mixing records and folders in the same drag operation
        if (recordItems.length > 0 && folderItems.length > 0) {
            vscode.window.showWarningMessage('Cannot drag both records and folders at the same time.');
            return;
        }
        
        if (recordItems.length > 0) {
            // Store the record IDs for the drop operation
            const recordIds = recordItems.map(item => item.record.id);
            dataTransfer.set(
                'application/vnd.code.tree.trainingRecord',
                new vscode.DataTransferItem(JSON.stringify(recordIds))
            );
        } else if (folderItems.length > 0) {
            // Don't allow dragging "Uncategorized" folder - fail silently
            const uncategorizedItems = folderItems.filter(item => 
                item.folderNode.fullPath.toLowerCase() === 'uncategorized'
            );
            if (uncategorizedItems.length > 0) {
                return; // Fail silently without showing warning
            }
            
            // Store the folder paths for the drop operation
            const folderPaths = folderItems.map(item => item.folderNode.fullPath);
            dataTransfer.set(
                'application/vnd.code.tree.folder',
                new vscode.DataTransferItem(JSON.stringify(folderPaths))
            );
        }
    }

    /** Handle drop operation - allow dropping records and folders */
    handleDrop(target: TreeItem | undefined, dataTransfer: vscode.DataTransfer): void | Thenable<void> {
        // Only allow dropping in folder view mode
        if (this.currentViewMode !== TreeViewMode.Folders) {
            vscode.window.showWarningMessage('Drag and drop is only available in folder view mode.');
            return;
        }

        // Check for record transfer
        const recordTransferItem = dataTransfer.get('application/vnd.code.tree.trainingRecord');
        const folderTransferItem = dataTransfer.get('application/vnd.code.tree.folder');
        
        if (!recordTransferItem && !folderTransferItem) {
            return;
        }

        // Determine target folder based on drop target
        let targetFolder: string;
        let targetDisplayName: string;
        
        if (target instanceof FolderGroupItem) {
            targetFolder = target.folder;
            targetDisplayName = target.folder;
        } else if (target instanceof FolderTreeItem) {
            targetFolder = target.folderNode.fullPath;
            targetDisplayName = target.folderNode.fullPath;
        } else if (target instanceof TrainingRecordTreeItem) {
            // If dropping on a training record, move to the same folder as the target record
            targetFolder = target.record.folder || 'Uncategorized';
            targetDisplayName = targetFolder;
        } else {
            // Drop to root means move to "Uncategorized"
            targetFolder = 'Uncategorized';
            targetDisplayName = 'Uncategorized';
        }

        try {
            if (recordTransferItem) {
                this.handleRecordDrop(recordTransferItem, targetFolder, targetDisplayName);
            } else if (folderTransferItem) {
                this.handleFolderDrop(folderTransferItem, targetFolder, targetDisplayName);
            }
        } catch (error) {
            const itemType = recordTransferItem ? 'records' : 'folders';
            vscode.window.showErrorMessage(`Failed to move ${itemType}: ${error}`);
        }
    }

    /** Handle dropping training records */
    private handleRecordDrop(transferItem: vscode.DataTransferItem, targetFolder: string, targetDisplayName: string): void {
        const recordIds: string[] = JSON.parse(transferItem.value);
        
        // Check if any records are already in the target folder
        const recordsToMove = recordIds.filter(recordId => {
            const record = this.trainingDataManager.getTrainingRecords().find(r => r.id === recordId);
            if (!record) {
                return false;
            }
            const currentFolder = record.folder || 'Uncategorized';
            return currentFolder !== targetFolder;
        });

        if (recordsToMove.length === 0) {
            const allRecordsCount = recordIds.length;
            const message = allRecordsCount === 1 
                ? `Record is already in folder "${targetDisplayName}"` 
                : `All ${allRecordsCount} records are already in folder "${targetDisplayName}"`;
            vscode.window.showInformationMessage(message);
            return;
        }
        
        // Move each record to the target folder
        let moveSuccessCount = 0;
        for (const recordId of recordsToMove) {
            const success = this.trainingDataManager.moveRecordToFolder(recordId, targetFolder);
            if (success) {
                moveSuccessCount++;
            } else {
                console.warn(`Failed to move record ${recordId}`);
            }
        }

        // Refresh the tree view to show the changes
        this.refresh();
        
        if (moveSuccessCount < recordsToMove.length) {
            const failedCount = recordsToMove.length - moveSuccessCount;
            vscode.window.showErrorMessage(`Failed to move ${failedCount} record${failedCount > 1 ? 's' : ''}`);
        }
    }

    /** Handle dropping folders */
    private handleFolderDrop(transferItem: vscode.DataTransferItem, targetFolder: string, targetDisplayName: string): void {
        let folderPaths: string[];
        
        // Handle potential JSON parsing errors (e.g., from corrupted drag data)
        try {
            folderPaths = JSON.parse(transferItem.value);
        } catch (error) {
            // Log the error and silently fail if drag data is corrupted
            console.error('Failed to parse folder drag data:', error);
            return;
        }
        
        // Filter out "Uncategorized" folders - they should never be moved
        folderPaths = folderPaths.filter(path => path.toLowerCase() !== 'uncategorized');
        
        // If no valid folders to move, silently return
        if (folderPaths.length === 0) {
            return;
        }
        
        let totalMovedFolders = 0;
        let totalMovedRecords = 0;
        const errors: string[] = [];
        
        for (const folderPath of folderPaths) {
            const moveResult = this.processFolderMove(folderPath, targetFolder, errors);
            totalMovedFolders += moveResult.movedFolders;
            totalMovedRecords += moveResult.movedRecords;
        }
        
        this.refresh();
        this.showFolderMoveResults(totalMovedFolders, totalMovedRecords, targetDisplayName, errors);
    }

    /** Process moving a single folder and handle validation */
    private processFolderMove(folderPath: string, targetFolder: string, errors: string[]): { movedFolders: number; movedRecords: number } {
        try {
            // Check for root-level folder being dropped onto "Uncategorized" (which represents root)
            // This is essentially trying to move a folder into its current location
            if (targetFolder === 'Uncategorized' && this.isRootLevelFolder(folderPath)) {
                // Silently ignore - folder is already at root level
                return { movedFolders: 0, movedRecords: 0 };
            }
            
            if (this.isInvalidFolderMove(folderPath, targetFolder)) {
                // Silently ignore invalid moves instead of showing errors
                return { movedFolders: 0, movedRecords: 0 };
            }
            
            return this.trainingDataManager.moveFolder(folderPath, targetFolder);
        } catch (error) {
            // Silently ignore errors instead of showing them
            console.error(`Failed to move folder "${folderPath}":`, error);
            return { movedFolders: 0, movedRecords: 0 };
        }
    }

    /** Check if a folder is at root level (no parent folders) */
    private isRootLevelFolder(folderPath: string): boolean {
        // Root level folders don't contain the separator character
        return !folderPath.includes('/');
    }

    /** Check if the folder move operation is invalid (moving into itself or subfolder) */
    private isInvalidFolderMove(folderPath: string, targetFolder: string): boolean {
        return targetFolder !== 'Uncategorized' && 
               (targetFolder === folderPath || targetFolder.startsWith(folderPath + '/'));
    }

    /** Show results of folder move operation to user */
    private showFolderMoveResults(movedFolders: number, movedRecords: number, targetDisplayName: string, errors: string[]): void {
        if (movedFolders > 0 || movedRecords > 0) {
            const message = this.buildSuccessMessage(movedFolders, movedRecords, targetDisplayName);
            vscode.window.showInformationMessage(message);
        }
        
        if (errors.length > 0) {
            vscode.window.showErrorMessage(errors.join('; '));
        }
    }

    /** Build success message for folder move operation */
    private buildSuccessMessage(movedFolders: number, movedRecords: number, targetDisplayName: string): string {
        const parts: string[] = [];
        if (movedFolders > 0) {
            parts.push(`${movedFolders} folder${movedFolders !== 1 ? 's' : ''}`);
        }
        if (movedRecords > 0) {
            parts.push(`${movedRecords} record${movedRecords !== 1 ? 's' : ''}`);
        }
        return `Moved ${parts.join(' and ')} to "${targetDisplayName}"`;
    }


}

// Keep the old exports for backwards compatibility during migration
export { TrainingRecordTreeItem as SnippetTreeItem };
export { TrainingRecordTreeDataProvider as SnippetTreeDataProvider };
