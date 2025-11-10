/**
 * Google Drive storage provider implementation
 */

import { google, drive_v3 } from 'googleapis';
import { StorageProvider, StorageProviderType } from '../storageProvider';
import { GoogleDriveAuthManager } from './googleDriveAuth';

export class GoogleDriveStorageProvider implements StorageProvider {
    readonly type = StorageProviderType.GoogleDrive;
    
    private drive: drive_v3.Drive | null = null;
    private rootFolderId: string | null = null;
    private readonly fileCache: Map<string, string> = new Map(); // path -> fileId
    private readonly folderCache: Map<string, string> = new Map(); // path -> folderId
    private syncInProgress: boolean = false;
    
    constructor(
        private readonly authManager: GoogleDriveAuthManager,
        private readonly folderName: string = 'Copilot Library'
    ) {}
    
    async initialize(): Promise<void> {
        const auth = await this.authManager.authenticate();
        this.drive = google.drive({ version: 'v3', auth });
        
        // Find or create root folder
        this.rootFolderId = await this.findOrCreateRootFolder();
        this.folderCache.set('', this.rootFolderId);
        
        // Build initial file cache
        await this.rebuildFileCache();
    }
    
    async readFile(path: string): Promise<string> {
        const fileId = await this.getFileId(path);
        
        const response = await this.drive!.files.get({
            fileId,
            alt: 'media'
        }, { responseType: 'text' });
        
        return response.data as string;
    }
    
    async writeFile(path: string, content: string): Promise<void> {
        this.syncInProgress = true;
        try {
            const fileId = this.fileCache.get(path);
            
            if (fileId) {
                // Update existing file
                await this.drive!.files.update({
                    fileId,
                    media: {
                        mimeType: 'application/json',
                        body: content
                    }
                });
            } else {
                // Create new file
                const parentFolderId = await this.ensureParentFolder(path);
                const fileName = this.getFileName(path);
                
                const response = await this.drive!.files.create({
                    requestBody: {
                        name: fileName,
                        parents: [parentFolderId],
                        mimeType: 'application/json'
                    },
                    media: {
                        mimeType: 'application/json',
                        body: content
                    },
                    fields: 'id'
                });
                
                this.fileCache.set(path, response.data.id!);
            }
        } finally {
            this.syncInProgress = false;
        }
    }
    
    async deleteFile(path: string): Promise<void> {
        const fileId = await this.getFileId(path);
        await this.drive!.files.delete({ fileId });
        this.fileCache.delete(path);
    }
    
    async fileExists(path: string): Promise<boolean> {
        return this.fileCache.has(path);
    }
    
    async createDirectory(path: string): Promise<void> {
        await this.ensureParentFolder(path);
    }
    
    async listFiles(path: string): Promise<string[]> {
        const folderId = await this.getFolderId(path);
        
        const response = await this.drive!.files.list({
            q: `'${folderId}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed=false`,
            fields: 'files(id, name)',
            pageSize: 1000
        });
        
        return response.data.files?.map((f: any) => f.name!) || [];
    }
    
    async getLastModified(path: string): Promise<Date> {
        const fileId = await this.getFileId(path);
        
        const response = await this.drive!.files.get({
            fileId,
            fields: 'modifiedTime'
        });
        
        return new Date(response.data.modifiedTime!);
    }
    
    isSyncing(): boolean {
        return this.syncInProgress;
    }
    
    async waitForSync(): Promise<void> {
        while (this.syncInProgress) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    
    async dispose(): Promise<void> {
        this.drive = null;
        this.fileCache.clear();
        this.folderCache.clear();
    }
    
    getStorageLocation(): string {
        return `Google Drive/${this.folderName}`;
    }
    
    // Private helper methods
    
    private async findOrCreateRootFolder(): Promise<string> {
        // Search for existing folder
        const response = await this.drive!.files.list({
            q: `name='${this.folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
            fields: 'files(id, name)',
            spaces: 'drive'
        });
        
        if (response.data.files && response.data.files.length > 0) {
            return response.data.files[0].id!;
        }
        
        // Create new folder
        const createResponse = await this.drive!.files.create({
            requestBody: {
                name: this.folderName,
                mimeType: 'application/vnd.google-apps.folder'
            },
            fields: 'id'
        });
        
        return createResponse.data.id!;
    }
    
    private async rebuildFileCache(): Promise<void> {
        this.fileCache.clear();
        await this.scanFolder(this.rootFolderId!, '');
    }
    
    private async scanFolder(folderId: string, currentPath: string): Promise<void> {
        const response = await this.drive!.files.list({
            q: `'${folderId}' in parents and trashed=false`,
            fields: 'files(id, name, mimeType)',
            pageSize: 1000
        });
        
        for (const file of response.data.files || []) {
            const filePath = currentPath ? `${currentPath}/${file.name}` : file.name!;
            
            if (file.mimeType === 'application/vnd.google-apps.folder') {
                this.folderCache.set(filePath, file.id!);
                await this.scanFolder(file.id!, filePath);
            } else {
                this.fileCache.set(filePath, file.id!);
            }
        }
    }
    
    private async getFileId(path: string): Promise<string> {
        const fileId = this.fileCache.get(path);
        if (!fileId) {
            throw new Error(`File not found: ${path}`);
        }
        return fileId;
    }
    
    private async getFolderId(path: string): Promise<string> {
        if (!path) {
            return this.rootFolderId!;
        }
        
        // Check cache first
        const cachedId = this.folderCache.get(path);
        if (cachedId) {
            return cachedId;
        }
        
        // Navigate folder structure
        let currentFolderId = this.rootFolderId!;
        const parts = path.split('/');
        let currentPath = '';
        
        for (const part of parts) {
            currentPath = currentPath ? `${currentPath}/${part}` : part;
            
            // Check cache for this level
            const cachedLevelId = this.folderCache.get(currentPath);
            if (cachedLevelId) {
                currentFolderId = cachedLevelId;
                continue;
            }
            
            const response = await this.drive!.files.list({
                q: `name='${part}' and '${currentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
                fields: 'files(id)'
            });
            
            if (!response.data.files || response.data.files.length === 0) {
                throw new Error(`Folder not found: ${path}`);
            }
            
            currentFolderId = response.data.files[0].id!;
            this.folderCache.set(currentPath, currentFolderId);
        }
        
        return currentFolderId;
    }
    
    private async ensureParentFolder(path: string): Promise<string> {
        const parts = path.split('/');
        parts.pop(); // Remove file name
        
        if (parts.length === 0) {
            return this.rootFolderId!;
        }
        
        let currentFolderId = this.rootFolderId!;
        let currentPath = '';
        
        for (const part of parts) {
            currentPath = currentPath ? `${currentPath}/${part}` : part;
            
            // Check cache first
            const cachedId = this.folderCache.get(currentPath);
            if (cachedId) {
                currentFolderId = cachedId;
                continue;
            }
            
            currentFolderId = await this.findOrCreateFolder(part, currentFolderId);
            this.folderCache.set(currentPath, currentFolderId);
        }
        
        return currentFolderId;
    }
    
    private async findOrCreateFolder(name: string, parentId: string): Promise<string> {
        // Try to find existing folder
        const response = await this.drive!.files.list({
            q: `name='${name}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
            fields: 'files(id)'
        });
        
        if (response.data.files && response.data.files.length > 0) {
            return response.data.files[0].id!;
        }
        
        // Create new folder
        const createResponse = await this.drive!.files.create({
            requestBody: {
                name,
                parents: [parentId],
                mimeType: 'application/vnd.google-apps.folder'
            },
            fields: 'id'
        });
        
        return createResponse.data.id!;
    }
    
    private getFileName(path: string): string {
        const parts = path.split('/');
        return parts.at(-1)!;
    }
}
