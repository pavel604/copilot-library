/**
 * Local file system storage provider
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { StorageProvider, StorageProviderType } from '../storageProvider';

export class LocalStorageProvider implements StorageProvider {
    readonly type = StorageProviderType.Local;
    private syncInProgress = false;

    constructor(private readonly storagePath: string) {}

    async initialize(): Promise<void> {
        // Ensure storage directory exists
        await this.createDirectory('');
    }

    async readFile(filePath: string): Promise<string> {
        const fullPath = this.getFullPath(filePath);
        return fs.promises.readFile(fullPath, 'utf8');
    }

    async writeFile(filePath: string, content: string): Promise<void> {
        this.syncInProgress = true;
        try {
            const fullPath = this.getFullPath(filePath);
            
            // Ensure parent directory exists
            const parentDir = path.dirname(fullPath);
            if (!fs.existsSync(parentDir)) {
                await fs.promises.mkdir(parentDir, { recursive: true });
            }
            
            await fs.promises.writeFile(fullPath, content, 'utf8');
        } finally {
            this.syncInProgress = false;
        }
    }

    async deleteFile(filePath: string): Promise<void> {
        const fullPath = this.getFullPath(filePath);
        if (fs.existsSync(fullPath)) {
            await fs.promises.unlink(fullPath);
        }
    }

    async fileExists(filePath: string): Promise<boolean> {
        const fullPath = this.getFullPath(filePath);
        return fs.existsSync(fullPath);
    }

    async createDirectory(dirPath: string): Promise<void> {
        const fullPath = this.getFullPath(dirPath);
        if (!fs.existsSync(fullPath)) {
            await fs.promises.mkdir(fullPath, { recursive: true });
        }
    }

    async listFiles(dirPath: string): Promise<string[]> {
        const fullPath = this.getFullPath(dirPath);
        
        if (!fs.existsSync(fullPath)) {
            return [];
        }
        
        const entries = await fs.promises.readdir(fullPath, { withFileTypes: true });
        return entries
            .filter(entry => entry.isFile())
            .map(entry => entry.name);
    }

    async getLastModified(filePath: string): Promise<Date> {
        const fullPath = this.getFullPath(filePath);
        const stats = await fs.promises.stat(fullPath);
        return stats.mtime;
    }

    isSyncing(): boolean {
        return this.syncInProgress;
    }

    async waitForSync(): Promise<void> {
        while (this.syncInProgress) {
            await new Promise(resolve => setTimeout(resolve, 10));
        }
    }

    async dispose(): Promise<void> {
        // No cleanup needed for local storage
    }

    getStorageLocation(): string {
        return this.storagePath;
    }

    private getFullPath(relativePath: string): string {
        if (!relativePath) {
            return this.storagePath;
        }
        return path.join(this.storagePath, relativePath);
    }
}
