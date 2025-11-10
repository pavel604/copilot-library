import * as vscode from 'vscode';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { NotebookMetadata, NotebookFolder, NotebookStats } from './notebookDataModel';

export class NotebookDataManager {
    private readonly context: vscode.ExtensionContext;
    private notebooks: Map<string, NotebookMetadata> = new Map();
    private folders: NotebookFolder[] = [];
    private storageFile: string;
    private foldersFile: string;
    private fileWatcher: vscode.FileSystemWatcher | undefined;
    private readonly _onDataChanged: vscode.EventEmitter<'notebooks' | 'folders' | 'config'> = new vscode.EventEmitter();
    public readonly onDataChanged: vscode.Event<'notebooks' | 'folders' | 'config'> = this._onDataChanged.event;

    constructor(context: vscode.ExtensionContext) {
        this.context = context;
        const storagePath = this.getStoragePath();
        this.storageFile = path.join(storagePath, 'notebooks.json');
        this.foldersFile = path.join(storagePath, 'notebook-folders.json');
        this.ensureStorageDirectory();
        this.loadNotebooks();
        this.loadFolders();
        this.setupFileWatcher();
    }

    private getStoragePath(): string {
        const config = vscode.workspace.getConfiguration('copilotLibrary');
        const customPath = config.get<string>('storagePath', '').trim();
        
        if (customPath) {
            const resolvedPath = customPath.replace(/^~/, process.env.HOME || process.env.USERPROFILE || '');
            if (!fs.existsSync(resolvedPath)) {
                fs.mkdirSync(resolvedPath, { recursive: true });
            }
            return resolvedPath;
        }
        
        return this.context.globalStorageUri.fsPath;
    }

    private ensureStorageDirectory(): void {
        const storagePath = this.getStoragePath();
        if (!fs.existsSync(storagePath)) {
            fs.mkdirSync(storagePath, { recursive: true });
        }
    }

    private setupFileWatcher(): void {
        const storagePath = this.getStoragePath();
        const pattern = new vscode.RelativePattern(storagePath, '*.json');
        this.fileWatcher = vscode.workspace.createFileSystemWatcher(pattern);

        this.fileWatcher.onDidChange((uri) => {
            if (uri.fsPath === this.storageFile || uri.fsPath === this.foldersFile) {
                this.handleExternalChange(uri);
            }
        });

        this.fileWatcher.onDidCreate((uri) => {
            if (uri.fsPath === this.storageFile || uri.fsPath === this.foldersFile) {
                this.handleExternalChange(uri);
            }
        });
    }

    private handleExternalChange(uri: vscode.Uri): void {
        if (uri.fsPath === this.storageFile) {
            this.loadNotebooks();
            this._onDataChanged.fire('notebooks');
        } else if (uri.fsPath === this.foldersFile) {
            this.loadFolders();
            this._onDataChanged.fire('folders');
        }
    }

    private loadNotebooks(): void {
        try {
            if (fs.existsSync(this.storageFile)) {
                const data = fs.readFileSync(this.storageFile, 'utf8');
                const notebooksArray: NotebookMetadata[] = JSON.parse(data);
                this.notebooks = new Map(notebooksArray.map(n => [n.id, n]));
            }
        } catch (error) {
            console.error('Failed to load notebooks:', error);
            this.notebooks = new Map();
        }
    }

    private saveNotebooks(): void {
        try {
            const notebooksArray = Array.from(this.notebooks.values());
            fs.writeFileSync(this.storageFile, JSON.stringify(notebooksArray, null, 2));
        } catch (error) {
            console.error('Failed to save notebooks:', error);
            throw error;
        }
    }

    private loadFolders(): void {
        try {
            if (fs.existsSync(this.foldersFile)) {
                const data = fs.readFileSync(this.foldersFile, 'utf8');
                this.folders = JSON.parse(data);
            }
        } catch (error) {
            console.error('Failed to load notebook folders:', error);
            this.folders = [];
        }
    }

    private saveFolders(): void {
        try {
            fs.writeFileSync(this.foldersFile, JSON.stringify(this.folders, null, 2));
        } catch (error) {
            console.error('Failed to save notebook folders:', error);
            throw error;
        }
    }

    public addNotebook(filePath: string, folder?: string, metadata?: Partial<NotebookMetadata>): NotebookMetadata {
        const id = this.generateId();
        const fileName = path.basename(filePath);
        const language = this.detectNotebookLanguage(filePath);
        
        const notebook: NotebookMetadata = {
            id,
            name: fileName,
            filePath,
            folder: folder || 'Uncategorized',
            language,
            tags: metadata?.tags || [],
            description: metadata?.description || '',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            ...metadata
        };

        this.notebooks.set(id, notebook);
        this.saveNotebooks();
        return notebook;
    }

    public updateNotebook(id: string, updates: Partial<NotebookMetadata>): boolean {
        const notebook = this.notebooks.get(id);
        if (!notebook) {
            return false;
        }

        const updated: NotebookMetadata = {
            ...notebook,
            ...updates,
            id: notebook.id, // Preserve ID
            updatedAt: new Date().toISOString()
        };

        this.notebooks.set(id, updated);
        this.saveNotebooks();
        return true;
    }

    public deleteNotebook(id: string): boolean {
        const deleted = this.notebooks.delete(id);
        if (deleted) {
            this.saveNotebooks();
        }
        return deleted;
    }

    public getNotebook(id: string): NotebookMetadata | undefined {
        return this.notebooks.get(id);
    }

    public getNotebooks(): NotebookMetadata[] {
        return Array.from(this.notebooks.values());
    }

    public updateLastOpened(id: string): void {
        this.updateNotebook(id, {
            lastOpenedAt: new Date().toISOString()
        });
    }

    // Folder management
    public addFolder(name: string, parentPath: string | null = null): string {
        const fullPath = parentPath ? `${parentPath}/${name}` : name;
        
        // Check if folder already exists
        if (this.folders.some(f => f.fullPath === fullPath)) {
            throw new Error(`Folder "${fullPath}" already exists`);
        }

        const folder: NotebookFolder = {
            name,
            fullPath,
            parent: parentPath
        };

        this.folders.push(folder);
        this.saveFolders();
        return fullPath;
    }

    public deleteFolder(folderPath: string, deleteNotebooks: boolean): { deletedCount: number; movedCount: number } {
        let deletedCount = 0;
        let movedCount = 0;

        // Find all notebooks in this folder and subfolders
        const notebooksInFolder = this.getNotebooks().filter(n => 
            n.folder === folderPath || n.folder?.startsWith(folderPath + '/')
        );

        if (deleteNotebooks) {
            // Delete all notebooks in this folder
            for (const n of notebooksInFolder) {
                this.deleteNotebook(n.id);
                deletedCount++;
            }
        } else {
            // Move notebooks to Uncategorized
            for (const n of notebooksInFolder) {
                this.updateNotebook(n.id, { folder: 'Uncategorized' });
                movedCount++;
            }
        }

        // Delete the folder and all subfolders
        this.folders = this.folders.filter(f => 
            f.fullPath !== folderPath && !f.fullPath.startsWith(folderPath + '/')
        );
        this.saveFolders();

        return { deletedCount, movedCount };
    }

    public getFolders(): NotebookFolder[] {
        return this.folders;
    }

    public moveNotebookToFolder(notebookId: string, targetFolder: string): boolean {
        return this.updateNotebook(notebookId, { folder: targetFolder });
    }

    // Statistics
    public getStats(): NotebookStats {
        const notebooks = this.getNotebooks();
        const languageDistribution: { [language: string]: number } = {};
        
        for (const n of notebooks) {
            const lang = n.language || 'Unknown';
            languageDistribution[lang] = (languageDistribution[lang] || 0) + 1;
        }

        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        const recentlyOpened = notebooks.filter(n => 
            n.lastOpenedAt && new Date(n.lastOpenedAt) > oneWeekAgo
        ).length;

        return {
            totalNotebooks: notebooks.length,
            languageDistribution,
            recentlyOpened,
            totalFolders: this.folders.length
        };
    }

    // Utility methods
    private generateId(): string {
        return `nb_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }

    private detectNotebookLanguage(filePath: string): string {
        const ext = path.extname(filePath).toLowerCase();
        const languageMap: { [key: string]: string } = {
            '.ipynb': 'Jupyter',
            '.jl': 'Julia',
            '.r': 'R',
            '.rmd': 'R Markdown',
            '.qmd': 'Quarto'
        };
        return languageMap[ext] || 'Unknown';
    }

    public clear(): void {
        this.notebooks.clear();
        this.saveNotebooks();
    }

    public handleStoragePathChange(): void {
        const newStoragePath = this.getStoragePath();
        this.storageFile = path.join(newStoragePath, 'notebooks.json');
        this.foldersFile = path.join(newStoragePath, 'notebook-folders.json');
        this.ensureStorageDirectory();
        this.loadNotebooks();
        this.loadFolders();
        this._onDataChanged.fire('config');
    }

    public dispose(): void {
        this.fileWatcher?.dispose();
        this._onDataChanged.dispose();
    }
}
