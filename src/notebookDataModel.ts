/**
 * Data model for notebook management
 */

export interface NotebookMetadata {
    id: string;
    name: string;
    description?: string;
    filePath: string;
    folder?: string;
    tags?: string[];
    language?: string; // jupyter, python, r, julia, etc.
    createdAt: string;
    updatedAt: string;
    lastOpenedAt?: string;
    fileSize?: number;
    cellCount?: number;
}

export interface NotebookFolder {
    name: string;
    fullPath: string;
    parent: string | null;
}

export enum NotebookViewMode {
    Folders = 'folders',
    Languages = 'languages',
    RecentlyOpened = 'recentlyOpened',
    TagSearch = 'tagSearch'
}

export interface NotebookStats {
    totalNotebooks: number;
    languageDistribution: { [language: string]: number };
    recentlyOpened: number;
    totalFolders: number;
}
