/**
 * Search Engine Interface and Implementations
 * 
 * Provides comprehensive search capabilities for training records including
 * exact matching, fuzzy matching, and extensible search algorithms.
 */

import { TrainingRecord } from './trainingDataModel';

/**
 * Search result with relevance scoring
 */
export interface SearchResult {
    record: TrainingRecord;
    score: number; // 0-1, where 1 is perfect match
    matchedFields: string[]; // Which fields matched the search
    highlights?: { [field: string]: string }; // Highlighted text for UI
}

/**
 * Search options and configuration
 */
export interface SearchOptions {
    /** Maximum number of results to return */
    maxResults?: number;
    /** Minimum score threshold (0-1) */
    minScore?: number;
    /** Fields to search in */
    fields?: SearchField[];
    /** Case sensitive search */
    caseSensitive?: boolean;
    /** Include partial matches */
    partialMatch?: boolean;
}

/**
 * Searchable fields in training records
 */
export enum SearchField {
    NAME = 'name',
    DESCRIPTION = 'description',
    PROMPT = 'prompt',
    EXPLANATION = 'explanation',
    CORRECT_RESPONSE = 'correct_response',
    INCORRECT_RESPONSE = 'incorrect_response',
    METADATA = 'metadata',
    FOLDER = 'folder',
    ALL = 'all'
}

/**
 * Base interface for search engines
 */
export interface SearchEngine {
    /** Search for records matching the query */
    search(query: string, records: TrainingRecord[], options?: SearchOptions): SearchResult[];
    
    /** Get the name of this search engine */
    getName(): string;
    
    /** Get description of search capabilities */
    getDescription(): string;
}

/**
 * Abstract base class providing common search functionality
 */
export abstract class BaseSearchEngine implements SearchEngine {
    
    abstract getName(): string;
    abstract getDescription(): string;
    abstract search(query: string, records: TrainingRecord[], options?: SearchOptions): SearchResult[];
    
    /**
     * Search within configurable metadata fields
     */
    protected searchInMetadata(
        fieldName: string, 
        metadata: any, 
        searchInField: (fieldName: string, fieldValue: string | string[] | undefined) => boolean | void
    ): void {
        if (!metadata || typeof metadata !== 'object') {
            return;
        }
        
        // Search in all metadata fields dynamically
        for (const [key, value] of Object.entries(metadata)) {
            if (value !== null && value !== undefined) {
                // Handle different field types based on the configurable metadata system
                if (typeof value === 'string') {
                    // Text field type
                    searchInField(`${fieldName}.${key}`, value);
                } else if (Array.isArray(value)) {
                    // Array-based field types (multiselect, tags, etc.)
                    // Filter to only include string values
                    const stringValues = value.filter(item => typeof item === 'string');
                    if (stringValues.length > 0) {
                        searchInField(`${fieldName}.${key}`, stringValues);
                    }
                } else if (typeof value === 'number') {
                    // Number field type - convert to string for searching
                    searchInField(`${fieldName}.${key}`, value.toString());
                } else if (typeof value === 'boolean') {
                    // Boolean field type - convert to string for searching
                    searchInField(`${fieldName}.${key}`, value.toString());
                } else if (typeof value === 'object' && value !== null) {
                    // Handle nested objects (like select field with label/value)
                    const obj = value as Record<string, any>;
                    if (obj.label && typeof obj.label === 'string') {
                        searchInField(`${fieldName}.${key}.label`, obj.label);
                    }
                    if (obj.value && typeof obj.value === 'string') {
                        searchInField(`${fieldName}.${key}.value`, obj.value);
                    }
                    // For other object properties, recursively search
                    for (const [nestedKey, nestedValue] of Object.entries(obj)) {
                        if (typeof nestedValue === 'string') {
                            searchInField(`${fieldName}.${key}.${nestedKey}`, nestedValue);
                        }
                    }
                }
            }
        }
    }
    
    /**
     * Escape special regex characters
     */
    protected escapeRegex(str: string): string {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
}

/**
 * Exact string matching search engine
 */
export class ExactSearchEngine extends BaseSearchEngine {
    
    getName(): string {
        return 'exact';
    }
    
    getDescription(): string {
        return 'Exact string matching with optional case sensitivity';
    }
    
    search(query: string, records: TrainingRecord[], options: SearchOptions = {}): SearchResult[] {
        const {
            maxResults = 50,
            minScore = 0.1,
            fields = [SearchField.ALL],
            caseSensitive = false,
            partialMatch = true
        } = options;
        
        const searchQuery = caseSensitive ? query : query.toLowerCase();
        const results: SearchResult[] = [];
        
        for (const record of records) {
            const result = this.searchRecord(record, searchQuery, fields, caseSensitive, partialMatch);
            if (result && result.score >= minScore) {
                results.push(result);
            }
        }
        
        // Sort by score (highest first)
        results.sort((a, b) => b.score - a.score);
        
        return results.slice(0, maxResults);
    }
    
    private searchRecord(
        record: TrainingRecord, 
        query: string, 
        fields: SearchField[], 
        caseSensitive: boolean,
        partialMatch: boolean
    ): SearchResult | null {
        const matchedFields: string[] = [];
        const highlights: { [field: string]: string } = {};
        let totalScore = 0;
        let matchCount = 0;
        
        const searchInField = (fieldName: string, fieldValue: string | string[] | undefined): boolean => {
            if (!fieldValue) {
                return false;
            }
            
            const searchText = Array.isArray(fieldValue) ? fieldValue.join(' ') : fieldValue;
            const normalizedText = caseSensitive ? searchText : searchText.toLowerCase();
            
            let found = false;
            if (partialMatch) {
                found = normalizedText.includes(query);
            } else {
                found = normalizedText === query;
            }
            
            if (found) {
                matchedFields.push(fieldName);
                matchCount++;
                
                // Calculate score based on match quality
                if (normalizedText === query) {
                    totalScore += 1.0; // Perfect match
                } else if (normalizedText.startsWith(query)) {
                    totalScore += 0.8; // Starts with query
                } else if (normalizedText.endsWith(query)) {
                    totalScore += 0.6; // Ends with query
                } else {
                    totalScore += 0.4; // Contains query
                }
                
                // Create highlight for UI
                highlights[fieldName] = this.highlightMatch(searchText, query, caseSensitive);
            }
            
            return found;
        };
        
        const searchInCodeResponse = (fieldName: string, response: any): boolean => {
            if (!response) {
                return false;
            }
            
            let found = false;
            if (response.files) {
                // Search in all files
                const allContent = Object.values(response.files).join(' ');
                found = searchInField(fieldName, allContent);
            }
            
            if (!found && response.context) {
                found = searchInField(fieldName + '_context', response.context);
            }
            
            return found;
        };
        
        // Search in specified fields
        const shouldSearchAll = fields.includes(SearchField.ALL);
        
        if (shouldSearchAll || fields.includes(SearchField.NAME)) {
            searchInField('name', record.name);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.DESCRIPTION)) {
            searchInField('description', record.description);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.PROMPT)) {
            searchInField('prompt', record.prompt);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.EXPLANATION)) {
            searchInField('explanation', record.explanation);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.CORRECT_RESPONSE)) {
            searchInCodeResponse('correct_response', record.correct_response);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.INCORRECT_RESPONSE)) {
            searchInCodeResponse('incorrect_response', record.incorrect_response);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.METADATA)) {
            this.searchInMetadata('metadata', record.metadata, searchInField);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.FOLDER)) {
            searchInField('folder', record.folder);
        }
        
        if (matchCount === 0) {
            return null;
        }
        
        // Calculate final score
        const averageScore = totalScore / matchCount;
        
        return {
            record,
            score: averageScore,
            matchedFields,
            highlights
        };
    }
    
    private highlightMatch(text: string, query: string, caseSensitive: boolean): string {
        const flags = caseSensitive ? 'g' : 'gi';
        const regex = new RegExp(`(${this.escapeRegex(query)})`, flags);
        return text.replace(regex, '<mark>$1</mark>');
    }
}

/**
 * Fuzzy matching search engine using Levenshtein distance
 */
export class FuzzySearchEngine extends BaseSearchEngine {
    
    getName(): string {
        return 'fuzzy';
    }
    
    getDescription(): string {
        return 'Fuzzy string matching using Levenshtein distance for approximate matches';
    }
    
    search(query: string, records: TrainingRecord[], options: SearchOptions = {}): SearchResult[] {
        const {
            maxResults = 50,
            minScore = 0.3,
            fields = [SearchField.ALL],
            caseSensitive = false
        } = options;
        
        const searchQuery = caseSensitive ? query : query.toLowerCase();
        const results: SearchResult[] = [];
        
        for (const record of records) {
            const result = this.searchRecord(record, searchQuery, fields, caseSensitive);
            if (result && result.score >= minScore) {
                results.push(result);
            }
        }
        
        // Sort by score (highest first)
        results.sort((a, b) => b.score - a.score);
        
        return results.slice(0, maxResults);
    }
    
    private searchRecord(
        record: TrainingRecord, 
        query: string, 
        fields: SearchField[], 
        caseSensitive: boolean
    ): SearchResult | null {
        const matchedFields: string[] = [];
        const highlights: { [field: string]: string } = {};
        let bestScore = 0;
        let totalScore = 0;
        let matchCount = 0;
        
        const searchInField = (fieldName: string, fieldValue: string | string[] | undefined): void => {
            if (!fieldValue) {
                return;
            }
            
            const searchText = Array.isArray(fieldValue) ? fieldValue.join(' ') : fieldValue;
            const normalizedText = caseSensitive ? searchText : searchText.toLowerCase();
            
            // Split into words for better fuzzy matching
            const words = normalizedText.split(/\s+/);
            let fieldBestScore = 0;
            let bestMatch = '';
            
            // Check fuzzy match against each word
            for (const word of words) {
                const similarity = this.calculateSimilarity(query, word);
                if (similarity > fieldBestScore) {
                    fieldBestScore = similarity;
                    bestMatch = word;
                }
            }
            
            // Also check against the full text
            const fullTextSimilarity = this.calculateSimilarity(query, normalizedText);
            if (fullTextSimilarity > fieldBestScore) {
                fieldBestScore = fullTextSimilarity;
                bestMatch = normalizedText;
            }
            
            if (fieldBestScore > 0.3) { // Minimum threshold for fuzzy match
                matchedFields.push(fieldName);
                totalScore += fieldBestScore;
                matchCount++;
                
                if (fieldBestScore > bestScore) {
                    bestScore = fieldBestScore;
                }
                
                // Create highlight
                highlights[fieldName] = this.highlightFuzzyMatch(searchText, bestMatch, query);
            }
        };
        
        const searchInCodeResponse = (fieldName: string, response: any): void => {
            if (!response) {
                return;
            }
            
            if (response.files) {
                // Search in all files
                const allContent = Object.values(response.files).join(' ');
                searchInField(fieldName, allContent);
            }
            
            if (response.context) {
                searchInField(fieldName + '_context', response.context);
            }
        };
        
        // Search in specified fields
        const shouldSearchAll = fields.includes(SearchField.ALL);
        
        if (shouldSearchAll || fields.includes(SearchField.NAME)) {
            searchInField('name', record.name);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.DESCRIPTION)) {
            searchInField('description', record.description);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.PROMPT)) {
            searchInField('prompt', record.prompt);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.EXPLANATION)) {
            searchInField('explanation', record.explanation);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.CORRECT_RESPONSE)) {
            searchInCodeResponse('correct_response', record.correct_response);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.INCORRECT_RESPONSE)) {
            searchInCodeResponse('incorrect_response', record.incorrect_response);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.METADATA)) {
            this.searchInMetadata('metadata', record.metadata, searchInField);
        }
        
        if (shouldSearchAll || fields.includes(SearchField.FOLDER)) {
            searchInField('folder', record.folder);
        }
        
        if (matchCount === 0) {
            return null;
        }
        
        // Use the best score rather than average for fuzzy matching
        const finalScore = bestScore;
        
        return {
            record,
            score: finalScore,
            matchedFields,
            highlights
        };
    }
    
    /**
     * Calculate similarity between two strings using normalized Levenshtein distance
     */
    private calculateSimilarity(str1: string, str2: string): number {
        const distance = this.levenshteinDistance(str1, str2);
        const maxLength = Math.max(str1.length, str2.length);
        
        if (maxLength === 0) {
            return 1; // Both strings are empty
        }
        
        return 1 - (distance / maxLength);
    }
    
    /**
     * Calculate Levenshtein distance between two strings
     */
    private levenshteinDistance(str1: string, str2: string): number {
        const matrix = Array(str2.length + 1).fill(null).map(() => Array(str1.length + 1).fill(null));
        
        for (let i = 0; i <= str1.length; i++) {
            matrix[0][i] = i;
        }
        
        for (let j = 0; j <= str2.length; j++) {
            matrix[j][0] = j;
        }
        
        for (let j = 1; j <= str2.length; j++) {
            for (let i = 1; i <= str1.length; i++) {
                const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
                matrix[j][i] = Math.min(
                    matrix[j][i - 1] + 1, // deletion
                    matrix[j - 1][i] + 1, // insertion
                    matrix[j - 1][i - 1] + indicator // substitution
                );
            }
        }
        
        return matrix[str2.length][str1.length];
    }
    
    private highlightFuzzyMatch(text: string, bestMatch: string, query: string): string {
        // For fuzzy matches, highlight the best matching word/phrase
        const regex = new RegExp(`(${this.escapeRegex(bestMatch)})`, 'gi');
        return text.replace(regex, '<mark>$1</mark>');
    }
}