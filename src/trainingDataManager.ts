/**
 * Training Data Manager
 * 
 * Core data management service for training records with CRUD operations, validation,
 * export functionality, folder management, and metadata template handling.
 * Replaces the simple snippet collection with a comprehensive training data system.
 */

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import {
    TrainingRecord,
    TrainingRecordMetadata,
    TrainingDatasetConfig,
    TrainingDataExport,
    TrainingDatasetStats,
    DEFAULT_METADATA_FIELDS,
    TrainingDataUtils
} from './trainingDataModel';

// Re-export TrainingRecord for use by other modules
export { TrainingRecord } from './trainingDataModel';

/**
 * Type alias for data change event types
 */
type DataChangeEventType = 'records' | 'folders' | 'config';

/**
 * Represents a folder node in the hierarchical folder tree
 */
export interface FolderTreeNode {
    name: string;
    fullPath: string;
    children: FolderTreeNode[];
    recordCount: number; // Direct records in this folder only
    totalRecordCount: number; // Total records including all subfolders
    folderCount: number; // Number of direct child folders
}

/**
 * Utility class for handling folder paths in nested folder structure
 */
export class FolderPathUtils {
    /** Folder path separator */
    static readonly SEPARATOR = '/';
    
    /** Normalizes a folder path by removing extra separators and trimming */
    static normalizePath(folderPath: string): string {
        return folderPath
            .split(this.SEPARATOR)
            .map(part => part.trim())
            .filter(part => part.length > 0)
            .join(this.SEPARATOR);
    }
    
    /** Gets the parent path of a folder, returns null if no parent */
    static getParentPath(folderPath: string): string | null {
        const normalized = this.normalizePath(folderPath);
        const parts = normalized.split(this.SEPARATOR);
        if (parts.length <= 1) {
            return null;
        }
        return parts.slice(0, -1).join(this.SEPARATOR);
    }
    
    /** Gets the folder name (last part of the path) */
    static getFolderName(folderPath: string): string {
        const normalized = this.normalizePath(folderPath);
        const parts = normalized.split(this.SEPARATOR);
        return parts[parts.length - 1] || '';
    }
    
    /** Combines parent path and folder name into full path */
    static combinePath(parentPath: string | null, folderName: string): string {
        const trimmedName = folderName.trim();
        if (!parentPath?.trim()) {
            return trimmedName;
        }
        return this.normalizePath(parentPath) + this.SEPARATOR + trimmedName;
    }
    
    /** Validates a folder path */
    static validatePath(folderPath: string): { isValid: boolean; error?: string } {
        if (!folderPath?.trim()) {
            return { isValid: false, error: 'Folder path cannot be empty' };
        }
        
        const normalized = this.normalizePath(folderPath);
        const parts = normalized.split(this.SEPARATOR);
        
        for (const part of parts) {
            if (part.length === 0) {
                return { isValid: false, error: 'Folder path cannot contain empty segments' };
            }
            // Check for invalid characters (customize as needed)
            if (/[<>:"|*?]/.test(part)) {
                return { isValid: false, error: 'Folder name contains invalid characters' };
            }
        }
        
        return { isValid: true };
    }
    
    /** Gets all ancestor paths for a given folder path */
    static getAncestorPaths(folderPath: string): string[] {
        const normalized = this.normalizePath(folderPath);
        const parts = normalized.split(this.SEPARATOR);
        const ancestors: string[] = [];
        
        for (let i = 1; i < parts.length; i++) {
            ancestors.push(parts.slice(0, i).join(this.SEPARATOR));
        }
        
        return ancestors;
    }
}

export class TrainingDataManager {
    private trainingRecords: TrainingRecord[] = [];
    private folders: string[] = []; // Track explicitly created folders (including empty ones)
    private storageUri: vscode.Uri;
    private trainingDataFile: string;
    private configFile: string;
    private foldersFile: string;
    private config!: TrainingDatasetConfig;
    private readonly fileWatchers: vscode.FileSystemWatcher[] = [];
    private isReloading: boolean = false; // Prevent circular reloads
    private lastSaveTimestamp: number = 0; // Track our own saves
    private currentStoragePath: string; // Track current storage path for migration detection
    private readonly context: vscode.ExtensionContext; // Store context for path resolution
    
    // Event emitter for external data changes
    private readonly _onDataChanged: vscode.EventEmitter<DataChangeEventType> = new vscode.EventEmitter<DataChangeEventType>();
    public readonly onDataChanged: vscode.Event<DataChangeEventType> = this._onDataChanged.event;

    /** Resolves the storage path from configuration, falling back to global storage if not specified */
    private resolveStoragePath(context: vscode.ExtensionContext): string {
        const config = vscode.workspace.getConfiguration('copilotLibrary');
        const customStoragePath = config.get<string>('storagePath', '').trim();
        
        if (customStoragePath) {
            // Handle workspace folder variables
            const workspaceFolders = vscode.workspace.workspaceFolders;
            if (workspaceFolders && workspaceFolders.length > 0) {
                const resolvedPath = customStoragePath.replace('${workspaceFolder}', workspaceFolders[0].uri.fsPath);
                return path.resolve(resolvedPath);
            } else if (path.isAbsolute(customStoragePath)) {
                // Use absolute path as-is for cloud-synced folders
                return customStoragePath;
            } else {
                // Fallback to global storage if workspace variables can't be resolved
                console.warn('Custom storage path contains workspace variables but no workspace is open. Falling back to default storage.');
                return context.globalStorageUri.fsPath;
            }
        }
        
        // Default: use global storage
        return context.globalStorageUri.fsPath;
    }

    constructor(context: vscode.ExtensionContext) {
        this.context = context;
        const resolvedStoragePath = this.resolveStoragePath(context);
        this.currentStoragePath = resolvedStoragePath;
        this.storageUri = vscode.Uri.file(resolvedStoragePath);
        this.trainingDataFile = path.join(resolvedStoragePath, 'training-records.json');
        this.configFile = path.join(resolvedStoragePath, 'extension-config.json');
        this.foldersFile = path.join(resolvedStoragePath, 'folders.json');
        
        this.ensureStorageExistsSync();
        this.loadConfiguration();
        this.loadTrainingRecords();
        this.loadFolders();
        this.setupFileWatchers(context);
    }

    /** Migrates data from old storage location to new storage location if needed */
    public async migrateStorageLocation(oldStoragePath: string, newStoragePath: string): Promise<boolean> {
        if (oldStoragePath === newStoragePath) {
            return false; // No migration needed
        }

        const oldTrainingRecordsFile = path.join(oldStoragePath, 'training-records.json');
        const oldConfigFile = path.join(oldStoragePath, 'extension-config.json');
        const oldFoldersFile = path.join(oldStoragePath, 'folders.json');

        const newTrainingRecordsFile = path.join(newStoragePath, 'training-records.json');
        const newConfigFile = path.join(newStoragePath, 'extension-config.json');
        const newFoldersFile = path.join(newStoragePath, 'folders.json');

        let migrated = false;

        try {
            // Ensure new storage directory exists
            if (!fs.existsSync(newStoragePath)) {
                fs.mkdirSync(newStoragePath, { recursive: true });
            }

            // Migrate training records
            if (fs.existsSync(oldTrainingRecordsFile) && !fs.existsSync(newTrainingRecordsFile)) {
                fs.copyFileSync(oldTrainingRecordsFile, newTrainingRecordsFile);
                migrated = true;
            }

            // Migrate config
            if (fs.existsSync(oldConfigFile) && !fs.existsSync(newConfigFile)) {
                fs.copyFileSync(oldConfigFile, newConfigFile);
                migrated = true;
            }

            // Migrate folders
            if (fs.existsSync(oldFoldersFile) && !fs.existsSync(newFoldersFile)) {
                fs.copyFileSync(oldFoldersFile, newFoldersFile);
                migrated = true;
            }

            if (migrated) {
                vscode.window.showInformationMessage(
                    `Training data migrated to new storage location: ${newStoragePath}`
                );
            }

        } catch (error) {
            console.error('Error migrating storage location:', error);
            vscode.window.showErrorMessage(
                `Failed to migrate training data to new storage location: ${error}`
            );
        }

        return migrated;
    }

    /** Handles storage path configuration changes and performs migration if needed */
    public async handleStoragePathChange(): Promise<void> {
        try {
            const newStoragePath = this.resolveStoragePath(this.context);
            
            if (newStoragePath !== this.currentStoragePath) {
                console.log(`Storage path changed from ${this.currentStoragePath} to ${newStoragePath}`);
                
                // Perform migration
                const migrated = await this.migrateStorageLocation(this.currentStoragePath, newStoragePath);
                
                if (migrated || !fs.existsSync(path.join(this.currentStoragePath, 'training-records.json'))) {
                    // Update internal paths to new location
                    this.currentStoragePath = newStoragePath;
                    this.storageUri = vscode.Uri.file(newStoragePath); // Update storageUri
                    this.trainingDataFile = path.join(newStoragePath, 'training-records.json');
                    this.configFile = path.join(newStoragePath, 'extension-config.json');
                    this.foldersFile = path.join(newStoragePath, 'folders.json');
                    
                    // Ensure new storage directory exists
                    this.ensureStorageExistsSync();
                    
                    // Reload data from new location
                    this.loadConfiguration();
                    this.loadTrainingRecords();
                    this.loadFolders();
                    
                    // Update file watchers to watch new location
                    this.disposeFileWatchers();
                    this.setupFileWatchers(this.context);
                    
                    // Notify listeners of data change
                    this._onDataChanged.fire('records');
                    this._onDataChanged.fire('config');
                    this._onDataChanged.fire('folders');
                    
                    vscode.window.showInformationMessage(
                        `Training data location updated to: ${newStoragePath}${migrated ? ' (data migrated)' : ''}`
                    );
                } else {
                    // Migration failed or was not needed, but path changed - warn user
                    console.warn('Storage path changed but migration was not performed');
                    vscode.window.showWarningMessage(
                        `Storage path changed to ${newStoragePath}, but existing data could not be migrated. Please manually copy your training data if needed.`
                    );
                }
            }
        } catch (error) {
            console.error('Error handling storage path change:', error);
            vscode.window.showErrorMessage(
                `Failed to handle storage path change: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
        }
    }

    /** Disposes all file watchers */
    private disposeFileWatchers(): void {
        this.fileWatchers.forEach(watcher => watcher.dispose());
        this.fileWatchers.length = 0; // Clear the array
    }

    /** Synchronously creates the storage directory if it doesn't exist */
    private ensureStorageExistsSync(): void {
        try {
            if (!fs.existsSync(this.storageUri.fsPath)) {
                fs.mkdirSync(this.storageUri.fsPath, { recursive: true });
            }
        } catch (error) {
            console.error('Error creating storage directory:', error);
        }
    }

    /** Asynchronously ensures the storage directory exists using VS Code file system API */
    private async ensureStorageExists(): Promise<void> {
        try {
            await vscode.workspace.fs.stat(this.storageUri);
        } catch {
            await vscode.workspace.fs.createDirectory(this.storageUri);
        }
    }

    /** Loads extension configuration from disk or creates default configuration */
    private loadConfiguration(): void {
        try {
            if (fs.existsSync(this.configFile)) {
                const data = fs.readFileSync(this.configFile, 'utf8');
                this.config = JSON.parse(data);
                // Ensure essential fields are present
                this.ensureEssentialMetadataFields();
            } else {
                // Create default configuration
                this.config = {
                    metadataFields: [...DEFAULT_METADATA_FIELDS],
                    export: {
                        includeMetadata: true,
                        includeSource: true,
                        formatVersion: '1.0'
                    }
                };
                this.saveConfiguration();
            }
        } catch (error) {
            console.error('Error loading training data configuration:', error);
            this.config = {
                metadataFields: [...DEFAULT_METADATA_FIELDS],
                export: {
                    includeMetadata: true,
                    includeSource: true,
                    formatVersion: '1.0'
                }
            };
        }
    }

    /** Ensures essential metadata fields (languages, frameworks, topics) are always present */
    private ensureEssentialMetadataFields(): void {
        const essentialFieldIds = ['languages', 'frameworks', 'topics'];
        const existingFieldIds = this.config.metadataFields.map(field => field.id);
        
        let configUpdated = false;
        
        for (const essentialId of essentialFieldIds) {
            if (!existingFieldIds.includes(essentialId)) {
                // Find the default field configuration
                const defaultField = DEFAULT_METADATA_FIELDS.find(field => field.id === essentialId);
                if (defaultField) {
                    this.config.metadataFields.push({...defaultField});
                    configUpdated = true;
                    console.log(`Added missing essential metadata field: ${essentialId}`);
                }
            }
        }
        
        // Save configuration if we added any missing fields
        if (configUpdated) {
            this.saveConfiguration();
        }
    }

    /** Saves current configuration to disk */
    private saveConfiguration(): void {
        try {
            this.lastSaveTimestamp = Date.now();
            fs.writeFileSync(this.configFile, JSON.stringify(this.config, null, 2));
        } catch (error) {
            console.error('Error saving training data configuration:', error);
        }
    }

    /** Loads training records from disk storage */
    private loadTrainingRecords(): void {
        try {
            if (fs.existsSync(this.trainingDataFile)) {
                const data = fs.readFileSync(this.trainingDataFile, 'utf8');
                this.trainingRecords = JSON.parse(data);
            }
        } catch (error) {
            console.error('Error loading training records:', error);
            this.trainingRecords = [];
        }
    }

    /** Saves training records to disk storage */
    private saveTrainingRecords(): void {
        try {
            this.lastSaveTimestamp = Date.now();
            fs.writeFileSync(this.trainingDataFile, JSON.stringify(this.trainingRecords, null, 2));
        } catch (error) {
            console.error('Error saving training records:', error);
        }
    }

    /** Loads folder list from disk storage */
    private loadFolders(): void {
        try {
            if (fs.existsSync(this.foldersFile)) {
                const foldersData = fs.readFileSync(this.foldersFile, 'utf8');
                this.folders = JSON.parse(foldersData);
            }
        } catch (error) {
            console.error('Error loading folders:', error);
            this.folders = [];
        }
    }

    /** Saves folder list to disk storage */
    private saveFolders(): void {
        try {
            this.lastSaveTimestamp = Date.now();
            fs.writeFileSync(this.foldersFile, JSON.stringify(this.folders, null, 2));
        } catch (error) {
            console.error('Error saving folders:', error);
        }
    }

    /** Sets up file system watchers for real-time synchronization across VS Code instances */
    private setupFileWatchers(context: vscode.ExtensionContext): void {
        // Watch training records file
        const recordsWatcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(this.storageUri.fsPath, 'training-records.json')
        );
        recordsWatcher.onDidChange(() => this.handleFileChange('records'));
        recordsWatcher.onDidCreate(() => this.handleFileChange('records'));
        this.fileWatchers.push(recordsWatcher);

        // Watch folders file
        const foldersWatcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(this.storageUri.fsPath, 'folders.json')
        );
        foldersWatcher.onDidChange(() => this.handleFileChange('folders'));
        foldersWatcher.onDidCreate(() => this.handleFileChange('folders'));
        this.fileWatchers.push(foldersWatcher);

        // Watch config file
        const configWatcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(this.storageUri.fsPath, 'extension-config.json')
        );
        configWatcher.onDidChange(() => this.handleFileChange('config'));
        configWatcher.onDidCreate(() => this.handleFileChange('config'));
        this.fileWatchers.push(configWatcher);

        // Register disposables
        context.subscriptions.push(...this.fileWatchers);
        context.subscriptions.push(this._onDataChanged);
    }

    /** Handles file change events with debouncing and self-change detection */
    private async handleFileChange(fileType: DataChangeEventType): Promise<void> {
        // Prevent handling our own changes
        if (this.isReloading || (Date.now() - this.lastSaveTimestamp) < 500) {
            return;
        }

        try {
            this.isReloading = true;
            
            // Add small delay to ensure file write is complete
            await new Promise(resolve => setTimeout(resolve, 100));
            
            switch (fileType) {
                case 'records':
                    await this.reloadTrainingRecords();
                    break;
                case 'folders':
                    await this.reloadFolders();
                    break;
                case 'config':
                    await this.reloadConfiguration();
                    break;
            }

            // Notify listeners about the change
            this._onDataChanged.fire(fileType);
            
        } catch (error) {
            console.error(`Error reloading ${fileType}:`, error);
        } finally {
            this.isReloading = false;
        }
    }

    /** Reloads training records from disk with conflict resolution */
    private async reloadTrainingRecords(): Promise<void> {
        try {
            if (!fs.existsSync(this.trainingDataFile)) {
                // If file doesn't exist, clear local records
                if (this.trainingRecords.length > 0) {
                    console.log('Training records file deleted, clearing local records');
                    this.trainingRecords = [];
                }
                return;
            }

            const data = fs.readFileSync(this.trainingDataFile, 'utf8');
            const diskRecords: TrainingRecord[] = JSON.parse(data);
            
            // Smart merge: preserve any unsaved local changes while incorporating external changes
            const originalCount = this.trainingRecords.length;
            const mergedRecords = this.mergeTrainingRecords(this.trainingRecords, diskRecords);
            this.trainingRecords = mergedRecords;
            
            // Log sync information for debugging
            if (originalCount !== mergedRecords.length) {
                console.log(`Training records synchronized: ${originalCount} → ${mergedRecords.length} records`);
            }
            
        } catch (error) {
            console.error('Error reloading training records:', error);
        }
    }

    /** Reloads folders from disk */
    private async reloadFolders(): Promise<void> {
        try {
            if (!fs.existsSync(this.foldersFile)) {
                this.folders = [];
                return;
            }

            const data = fs.readFileSync(this.foldersFile, 'utf8');
            this.folders = JSON.parse(data);
            
        } catch (error) {
            console.error('Error reloading folders:', error);
            this.folders = [];
        }
    }

    /** Reloads configuration from disk */
    private async reloadConfiguration(): Promise<void> {
        try {
            if (!fs.existsSync(this.configFile)) {
                return;
            }

            const data = fs.readFileSync(this.configFile, 'utf8');
            this.config = JSON.parse(data);
            
        } catch (error) {
            console.error('Error reloading configuration:', error);
        }
    }

    /** Merges local and disk training records with intelligent conflict resolution */
    private mergeTrainingRecords(localRecords: TrainingRecord[], diskRecords: TrainingRecord[]): TrainingRecord[] {
        const merged = new Map<string, TrainingRecord>();
        const diskRecordIds = new Set(diskRecords.map(r => r.id));
        
        // Add all disk records (they represent the latest external state)
        diskRecords.forEach(record => {
            merged.set(record.id, record);
        });
        
        // Only add local records that don't exist on disk AND were likely created very recently
        // This prevents deleted records from being re-added while preserving truly new local records
        const recentThreshold = Date.now() - 30000; // 30 seconds ago
        
        localRecords.forEach(localRecord => {
            if (!diskRecordIds.has(localRecord.id)) {
                // Only preserve local record if it's very recent (likely unsaved new record)
                // or if the disk is empty (prevent data loss on empty file)
                const recordTime = new Date(localRecord.timestamp).getTime();
                if (diskRecords.length === 0 || recordTime > recentThreshold) {
                    merged.set(localRecord.id, localRecord);
                }
                // If it's older and not on disk, it was likely deleted externally - don't preserve it
            } else {
                // For existing records, use the one with the latest timestamp
                const diskRecord = merged.get(localRecord.id)!;
                const localTime = new Date(localRecord.timestamp).getTime();
                const diskTime = new Date(diskRecord.timestamp).getTime();
                
                if (localTime > diskTime) {
                    merged.set(localRecord.id, localRecord);
                }
            }
        });
        
        return Array.from(merged.values()).sort((a, b) => 
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
    }

    /** Disposes file watchers */
    public dispose(): void {
        this.fileWatchers.forEach(watcher => watcher.dispose());
        this._onDataChanged.dispose();
    }

    /** Creates a backup of current data before potentially destructive operations */
    public createBackup(): void {
        try {
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const backupDir = path.join(this.storageUri.fsPath, 'backups');
            
            if (!fs.existsSync(backupDir)) {
                fs.mkdirSync(backupDir, { recursive: true });
            }
            
            // Backup training records
            if (fs.existsSync(this.trainingDataFile)) {
                const backupPath = path.join(backupDir, `training-records-${timestamp}.json`);
                fs.copyFileSync(this.trainingDataFile, backupPath);
            }
            
            // Backup folders
            if (fs.existsSync(this.foldersFile)) {
                const backupPath = path.join(backupDir, `folders-${timestamp}.json`);
                fs.copyFileSync(this.foldersFile, backupPath);
            }
            
            // Clean up old backups (keep last 10)
            this.cleanupOldBackups(backupDir);
            
        } catch (error) {
            console.error('Error creating backup:', error);
        }
    }

    /** Removes old backup files, keeping only the most recent ones */
    private cleanupOldBackups(backupDir: string): void {
        try {
            const files = fs.readdirSync(backupDir)
                .filter(file => file.endsWith('.json'))
                .map(file => ({
                    name: file,
                    path: path.join(backupDir, file),
                    mtime: fs.statSync(path.join(backupDir, file)).mtime
                }))
                .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
            
            // Keep only the 10 most recent backups
            files.slice(10).forEach(file => {
                fs.unlinkSync(file.path);
            });
        } catch (error) {
            console.error('Error cleaning up backups:', error);
        }
    }

    /** Adds a new folder to the folder list with optional parent folder */
    public addFolder(folderName: string, parentPath?: string | null): string {
        const trimmedName = folderName.trim();
        if (!trimmedName) {
            throw new Error('Folder name cannot be empty');
        }
        
        // "Uncategorized" is a special virtual folder that means "root level"
        const effectiveParentPath = (parentPath === 'Uncategorized') ? null : parentPath;
        
        // Create the full path
        const fullPath = FolderPathUtils.combinePath(effectiveParentPath || null, trimmedName);
        
        // Validate the path
        const validation = FolderPathUtils.validatePath(fullPath);
        if (!validation.isValid) {
            throw new Error(validation.error || 'Invalid folder path');
        }
        
        // Check if folder already exists
        if (this.folders.includes(fullPath)) {
            throw new Error(`Folder "${fullPath}" already exists`);
        }
        
        // Validate parent exists if specified
        if (parentPath?.trim()) {
            const normalizedParent = FolderPathUtils.normalizePath(parentPath);
            // "Uncategorized" is a special virtual folder that means "root level"
            if (normalizedParent !== 'Uncategorized' && !this.folders.includes(normalizedParent)) {
                throw new Error(`Parent folder "${normalizedParent}" does not exist`);
            }
        }
        
        // Add the folder
        this.folders.push(fullPath);
        this.saveFolders();
        
        return fullPath;
    }

    /** Returns all folders including explicitly created ones and those from training records */
    public getAllFolders(): string[] {
        const recordFolders = new Set<string>();
        
        // Get folders from training records
        this.trainingRecords.forEach(record => {
            if (record.folder?.trim()) {
                const normalizedPath = FolderPathUtils.normalizePath(record.folder);
                recordFolders.add(normalizedPath);
                
                // Also add all ancestor paths to ensure parent folders exist
                const ancestors = FolderPathUtils.getAncestorPaths(normalizedPath);
                ancestors.forEach(ancestor => recordFolders.add(ancestor));
            }
        });
        
        // Combine with explicitly created folders
        const allFolders = new Set([...this.folders, ...recordFolders]);
        
        // Always include "Uncategorized" as a placeholder for root-level folder creation
        // This provides a clear visual target for creating root-level folders
        allFolders.add('Uncategorized');
        
        return Array.from(allFolders).sort((a, b) => {
            // Sort "Uncategorized" to the end
            if (a === 'Uncategorized' && b !== 'Uncategorized') {
                return 1;
            }
            if (b === 'Uncategorized' && a !== 'Uncategorized') {
                return -1;
            }
            return a.localeCompare(b);
        });
    }
    
    /** Builds a hierarchical folder tree structure */
    public getFolderTree(): FolderTreeNode[] {
        const allFolders = this.getAllFolders();
        const folderMap = new Map<string, FolderTreeNode>();
        const rootFolders: FolderTreeNode[] = [];
        
        // Count records per folder
        const folderCounts = new Map<string, number>();
        this.trainingRecords.forEach(record => {
            const folder = record.folder || 'Uncategorized';
            const normalized = folder === 'Uncategorized' ? folder : FolderPathUtils.normalizePath(folder);
            const count = folderCounts.get(normalized) || 0;
            folderCounts.set(normalized, count + 1);
        });
        
        // Create folder nodes
        allFolders.forEach(folderPath => {
            const node: FolderTreeNode = {
                name: folderPath === 'Uncategorized' ? 'Uncategorized' : FolderPathUtils.getFolderName(folderPath),
                fullPath: folderPath,
                children: [],
                recordCount: folderCounts.get(folderPath) || 0,
                totalRecordCount: 0, // Will be calculated after tree is built
                folderCount: 0 // Will be calculated after tree is built
            };
            folderMap.set(folderPath, node);
        });
        
        // Build the tree structure
        allFolders.forEach(folderPath => {
            const node = folderMap.get(folderPath)!;
            
            if (folderPath === 'Uncategorized') {
                rootFolders.push(node);
            } else {
                const parentPath = FolderPathUtils.getParentPath(folderPath);
                if (parentPath && folderMap.has(parentPath)) {
                    folderMap.get(parentPath)!.children.push(node);
                } else {
                    rootFolders.push(node);
                }
            }
        });
        
        // Calculate folder counts and total record counts (including subfolders)
        const calculateCounts = (node: FolderTreeNode): void => {
            // Set folder count to number of direct children
            node.folderCount = node.children.length;
            
            // Start with direct records in this folder
            node.totalRecordCount = node.recordCount;
            
            // Add counts from all child folders recursively
            node.children.forEach(child => {
                calculateCounts(child); // Recursively calculate child counts first
                node.totalRecordCount += child.totalRecordCount;
            });
        };
        
        // Calculate counts for all root folders (this will recursively handle all nodes)
        rootFolders.forEach(calculateCounts);
        
        // Sort children recursively and put Uncategorized at the end
        const sortNodes = (nodes: FolderTreeNode[]): void => {
            nodes.sort((a, b) => {
                if (a.fullPath === 'Uncategorized' && b.fullPath !== 'Uncategorized') {
                    return 1;
                }
                if (b.fullPath === 'Uncategorized' && a.fullPath !== 'Uncategorized') {
                    return -1;
                }
                return a.name.localeCompare(b.name);
            });
            
            nodes.forEach(node => {
                if (node.children.length > 0) {
                    sortNodes(node.children);
                }
            });
        };
        
        sortNodes(rootFolders);
        return rootFolders;
    }

    /** Deletes a folder and either moves its records to 'Uncategorized' or deletes them, returns count details */
    public deleteFolder(folderPath: string, deleteFiles: boolean = false): { movedCount: number; deletedCount: number } {
        const normalizedPath = FolderPathUtils.normalizePath(folderPath);
        
        if (normalizedPath === 'Uncategorized') {
            throw new Error('Cannot delete the "Uncategorized" folder');
        }

        // Create backup before deleting folder
        this.createBackup();
        
        // Remove from explicitly created folders (this folder and any subfolders)
        const foldersToRemove = this.folders.filter(folder => {
            const normalized = FolderPathUtils.normalizePath(folder);
            return normalized === normalizedPath || normalized.startsWith(normalizedPath + FolderPathUtils.SEPARATOR);
        });
        
        foldersToRemove.forEach(folder => {
            const index = this.folders.indexOf(folder);
            if (index > -1) {
                this.folders.splice(index, 1);
            }
        });
        
        if (foldersToRemove.length > 0) {
            this.saveFolders();
        }
        
        // Clear selected folder if it's the one being deleted or a subfolder
        const selectedFolder = this.getSelectedFolderId();
        if (selectedFolder) {
            const normalizedSelected = FolderPathUtils.normalizePath(selectedFolder);
            if (normalizedSelected === normalizedPath || normalizedSelected.startsWith(normalizedPath + FolderPathUtils.SEPARATOR)) {
                this.setSelectedFolderId(null);
            }
        }
        
        // Handle records in this folder and its subfolders
        let movedCount = 0;
        let deletedCount = 0;
        
        if (deleteFiles) {
            // Delete all records from this folder and its subfolders
            const recordsToDelete = this.trainingRecords.filter(record => {
                if (record.folder) {
                    const recordFolderPath = FolderPathUtils.normalizePath(record.folder);
                    return recordFolderPath === normalizedPath || recordFolderPath.startsWith(normalizedPath + FolderPathUtils.SEPARATOR);
                }
                return false;
            });
            
            recordsToDelete.forEach(record => {
                const index = this.trainingRecords.indexOf(record);
                if (index > -1) {
                    this.trainingRecords.splice(index, 1);
                    deletedCount++;
                }
            });
        } else {
            // Move all records from this folder and its subfolders to "Uncategorized"
            this.trainingRecords.forEach(record => {
                if (record.folder) {
                    const recordFolderPath = FolderPathUtils.normalizePath(record.folder);
                    if (recordFolderPath === normalizedPath || recordFolderPath.startsWith(normalizedPath + FolderPathUtils.SEPARATOR)) {
                        record.folder = 'Uncategorized';
                        movedCount++;
                    }
                }
            });
        }
        
        if (movedCount > 0 || deletedCount > 0) {
            this.saveTrainingRecords();
        }
        
        return { movedCount, deletedCount };
    }

    /**
     * Adds a new training record
     */
    public addTrainingRecord(record: Omit<TrainingRecord, 'id' | 'timestamp'>): TrainingRecord {
        const validationErrors = TrainingDataUtils.validateTrainingRecord({
            ...record,
            id: 'temp',
            timestamp: new Date().toISOString()
        });

        if (validationErrors.length > 0) {
            throw new Error(`Validation failed: ${validationErrors.join(', ')}`);
        }

        // Create backup before adding new record
        this.createBackup();

        const newRecord: TrainingRecord = {
            ...record,
            id: this.generateId(),
            timestamp: new Date().toISOString()
        };

        this.trainingRecords.push(newRecord);
        this.saveTrainingRecords();
        return newRecord;
    }

    /**
     * Gets all training records
     */
    public getTrainingRecords(): TrainingRecord[] {
        return [...this.trainingRecords];
    }

    /**
     * Gets a training record by ID
     */
    public getTrainingRecordById(id: string): TrainingRecord | undefined {
        return this.trainingRecords.find(record => record.id === id);
    }

    /**
     * Updates a training record
     */
    public updateTrainingRecord(id: string, updates: Partial<TrainingRecord>): boolean {
        const index = this.trainingRecords.findIndex(record => record.id === id);
        if (index === -1) {
            return false;
        }

        // Create backup before updating record
        this.createBackup();

        const updatedRecord = { ...this.trainingRecords[index], ...updates };
        
        // Validate the updated record
        const validationErrors = TrainingDataUtils.validateTrainingRecord(updatedRecord);
        if (validationErrors.length > 0) {
            throw new Error(`Validation failed: ${validationErrors.join(', ')}`);
        }

        this.trainingRecords[index] = updatedRecord;
        this.saveTrainingRecords();
        return true;
    }

    /**
     * Moves a training record to a different folder
     */
    public moveRecordToFolder(recordId: string, targetFolder: string): boolean {
        const record = this.trainingRecords.find(r => r.id === recordId);
        if (!record) {
            return false;
        }

        // Create backup before moving record
        this.createBackup();

        // Normalize the target folder name
        const normalizedFolder = targetFolder.trim() || 'Uncategorized';
        
        // Update the record's folder
        record.folder = normalizedFolder;
        
        // Save the changes
        this.saveTrainingRecords();
        return true;
    }

    /**
     * Moves a folder and all its contents (subfolders and records) to a new parent folder
     */
    public moveFolder(sourceFolderPath: string, targetParentPath: string): { movedFolders: number; movedRecords: number } {
        const normalizedSource = FolderPathUtils.normalizePath(sourceFolderPath);
        const normalizedTarget = targetParentPath === 'Uncategorized' ? null : FolderPathUtils.normalizePath(targetParentPath);
        
        if (normalizedSource === 'Uncategorized') {
            throw new Error('Cannot move the "Uncategorized" folder');
        }

        // Create backup before moving folder
        this.createBackup();
        
        // Calculate the new folder path
        const sourceFolderName = FolderPathUtils.getFolderName(normalizedSource);
        const newFolderPath = normalizedTarget ? 
            FolderPathUtils.combinePath(normalizedTarget, sourceFolderName) : 
            sourceFolderName;
        
        // Prevent moving folder into itself or its subfolder
        if (newFolderPath === normalizedSource || newFolderPath.startsWith(normalizedSource + FolderPathUtils.SEPARATOR)) {
            throw new Error('Cannot move folder into itself or its subfolder');
        }
        
        // Find all folders that need to be moved (source folder and all its subfolders)
        const foldersToMove = this.folders.filter(folder => {
            const normalized = FolderPathUtils.normalizePath(folder);
            return normalized === normalizedSource || normalized.startsWith(normalizedSource + FolderPathUtils.SEPARATOR);
        });
        
        // Find all records in these folders
        const recordsToMove = this.trainingRecords.filter(record => {
            const recordFolder = record.folder || 'Uncategorized';
            if (recordFolder === 'Uncategorized') {
                return false;
            }
            const normalized = FolderPathUtils.normalizePath(recordFolder);
            return normalized === normalizedSource || normalized.startsWith(normalizedSource + FolderPathUtils.SEPARATOR);
        });
        
        // Update folder paths
        foldersToMove.forEach(folder => {
            const normalized = FolderPathUtils.normalizePath(folder);
            let newPath: string;
            if (normalized === normalizedSource) {
                newPath = newFolderPath;
            } else {
                // This is a subfolder - update its path relative to the new parent
                const relativePath = normalized.substring(normalizedSource.length + 1);
                newPath = FolderPathUtils.combinePath(newFolderPath, relativePath);
            }
            
            const index = this.folders.indexOf(folder);
            if (index > -1) {
                this.folders[index] = newPath;
            }
        });
        
        // Update record folder paths
        recordsToMove.forEach(record => {
            const recordFolder = record.folder || 'Uncategorized';
            const normalized = FolderPathUtils.normalizePath(recordFolder);
            let newPath: string;
            if (normalized === normalizedSource) {
                newPath = newFolderPath;
            } else {
                // This record is in a subfolder - update its path relative to the new parent
                const relativePath = normalized.substring(normalizedSource.length + 1);
                newPath = FolderPathUtils.combinePath(newFolderPath, relativePath);
            }
            record.folder = newPath;
        });
        
        // Save changes
        this.saveFolders();
        this.saveTrainingRecords();
        
        return {
            movedFolders: foldersToMove.length,
            movedRecords: recordsToMove.length
        };
    }

    /**
     * Deletes a training record
     */
    public deleteTrainingRecord(id: string): boolean {
        const index = this.trainingRecords.findIndex(record => record.id === id);
        if (index === -1) {
            return false;
        }

        // Create backup before deleting record
        this.createBackup();

        this.trainingRecords.splice(index, 1);
        this.saveTrainingRecords();
        return true;
    }

    /**
     * Gets training records filtered by criteria
     */
    public getFilteredTrainingRecords(filters: {
        languages?: string[];
        frameworks?: string[];
        topics?: string[];
    }): TrainingRecord[] {
        return this.trainingRecords.filter(record => {
            return this.matchesLanguageFilter(record, filters.languages) &&
                   this.matchesFrameworkFilter(record, filters.frameworks) &&
                   this.matchesTopicFilter(record, filters.topics);
        });
    }

    private matchesLanguageFilter(record: TrainingRecord, languages?: string[]): boolean {
        if (!languages || languages.length === 0) {
            return true;
        }
        if (!Array.isArray(record.metadata.languages)) {
            return false;
        }
        return languages.some(lang => record.metadata.languages.includes(lang));
    }

    private matchesFrameworkFilter(record: TrainingRecord, frameworks?: string[]): boolean {
        if (!frameworks || frameworks.length === 0) {
            return true;
        }
        if (!Array.isArray(record.metadata.frameworks)) {
            return false;
        }
        return frameworks.some(fw => record.metadata.frameworks.includes(fw));
    }

    private matchesTopicFilter(record: TrainingRecord, topics?: string[]): boolean {
        if (!topics || topics.length === 0) {
            return true;
        }
        if (!Array.isArray(record.metadata.topics)) {
            return false;
        }
        return topics.some(topic => record.metadata.topics.includes(topic));
    }



    /**
     * Exports training records to JSONL format
     */
    public async exportToJsonl(filters?: {
        languages?: string[];
        frameworks?: string[];
        topics?: string[];
    }): Promise<string> {
        const config = vscode.workspace.getConfiguration('copilotLibrary');
        const datasetPath = config.get<string>('datasetPath', '${workspaceFolder}/training-dataset');
        
        // Resolve workspace folder path
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders || workspaceFolders.length === 0) {
            throw new Error('No workspace folder found');
        }
        
        const resolvedPath = datasetPath.replace('${workspaceFolder}', workspaceFolders[0].uri.fsPath);
        const outputDir = resolvedPath;
        
        // Ensure output directory exists
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const fileName = `${timestamp}.jsonl`;
        const filePath = path.join(outputDir, fileName);

        // Get records to export (filtered if needed)
        const recordsToExport = filters ? 
            this.getFilteredTrainingRecords(filters) : 
            this.trainingRecords;

        // Convert to export format
        const jsonlContent = recordsToExport.map(record => {
            const exportData = TrainingDataUtils.toExportFormat(
                record, 
                this.config.export.includeMetadata
            );
            return JSON.stringify(exportData);
        }).join('\n');

        fs.writeFileSync(filePath, jsonlContent);
        return filePath;
    }

    /**
     * Exports specific training records to JSONL format
     */
    public async exportFilteredRecords(records: TrainingRecord[]): Promise<string> {
        const config = vscode.workspace.getConfiguration('copilotLibrary');
        const datasetPath = config.get<string>('datasetPath', '${workspaceFolder}/training-dataset');
        
        // Resolve workspace folder path
        const workspaceFolders = vscode.workspace.workspaceFolders;
        if (!workspaceFolders || workspaceFolders.length === 0) {
            throw new Error('No workspace folder found');
        }
        
        const resolvedPath = datasetPath.replace('${workspaceFolder}', workspaceFolders[0].uri.fsPath);
        const outputDir = resolvedPath;
        
        // Ensure output directory exists
        if (!fs.existsSync(outputDir)) {
            fs.mkdirSync(outputDir, { recursive: true });
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const fileName = `training-dataset-filtered-${timestamp}.jsonl`;
        const filePath = path.join(outputDir, fileName);

        // Convert to export format
        const jsonlContent = records.map(record => {
            const exportData = TrainingDataUtils.toExportFormat(
                record, 
                this.config.export.includeMetadata
            );
            return JSON.stringify(exportData);
        }).join('\n');

        fs.writeFileSync(filePath, jsonlContent);
        return filePath;
    }

    /**
     * Imports training records from JSONL file
     */
    public async importFromJsonl(filePath: string): Promise<number> {
        try {
            const content = fs.readFileSync(filePath, 'utf8');
            const lines = content.trim().split('\n');
            let importCount = 0;

            for (const line of lines) {
                if (line.trim()) {
                    const exportData: TrainingDataExport = JSON.parse(line);
                    
                    // Convert back to training record format
                    const record: Omit<TrainingRecord, 'id' | 'timestamp'> = {
                        name: `Imported Record ${importCount + 1}`,
                        description: 'Imported from JSONL file',
                        prompt: exportData.prompt,
                        incorrect_response: { files: exportData.incorrect_response },
                        explanation: exportData.explanation,
                        correct_response: { files: exportData.correct_response },
                        metadata: {
                            languages: exportData.metadata?.languages || [],
                            frameworks: exportData.metadata?.frameworks || [],
                            topics: exportData.metadata?.topics || [],
                            custom: exportData.metadata?.custom || {}
                        }
                    };

                    this.addTrainingRecord(record);
                    importCount++;
                }
            }

            return importCount;
        } catch (error) {
            throw new Error(`Failed to import from JSONL: ${error}`);
        }
    }

    /**
     * Clears all training records
     */
    public clear(): void {
        // Create backup before clearing all records
        this.createBackup();
        
        this.trainingRecords = [];
        this.saveTrainingRecords();
    }

    /**
     * Gets configuration
     */
    /** Returns current configuration settings */
    public getConfiguration(): TrainingDatasetConfig {
        return { ...this.config };
    }

    /** Returns the path to the extension config file */
    public getConfigFilePath(): string {
        return this.configFile;
    }

    /** Returns the current storage directory path */
    public getStoragePath(): string {
        return this.storageUri.fsPath;
    }

    /**
     * Updates configuration
     */
    /** Updates configuration with provided values and saves to disk */
    public updateConfiguration(updates: Partial<TrainingDatasetConfig>): void {
        this.config = { ...this.config, ...updates };
        this.saveConfiguration();
    }

    /** Returns statistical summary of the training dataset */
    public getStats(): TrainingDatasetStats {
        return TrainingDataUtils.generateStats(this.trainingRecords);
    }

    /** Filters training records by programming language */
    public getTrainingRecordsByLanguage(language: string): TrainingRecord[] {
        return this.trainingRecords.filter(record => 
            Array.isArray(record.metadata.languages) && record.metadata.languages.includes(language)
        );
    }

    /** Filters training records by framework */
    public getTrainingRecordsByFramework(framework: string): TrainingRecord[] {
        return this.trainingRecords.filter(record => 
            Array.isArray(record.metadata.frameworks) && record.metadata.frameworks.includes(framework)
        );
    }

    /** Filters training records by topic */
    public getTrainingRecordsByTopic(topic: string): TrainingRecord[] {
        return this.trainingRecords.filter(record => 
            Array.isArray(record.metadata.topics) && record.metadata.topics.includes(topic)
        );
    }

    /** Generates a unique ID for training records */
    private generateId(): string {
        return Date.now().toString(36) + Math.random().toString(36).substring(2);
    }

    /** Validates metadata against configured fields, returns array of error messages */
    public validateMetadata(metadata: TrainingRecordMetadata): string[] {
        const errors: string[] = [];

        for (const fieldConfig of this.config.metadataFields) {
            const requiredError = this.validateRequiredField(fieldConfig, metadata);
            if (requiredError) {
                errors.push(requiredError);
            }

            const typeError = this.validateFieldType(fieldConfig, metadata);
            if (typeError) {
                errors.push(typeError);
            }
        }

        return errors;
    }

    /** Validates that a required field has a value, returns error message or null */
    private validateRequiredField(fieldConfig: any, metadata: TrainingRecordMetadata): string | null {
        if (!fieldConfig.required) {
            return null;
        }

        const value = (metadata as any)[fieldConfig.id];
        
        if (value === undefined || value === null || 
            (Array.isArray(value) && value.length === 0) ||
            (typeof value === 'string' && !value.trim())) {
            return `${fieldConfig.label} is required`;
        }

        return null;
    }

    /** Validates field value matches the expected type */
    private validateFieldType(fieldConfig: any, metadata: TrainingRecordMetadata): string | null {
        const value = (metadata as any)[fieldConfig.id];
        if (value === undefined || value === null) {
            return null;
        }

        switch (fieldConfig.type) {
            case 'number':
                return this.validateNumberField(fieldConfig, value);
            case 'boolean':
                return this.validateBooleanField(fieldConfig, value);
            case 'multiselect':
            case 'tags':
                return this.validateArrayField(fieldConfig, value);
            default:
                return null;
        }
    }

    /** Validates number field value and constraints */
    private validateNumberField(fieldConfig: any, value: any): string | null {
        if (typeof value !== 'number') {
            return `${fieldConfig.label} must be a number`;
        }

        if (fieldConfig.validation) {
            if (fieldConfig.validation.min !== undefined && value < fieldConfig.validation.min) {
                return `${fieldConfig.label} must be at least ${fieldConfig.validation.min}`;
            }
            if (fieldConfig.validation.max !== undefined && value > fieldConfig.validation.max) {
                return `${fieldConfig.label} must be at most ${fieldConfig.validation.max}`;
            }
        }

        return null;
    }

    /** Validates boolean field value */
    private validateBooleanField(fieldConfig: any, value: any): string | null {
        if (typeof value !== 'boolean') {
            return `${fieldConfig.label} must be true or false`;
        }
        return null;
    }

    /** Validates array field value */
    private validateArrayField(fieldConfig: any, value: any): string | null {
        if (!Array.isArray(value)) {
            return `${fieldConfig.label} must be an array`;
        }
        return null;
    }

    /** Returns available metadata templates for selection */
    public async getMetadataTemplates(): Promise<Array<{id: string, name: string}>> {
        try {
            const config = this.getConfiguration();
            return config.metadataTemplates || [];
        } catch (error) {
            console.error('Error getting metadata templates:', error);
            return [];
        }
    }

    /** Returns currently selected template ID, verifies template still exists */
    public getSelectedTemplateId(): string | null {
        try {
            const config = this.getConfiguration();
            const selectedId = config.selectedTemplateId;
            
            // Null-safety check: verify the template still exists
            if (selectedId) {
                const templates = config.metadataTemplates || [];
                const templateExists = templates.some(t => t.id === selectedId);
                if (!templateExists) {
                    // Template no longer exists, clear the selection
                    this.setSelectedTemplateId(null);
                    return null;
                }
                return selectedId;
            }
            
            return null;
        } catch (error) {
            console.error('Error getting selected template ID:', error);
            return null;
        }
    }

    /** Sets selected template ID with existence validation */
    public setSelectedTemplateId(templateId: string | null): void {
        try {
            const config = this.getConfiguration();
            
            // Null-safety check: if templateId is provided, verify it exists
            if (templateId) {
                const templates = config.metadataTemplates || [];
                const templateExists = templates.some(t => t.id === templateId);
                if (!templateExists) {
                    console.warn(`Template ${templateId} does not exist, setting to null`);
                    templateId = null;
                }
            }
            
            this.config.selectedTemplateId = templateId || undefined;
            this.saveConfiguration();
        } catch (error) {
            console.error('Error setting selected template ID:', error);
        }
    }

    /** Returns currently selected folder ID, verifies folder still exists */
    public getSelectedFolderId(): string | null {
        try {
            const config = this.getConfiguration();
            const selectedId = config.selectedFolderId;
            
            // Null-safety check: verify the folder still exists
            if (selectedId) {
                const folders = this.getAllFolders();
                const folderExists = folders.includes(selectedId);
                if (!folderExists) {
                    // Folder no longer exists, clear the selection
                    this.setSelectedFolderId(null);
                    return null;
                }
                return selectedId;
            }
            
            return null;
        } catch (error) {
            console.error('Error getting selected folder ID:', error);
            return null;
        }
    }

    /** Sets selected folder ID with existence validation */
    public setSelectedFolderId(folderId: string | null): void {
        try {
            // Null-safety check: if folderId is provided, verify it exists
            if (folderId) {
                const folders = this.getAllFolders();
                const folderExists = folders.includes(folderId);
                if (!folderExists) {
                    console.warn(`Folder ${folderId} does not exist, setting to null`);
                    folderId = null;
                }
            }
            
            this.config.selectedFolderId = folderId || undefined;
            this.saveConfiguration();
        } catch (error) {
            console.error('Error setting selected folder ID:', error);
        }
    }

    /** Retrieves a specific metadata template by ID */
    public async getMetadataTemplate(templateId: string): Promise<{id: string, name: string, metadata: any} | null> {
        try {
            const config = this.getConfiguration();
            const templates = config.metadataTemplates || [];
            return templates.find((t: any) => t.id === templateId) || null;
        } catch (error) {
            console.error('Error getting metadata template:', error);
            return null;
        }
    }

    /** Saves a metadata template, updating existing or creating new, returns template ID */
    public async saveMetadataTemplate(templateName: string, metadata: any): Promise<string> {
        try {
            const config = this.getConfiguration();
            const templates = config.metadataTemplates || [];
            
            // Check if template with same name exists
            const existingIndex = templates.findIndex((t: any) => t.name === templateName);
            
            let templateId: string;
            if (existingIndex >= 0) {
                // Use existing template ID when replacing
                templateId = templates[existingIndex].id;
                templates[existingIndex] = {
                    id: templateId,
                    name: templateName,
                    metadata: metadata
                };
            } else {
                // Generate unique ID for new template
                templateId = `template_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
                const newTemplate = {
                    id: templateId,
                    name: templateName,
                    metadata: metadata
                };
                templates.push(newTemplate);
            }
            
            // Update the current configuration object
            this.config.metadataTemplates = templates;
            this.saveConfiguration();
            
            return templateId;
        } catch (error) {
            console.error('Error saving metadata template:', error);
            throw error;
        }
    }

    /** Deletes a metadata template and clears selection if it was selected */
    public async deleteMetadataTemplate(templateId: string): Promise<void> {
        try {
            const config = this.getConfiguration();
            const templates = config.metadataTemplates || [];
            
            const filteredTemplates = templates.filter((t: any) => t.id !== templateId);
            
            // Update the current configuration object
            this.config.metadataTemplates = filteredTemplates;
            
            // Clear selected template if it was the one being deleted
            if (this.config.selectedTemplateId === templateId) {
                this.config.selectedTemplateId = undefined;
            }
            
            this.saveConfiguration();
        } catch (error) {
            console.error('Error deleting metadata template:', error);
            throw error;
        }
    }

    /** Renames an existing metadata template */
    public async renameMetadataTemplate(templateId: string, newName: string): Promise<void> {
        try {
            const config = this.getConfiguration();
            const templates = config.metadataTemplates || [];
            
            const templateIndex = templates.findIndex((t: any) => t.id === templateId);
            if (templateIndex >= 0) {
                templates[templateIndex].name = newName;
                
                // Update the current configuration object
                this.config.metadataTemplates = templates;
                this.saveConfiguration();
            } else {
                throw new Error('Template not found');
            }
        } catch (error) {
            console.error('Error renaming metadata template:', error);
            throw error;
        }
    }

    /** Imports metadata templates from external data with conflict resolution */
    public async importMetadataTemplates(templatesData: any[]): Promise<void> {
        try {
            const config = this.getConfiguration();
            const existingTemplates = config.metadataTemplates || [];
            
            // Validate and process imported templates
            const validTemplates = templatesData.filter((template: any) => 
                template.id && template.name && template.metadata
            );
            
            // Generate new IDs for imported templates to avoid conflicts
            const importedTemplates = validTemplates.map((template: any) => ({
                ...template,
                id: `imported_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
                name: template.name + ' (Imported)'
            }));
            
            // Merge with existing templates
            const allTemplates = [...existingTemplates, ...importedTemplates];
            
            // Update the current configuration object
            this.config.metadataTemplates = allTemplates;
            this.saveConfiguration();
        } catch (error) {
            console.error('Error importing metadata templates:', error);
            throw error;
        }
    }
}