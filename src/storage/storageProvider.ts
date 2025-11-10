/**
 * Storage provider abstraction layer for Copilot Library
 * Allows multiple storage backends (local file system, Google Drive, etc.)
 */

export enum StorageProviderType {
    Local = 'local',
    GoogleDrive = 'googleDrive'
}

export enum ChangeType {
    Created = 'created',
    Modified = 'modified',
    Deleted = 'deleted'
}

/**
 * Interface for all storage providers
 */
export interface StorageProvider {
    readonly type: StorageProviderType;
    
    /**
     * Read file contents as string
     * @param path Relative path to file from storage root
     */
    readFile(path: string): Promise<string>;
    
    /**
     * Write content to file
     * @param path Relative path to file from storage root
     * @param content File content to write
     */
    writeFile(path: string, content: string): Promise<void>;
    
    /**
     * Delete a file
     * @param path Relative path to file from storage root
     */
    deleteFile(path: string): Promise<void>;
    
    /**
     * Check if file exists
     * @param path Relative path to file from storage root
     */
    fileExists(path: string): Promise<boolean>;
    
    /**
     * Create directory (no-op if already exists)
     * @param path Relative path to directory from storage root
     */
    createDirectory(path: string): Promise<void>;
    
    /**
     * List all files in a directory
     * @param path Relative path to directory from storage root
     * @returns Array of file names (not full paths)
     */
    listFiles(path: string): Promise<string[]>;
    
    /**
     * Get last modified timestamp
     * @param path Relative path to file from storage root
     */
    getLastModified(path: string): Promise<Date>;
    
    /**
     * Initialize the storage provider
     */
    initialize(): Promise<void>;
    
    /**
     * Cleanup and release resources
     */
    dispose(): Promise<void>;
    
    /**
     * Check if sync is in progress
     */
    isSyncing(): boolean;
    
    /**
     * Wait for any pending sync operations to complete
     */
    waitForSync(): Promise<void>;
    
    /**
     * Get a human-readable description of the storage location
     */
    getStorageLocation(): string;
}

/**
 * Configuration for storage providers
 */
export interface StorageProviderConfig {
    type: StorageProviderType;
    [key: string]: any;
}
