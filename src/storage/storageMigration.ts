/**
 * Storage migration manager for moving data between storage providers
 */

import * as vscode from 'vscode';
import { StorageProvider } from './storageProvider';

export class StorageMigrationManager {
    /**
     * Migrate all data from source to destination storage provider
     */
    async migrate(
        sourceProvider: StorageProvider,
        destProvider: StorageProvider,
        progressCallback?: (message: string, increment?: number) => void
    ): Promise<void> {
        progressCallback?.('Scanning source storage...', 0);
        
        // Get all files from source
        const files = await this.getAllFiles(sourceProvider, '');
        
        if (files.length === 0) {
            progressCallback?.('No files to migrate', 100);
            return;
        }
        
        progressCallback?.(`Found ${files.length} files to migrate`, 10);
        
        // Migrate each file
        const increment = 80 / files.length;
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            progressCallback?.(`Migrating ${i + 1}/${files.length}: ${file}`, increment);
            
            try {
                const content = await sourceProvider.readFile(file);
                await destProvider.writeFile(file, content);
            } catch (error) {
                console.error(`Failed to migrate ${file}:`, error);
                throw new Error(`Failed to migrate ${file}: ${error}`);
            }
        }
        
        progressCallback?.('Migration complete!', 100);
    }
    
    /**
     * Migrate with user-friendly progress window
     */
    async migrateWithProgress(
        sourceProvider: StorageProvider,
        destProvider: StorageProvider
    ): Promise<void> {
        return vscode.window.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: `Migrating data from ${sourceProvider.getStorageLocation()} to ${destProvider.getStorageLocation()}`,
                cancellable: false
            },
            async (progress) => {
                await this.migrate(
                    sourceProvider,
                    destProvider,
                    (message, increment) => {
                        progress.report({ message, increment });
                    }
                );
            }
        );
    }
    
    /**
     * Get all files recursively from a storage provider
     */
    private async getAllFiles(provider: StorageProvider, path: string): Promise<string[]> {
        const files: string[] = [];
        
        try {
            const items = await provider.listFiles(path);
            
            for (const item of items) {
                const itemPath = path ? `${path}/${item}` : item;
                
                // Check if it's a file
                if (await provider.fileExists(itemPath)) {
                    files.push(itemPath);
                }
            }
        } catch (error) {
            console.warn(`Failed to list files in ${path}:`, error);
        }
        
        return files;
    }
    
    /**
     * Compare two storage providers and return differences
     */
    async compareStorages(
        provider1: StorageProvider,
        provider2: StorageProvider
    ): Promise<{
        onlyInFirst: string[];
        onlyInSecond: string[];
        different: string[];
    }> {
        const files1 = await this.getAllFiles(provider1, '');
        const files2 = await this.getAllFiles(provider2, '');
        
        const set1 = new Set(files1);
        const set2 = new Set(files2);
        
        const onlyInFirst: string[] = [];
        const onlyInSecond: string[] = [];
        const different: string[] = [];
        
        // Files only in first
        for (const file of files1) {
            if (!set2.has(file)) {
                onlyInFirst.push(file);
            }
        }
        
        // Files only in second
        for (const file of files2) {
            if (!set1.has(file)) {
                onlyInSecond.push(file);
            }
        }
        
        // Files in both - check if different
        const commonFiles = files1.filter(f => set2.has(f));
        for (const file of commonFiles) {
            try {
                const content1 = await provider1.readFile(file);
                const content2 = await provider2.readFile(file);
                
                if (content1 !== content2) {
                    different.push(file);
                }
            } catch (error) {
                console.warn(`Failed to compare ${file}:`, error);
            }
        }
        
        return { onlyInFirst, onlyInSecond, different };
    }
}
