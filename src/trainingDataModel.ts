/**
 * Training Data Model for BYOM (Bring Your Own Model) Extension
 * 
 * This module defines the data structures for collecting code snippets
 * as training records with correct/incorrect response pairs for model training.
 */

/**
 * View modes for organizing training records in the tree view
 */
export enum TreeViewMode {
    Folders = 'folders',
    Languages = 'languages',
    TagSearch = 'tagSearch'
}

/**
 * Represents a single code file response within a training example
 */
export interface CodeFileResponse {
    /** File name (e.g., "User.razor", "UserService.cs") */
    fileName: string;
    /** The actual code content */
    content: string;
}

/**
 * Represents a multi-file code response (correct or incorrect)
 */
export interface CodeResponse {
    /** Collection of code files that make up this response */
    files: { [fileName: string]: string };
    /** Optional additional context or comments about this response */
    context?: string;
}

/**
 * Core training record structure
 */
export interface TrainingRecord {
    /** Unique identifier for the training record */
    id: string;
    
    /** Human-readable name for this training example */
    name: string;
    
    /** Detailed description of what this training record demonstrates */
    description?: string;
    
    /** The prompt/question that should generate the code responses */
    prompt: string;
    
    /** The incorrect response (what the model should NOT generate) */
    incorrect_response?: CodeResponse;
    
    /** The correct response (what the model SHOULD generate) */
    correct_response?: CodeResponse;
    
    /** Explanation of why the incorrect response is wrong and the correct one is right */
    explanation?: string;
    
    /** Folder/category for organizing training records */
    folder?: string;
    
    /** Timestamp when this record was created */
    timestamp: string;
    
    /** ID of the metadata template used for this record (if any) */
    templateId?: string;
    
    /** Configurable metadata fields */
    metadata: TrainingRecordMetadata;
}

/**
 * Configurable metadata that can be attached to training records.
 * All fields are dynamically configured through extension-config.json
 * and can be of various types: text, select, multiselect, number, boolean, tags
 */
export interface TrainingRecordMetadata {
    /** 
     * Dynamic metadata fields - structure determined by extension-config.json
     * Field types supported:
     * - text: string
     * - select: string 
     * - multiselect: string[]
     * - number: number
     * - boolean: boolean
     * - tags: string[]
     */
    [key: string]: any;
}

/**
 * Configuration schema for metadata fields - allows users to customize
 * which metadata fields are collected and how they're structured
 */
export interface MetadataFieldConfig {
    /** Field identifier */
    id: string;
    
    /** Display name for the field */
    label: string;
    
    /** Field type */
    type: 'text' | 'select' | 'multiselect' | 'number' | 'boolean' | 'tags';
    
    /** Whether this field is required */
    required: boolean;
    
    /** Default value */
    defaultValue?: any;
    
    /** Options for select/multiselect fields */
    options?: string[];
    
    /** Help text or description */
    description?: string;
    
    /** Validation rules */
    validation?: {
        min?: number;
        max?: number;
        pattern?: string;
    };
}

/**
 * Training dataset configuration
 */
export interface TrainingDatasetConfig {
    /** Custom metadata field definitions */
    metadataFields: MetadataFieldConfig[];
    
    /** Saved metadata templates */
    metadataTemplates?: Array<{
        id: string;
        name: string;
        metadata: any;
    }>;
    
    /** Currently selected metadata template ID */
    selectedTemplateId?: string;
    
    /** Currently selected folder for new records */
    selectedFolderId?: string;
    

    
    /** Export format preferences */
    export: {
        includeMetadata: boolean;
        includeSource: boolean;
        formatVersion: string;
    };
}

/**
 * Export format for training data - the final JSONL structure
 */
export interface TrainingDataExport {
    /** The training prompt */
    prompt: string;
    
    /** The incorrect response example */
    incorrect_response: { [fileName: string]: string };
    
    /** Explanation of the differences */
    explanation: string;

    /** The correct response example */
    correct_response: { [fileName: string]: string };
    
    /** Optional metadata (configurable) */
    metadata?: Partial<TrainingRecordMetadata>;
}

/**
 * Statistics about the training dataset
 */
export interface TrainingDatasetStats {
    totalRecords: number;
    languageDistribution: { [language: string]: number };
    topicDistribution: { [topic: string]: number };
    averageQuality: number;
    recentlyAdded: number; // count of records added in last 7 days
}

/**
 * Template for creating new training records with common patterns
 */
export interface TrainingRecordTemplate {
    id: string;
    name: string;
    description: string;
    promptTemplate: string;
    incorrectTemplate: CodeResponse;
    correctTemplate: CodeResponse;
    explanationTemplate: string;
    suggestedMetadata: Partial<TrainingRecordMetadata>;
}

/**
 * Default metadata field configurations
 * 
 * These essential fields (languages, frameworks, topics) are automatically 
 * ensured to be present in every installation and will be restored if 
 * accidentally removed from the configuration.
 */
export const DEFAULT_METADATA_FIELDS: MetadataFieldConfig[] = [
    {
        id: 'languages',
        label: 'Programming Languages',
        type: 'multiselect',
        required: false,
        defaultValue: [],
        options: ['javascript', 'typescript', 'python', 'csharp', 'java', 'html', 'css', 'sql'],
        description: 'Select all programming languages used in this example'
    },
    {
        id: 'frameworks',
        label: 'Frameworks/Technologies',
        type: 'tags',
        required: false,
        defaultValue: [],
        description: 'Frameworks, libraries, or technologies demonstrated (e.g., React, ASP.NET, Blazor)'
    },
    {
        id: 'topics',
        label: 'Topics',
        type: 'tags',
        required: false,
        defaultValue: [],
        description: 'Topic categories (e.g., authentication, data-access, error-handling)'
    }
];


/**
 * Utility functions for working with training records
 */
export namespace TrainingDataUtils {
    /**
     * Validates a training record for completeness and correctness
     */
    export function validateTrainingRecord(record: TrainingRecord): string[] {
        const errors: string[] = [];
        
        if (!record.name?.trim()) {
            errors.push('Name is required');
        }
        
        if (!record.prompt?.trim()) {
            errors.push('Prompt is required');
        }
        
        // All other fields are now optional, so no additional validation required
        
        return errors;
    }
    
    /**
     * Creates a new training record with default values
     */
    export function createEmptyTrainingRecord(): Omit<TrainingRecord, 'id' | 'timestamp'> {
        return {
            name: '',
            description: '',
            prompt: '',
            incorrect_response: { files: {} },
            explanation: '',
            correct_response: { files: {} },
            metadata: {}
        };
    }
    
    /**
     * Converts a training record to export format
     */
    export function toExportFormat(record: TrainingRecord, includeMetadata: boolean = true): TrainingDataExport {
        const exportData: TrainingDataExport = {
            prompt: record.prompt,
            incorrect_response: record.incorrect_response?.files || {},
            explanation: record.explanation || '',
            correct_response: record.correct_response?.files || {}
        };
        
        if (includeMetadata) {
            exportData.metadata = record.metadata;
        }
        
        return exportData;
    }
    
    /**
     * Generates statistics for a collection of training records
     */
    export function generateStats(records: TrainingRecord[]): TrainingDatasetStats {
        const stats: TrainingDatasetStats = {
            totalRecords: records.length,
            languageDistribution: {},
            topicDistribution: {},
            averageQuality: 0,
            recentlyAdded: 0
        };
        
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        
        records.forEach(record => {
            // Language distribution - check if languages field exists and is an array
            if (Array.isArray(record.metadata.languages)) {
                record.metadata.languages.forEach((lang: any) => {
                    if (typeof lang === 'string') {
                        stats.languageDistribution[lang] = (stats.languageDistribution[lang] || 0) + 1;
                    }
                });
            }
            
            // Topic distribution - check if topics field exists and is an array
            if (Array.isArray(record.metadata.topics)) {
                record.metadata.topics.forEach((topic: any) => {
                    if (typeof topic === 'string') {
                        stats.topicDistribution[topic] = (stats.topicDistribution[topic] || 0) + 1;
                    }
                });
            }
            
            // Recently added
            if (new Date(record.timestamp) >= oneWeekAgo) {
                stats.recentlyAdded++;
            }
        });
        
        // Set averageQuality to 0 since we removed quality field
        stats.averageQuality = 0;
        
        return stats;
    }
}