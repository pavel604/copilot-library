import * as vscode from 'vscode';
import { NotebookDataManager } from './notebookDataManager';
import { NotebookMetadata, NotebookViewMode } from './notebookDataModel';

interface FolderNode {
    name: string;
    fullPath: string;
    parent: string | null;
    children: FolderNode[];
}

type TreeChangeEvent = NotebookTreeItem | undefined | null | void;

export class NotebookTreeItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly notebook?: NotebookMetadata,
        public readonly folderNode?: FolderNode,
        public readonly folder?: string,
        public readonly language?: string
    ) {
        super(label, collapsibleState);
        
        if (notebook) {
            this.tooltip = this.buildTooltip();
            this.description = this.buildDescription();
            this.contextValue = 'notebook';
            this.iconPath = new vscode.ThemeIcon('notebook');
            this.command = {
                command: 'copilot-library.openNotebook',
                title: 'Open Notebook',
                arguments: [notebook]
            };
        } else if (folderNode) {
            this.contextValue = 'notebookFolder';
            this.iconPath = new vscode.ThemeIcon('folder');
        } else if (language) {
            this.contextValue = 'notebookLanguage';
            this.iconPath = new vscode.ThemeIcon('symbol-namespace');
        }
    }

    private buildTooltip(): string {
        if (!this.notebook) {
            return '';
        }
        
        const parts: string[] = [
            `**${this.notebook.name}**`,
            '',
            `📁 Folder: ${this.notebook.folder || 'Uncategorized'}`,
            `💻 Language: ${this.notebook.language || 'Unknown'}`,
            `📄 Path: ${this.notebook.filePath}`,
        ];

        if (this.notebook.description) {
            parts.push('', `📝 ${this.notebook.description}`);
        }

        if (this.notebook.tags && this.notebook.tags.length > 0) {
            parts.push('', `🏷️ Tags: ${this.notebook.tags.join(', ')}`);
        }

        if (this.notebook.lastOpenedAt) {
            const lastOpened = new Date(this.notebook.lastOpenedAt);
            parts.push('', `🕒 Last Opened: ${lastOpened.toLocaleString()}`);
        }

        return parts.join('\n');
    }

    private buildDescription(): string {
        if (!this.notebook) {
            return '';
        }
        
        const parts: string[] = [];
        
        if (this.notebook.folder && this.notebook.folder !== 'Uncategorized') {
            parts.push(this.notebook.folder);
        }
        
        if (this.notebook.language) {
            parts.push(this.notebook.language);
        }

        return parts.join(' • ');
    }
}

export class NotebookTreeDataProvider implements vscode.TreeDataProvider<NotebookTreeItem>, vscode.TreeDragAndDropController<NotebookTreeItem> {
    dropMimeTypes = ['application/vnd.code.tree.notebooksView'];
    dragMimeTypes = ['application/vnd.code.tree.notebooksView'];

    private readonly _onDidChangeTreeData: vscode.EventEmitter<TreeChangeEvent> = new vscode.EventEmitter<TreeChangeEvent>();
    readonly onDidChangeTreeData: vscode.Event<TreeChangeEvent> = this._onDidChangeTreeData.event;

    private viewMode: NotebookViewMode = NotebookViewMode.Folders;
    private tagSearchFilter: string = '';
    private filteredNotebooks: NotebookMetadata[] = [];

    constructor(private readonly notebookManager: NotebookDataManager) {
        // Listen to data changes from manager
        notebookManager.onDataChanged(() => {
            this.refresh();
        });
    }

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: NotebookTreeItem): vscode.TreeItem {
        return element;
    }

    async getChildren(element?: NotebookTreeItem): Promise<NotebookTreeItem[]> {
        if (!element) {
            // Root level
            return this.getRootItems();
        }

        // Get children based on element type
        if (element.folderNode) {
            return this.getNotebooksInFolder(element.folderNode.fullPath, element.folderNode);
        }

        if (element.language) {
            return this.getNotebooksByLanguage(element.language);
        }

        return [];
    }

    private getRootItems(): NotebookTreeItem[] {
        switch (this.viewMode) {
            case NotebookViewMode.Folders:
                return this.getGroupedByFolders();
            case NotebookViewMode.Languages:
                return this.getGroupedByLanguages();
            case NotebookViewMode.RecentlyOpened:
                return this.getRecentlyOpened();
            case NotebookViewMode.TagSearch:
                return this.getTagSearchResults();
            default:
                return this.getGroupedByFolders();
        }
    }

    private getGroupedByFolders(): NotebookTreeItem[] {
        const folders = this.notebookManager.getFolders();
        const notebooks = this.notebookManager.getNotebooks();
        
        // Build folder tree structure
        const folderTree = this.buildFolderTree(folders);
        
        // Create tree items for root folders
        const items: NotebookTreeItem[] = [];
        
        // Add root folders
        for (const folder of folderTree) {
            items.push(new NotebookTreeItem(
                folder.name,
                vscode.TreeItemCollapsibleState.Collapsed,
                undefined,
                folder
            ));
        }
        
        // Add Uncategorized if there are notebooks without a folder
        const uncategorized = notebooks.filter(n => !n.folder || n.folder === 'Uncategorized');
        if (uncategorized.length > 0) {
            const uncategorizedNode: FolderNode = {
                name: 'Uncategorized',
                fullPath: 'Uncategorized',
                parent: null,
                children: []
            };
            items.push(new NotebookTreeItem(
                'Uncategorized',
                vscode.TreeItemCollapsibleState.Collapsed,
                undefined,
                uncategorizedNode
            ));
        }
        
        return items;
    }

    private buildFolderTree(folders: { name: string; fullPath: string; parent: string | null }[]): FolderNode[] {
        const nodeMap = new Map<string, FolderNode>();
        const rootNodes: FolderNode[] = [];
        
        // Create all nodes
        for (const folder of folders) {
            const node: FolderNode = {
                name: folder.name,
                fullPath: folder.fullPath,
                parent: folder.parent,
                children: []
            };
            nodeMap.set(folder.fullPath, node);
        }
        
        // Build tree structure
        for (const node of nodeMap.values()) {
            if (node.parent) {
                const parentNode = nodeMap.get(node.parent);
                if (parentNode) {
                    parentNode.children.push(node);
                } else {
                    rootNodes.push(node);
                }
            } else {
                rootNodes.push(node);
            }
        }
        
        return rootNodes.sort((a, b) => a.name.localeCompare(b.name));
    }

    private getNotebooksInFolder(folderPath: string, folderNode?: FolderNode): NotebookTreeItem[] {
        const notebooks = this.notebookManager.getNotebooks();
        const items: NotebookTreeItem[] = [];
        
        // Add subfolders first
        if (folderNode?.children) {
            const sortedChildren = [...folderNode.children].sort((a, b) => a.name.localeCompare(b.name));
            for (const child of sortedChildren) {
                items.push(new NotebookTreeItem(
                    child.name,
                    vscode.TreeItemCollapsibleState.Collapsed,
                    undefined,
                    child
                ));
            }
        }
        
        // Add notebooks directly in this folder (not in subfolders)
        const notebooksInFolder = notebooks
            .filter(n => n.folder === folderPath)
            .sort((a, b) => a.name.localeCompare(b.name));
        
        for (const notebook of notebooksInFolder) {
            items.push(new NotebookTreeItem(
                notebook.name,
                vscode.TreeItemCollapsibleState.None,
                notebook
            ));
        }
        
        return items;
    }

    private getGroupedByLanguages(): NotebookTreeItem[] {
        const notebooks = this.notebookManager.getNotebooks();
        const languageGroups = new Map<string, NotebookMetadata[]>();
        
        for (const notebook of notebooks) {
            const lang = notebook.language || 'Unknown';
            if (!languageGroups.has(lang)) {
                languageGroups.set(lang, []);
            }
            languageGroups.get(lang)!.push(notebook);
        }
        
        const items: NotebookTreeItem[] = [];
        for (const [language, notebooksInLang] of languageGroups) {
            items.push(new NotebookTreeItem(
                `${language} (${notebooksInLang.length})`,
                vscode.TreeItemCollapsibleState.Collapsed,
                undefined,
                undefined,
                undefined,
                language
            ));
        }
        
        return items.sort((a, b) => a.label.toString().localeCompare(b.label.toString()));
    }

    private getNotebooksByLanguage(language: string): NotebookTreeItem[] {
        const notebooks = this.notebookManager.getNotebooks()
            .filter(n => (n.language || 'Unknown') === language)
            .sort((a, b) => a.name.localeCompare(b.name));
        
        return notebooks.map(notebook => new NotebookTreeItem(
            notebook.name,
            vscode.TreeItemCollapsibleState.None,
            notebook
        ));
    }

    private getRecentlyOpened(): NotebookTreeItem[] {
        const notebooks = this.notebookManager.getNotebooks()
            .filter(n => n.lastOpenedAt)
            .sort((a, b) => {
                const dateA = new Date(a.lastOpenedAt!).getTime();
                const dateB = new Date(b.lastOpenedAt!).getTime();
                return dateB - dateA; // Most recent first
            })
            .slice(0, 20); // Show top 20
        
        return notebooks.map(notebook => new NotebookTreeItem(
            notebook.name,
            vscode.TreeItemCollapsibleState.None,
            notebook
        ));
    }

    private getTagSearchResults(): NotebookTreeItem[] {
        if (!this.tagSearchFilter.trim()) {
            return this.getGroupedByFolders();
        }
        
        const searchLower = this.tagSearchFilter.toLowerCase();
        const notebooks = this.notebookManager.getNotebooks();
        
        this.filteredNotebooks = notebooks.filter(notebook => {
            // Search in name
            if (notebook.name.toLowerCase().includes(searchLower)) {
                return true;
            }
            
            // Search in description
            if (notebook.description?.toLowerCase().includes(searchLower)) {
                return true;
            }
            
            // Search in tags
            if (notebook.tags?.some(tag => tag.toLowerCase().includes(searchLower))) {
                return true;
            }
            
            // Search in folder
            if (notebook.folder?.toLowerCase().includes(searchLower)) {
                return true;
            }
            
            // Search in language
            if (notebook.language?.toLowerCase().includes(searchLower)) {
                return true;
            }
            
            return false;
        }).sort((a, b) => a.name.localeCompare(b.name));
        
        return this.filteredNotebooks.map(notebook => new NotebookTreeItem(
            notebook.name,
            vscode.TreeItemCollapsibleState.None,
            notebook
        ));
    }

    // Drag and Drop implementation
    async handleDrag(source: readonly NotebookTreeItem[], dataTransfer: vscode.DataTransfer): Promise<void> {
        const notebooks = source.filter(item => item.notebook).map(item => item.notebook!);
        dataTransfer.set('application/vnd.code.tree.notebooksView', new vscode.DataTransferItem(notebooks));
    }

    async handleDrop(target: NotebookTreeItem | undefined, dataTransfer: vscode.DataTransfer): Promise<void> {
        const transferItem = dataTransfer.get('application/vnd.code.tree.notebooksView');
        if (!transferItem) {
            return;
        }

        const notebooks: NotebookMetadata[] = transferItem.value;
        let targetFolder: string;

        if (!target) {
            targetFolder = 'Uncategorized';
        } else if (target.folderNode) {
            targetFolder = target.folderNode.fullPath;
        } else if (target.notebook) {
            targetFolder = target.notebook.folder || 'Uncategorized';
        } else {
            return;
        }

        // Move all notebooks to the target folder
        for (const notebook of notebooks) {
            this.notebookManager.moveNotebookToFolder(notebook.id, targetFolder);
        }

        this.refresh();
    }

    // View mode management
    public setViewMode(mode: NotebookViewMode): void {
        this.viewMode = mode;
        this.refresh();
    }

    public getCurrentViewMode(): NotebookViewMode {
        return this.viewMode;
    }

    public setTagSearchFilter(filter: string): void {
        this.tagSearchFilter = filter;
    }

    public getFilteredNotebooks(): NotebookMetadata[] {
        return this.filteredNotebooks;
    }
}
