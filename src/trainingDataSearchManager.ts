/**
 * Training Data Search Manager
 * 
 * Unified search interface that coordinates between different search engines
 * and provides a clean API for searching training records.
 */

import * as vscode from 'vscode';
import { TrainingRecord } from './trainingDataModel';
import { TrainingDataManager } from './trainingDataManager';
import { 
    SearchEngine, 
    SearchResult, 
    SearchOptions, 
    SearchField, 
    ExactSearchEngine, 
    FuzzySearchEngine 
} from './searchEngine';

/**
 * Search mode configuration
 */
export type SearchMode = 'exact' | 'fuzzy';

/**
 * Search query with advanced options
 */
export interface SearchQuery {
    /** The search text */
    text: string;
    /** Search mode to use */
    mode?: SearchMode;
    /** Additional search options */
    options?: SearchOptions;
    /** Filter criteria */
    filters?: {
        languages?: string[];
        frameworks?: string[];
        topics?: string[];
        folders?: string[];
    };
}

/**
 * Search statistics and metadata
 */
export interface SearchStats {
    /** Total number of records searched */
    totalRecords: number;
    /** Number of results found */
    resultCount: number;
    /** Search execution time in milliseconds */
    executionTime: number;
    /** Search engine used */
    engine: string;
    /** Query that was executed */
    query: SearchQuery;
}

/**
 * Complete search response with results and metadata
 */
export interface SearchResponse {
    /** Search results */
    results: SearchResult[];
    /** Search statistics */
    stats: SearchStats;
    /** Any errors or warnings */
    errors?: string[];
}

/**
 * Main search manager that coordinates all search functionality
 */
export class TrainingDataSearchManager {
    private readonly exactEngine: ExactSearchEngine;
    private readonly fuzzyEngine: FuzzySearchEngine;
    private readonly searchEngines: Map<string, SearchEngine>;
    
    constructor(private readonly trainingDataManager: TrainingDataManager) {
        this.exactEngine = new ExactSearchEngine();
        this.fuzzyEngine = new FuzzySearchEngine();
        
        this.searchEngines = new Map<string, SearchEngine>();
        this.searchEngines.set('exact', this.exactEngine);
        this.searchEngines.set('fuzzy', this.fuzzyEngine);
    }
    
    /**
     * Register a new search engine
     */
    public registerSearchEngine(name: string, engine: SearchEngine): void {
        this.searchEngines.set(name, engine);
    }
    
    /**
     * Get list of available search engines
     */
    public getAvailableEngines(): { name: string; description: string }[] {
        return Array.from(this.searchEngines.entries()).map(([name, engine]) => ({
            name,
            description: engine.getDescription()
        }));
    }
    
    /**
     * Execute a search query
     */
    public async search(query: SearchQuery): Promise<SearchResponse> {
        const startTime = Date.now();
        const errors: string[] = [];
        
        try {
            // Get the search mode from configuration or query
            const searchMode = query.mode || this.getConfiguredSearchMode();
            
            // Get the search engine
            const engine = this.searchEngines.get(searchMode);
            if (!engine) {
                throw new Error(`Search engine '${searchMode}' not found`);
            }
            
            // Get all records or filtered subset
            let records = this.trainingDataManager.getTrainingRecords();
            
            // Apply filters if specified
            if (query.filters) {
                records = this.applyFilters(records, query.filters);
            }
            
            // Execute the search
            const results = engine.search(query.text, records, query.options);
            
            const executionTime = Date.now() - startTime;
            
            return {
                results,
                stats: {
                    totalRecords: records.length,
                    resultCount: results.length,
                    executionTime,
                    engine: searchMode,
                    query
                },
                errors: errors.length > 0 ? errors : undefined
            };
            
        } catch (error) {
            const executionTime = Date.now() - startTime;
            const errorMessage = error instanceof Error ? error.message : 'Unknown search error';
            
            return {
                results: [],
                stats: {
                    totalRecords: 0,
                    resultCount: 0,
                    executionTime,
                    engine: query.mode || 'unknown',
                    query
                },
                errors: [errorMessage]
            };
        }
    }
    
    /**
     * Quick search with sensible defaults
     */
    public async quickSearch(text: string, maxResults: number = 10): Promise<SearchResult[]> {
        const response = await this.search({
            text,
            options: { maxResults }
        });
        
        return response.results;
    }
    
    /**
     * Search for records similar to a given record
     */
    public async findSimilar(record: TrainingRecord, maxResults: number = 5): Promise<SearchResult[]> {
        // Use the record's name, description, and metadata values as search terms
        const searchTerms = [
            record.name,
            record.description || ''
        ];
        
        // Add all array metadata fields that contain strings
        Object.values(record.metadata).forEach(value => {
            if (Array.isArray(value)) {
                searchTerms.push(...value.filter(item => typeof item === 'string'));
            }
        });
        
        const searchText = searchTerms.filter(term => term.length > 0).join(' ');
        
        const response = await this.search({
            text: searchText,
            mode: 'fuzzy',
            options: { 
                maxResults: maxResults + 1, // Get one extra to exclude the original
                minScore: 0.3
            }
        });
        
        // Filter out the original record
        return response.results
            .filter(result => result.record.id !== record.id)
            .slice(0, maxResults);
    }
    
    /**
     * Search by specific field
     */
    public async searchByField(field: SearchField, text: string, maxResults: number = 20): Promise<SearchResult[]> {
        const response = await this.search({
            text,
            options: { 
                maxResults,
                fields: [field]
            }
        });
        
        return response.results;
    }
    
    /**
     * Get search suggestions based on partial input
     */
    public async getSuggestions(partialText: string, maxSuggestions: number = 5): Promise<string[]> {
        if (partialText.length < 2) {
            return [];
        }
        
        const response = await this.search({
            text: partialText,
            mode: 'fuzzy',
            options: {
                maxResults: maxSuggestions * 3, // Get more results to extract suggestions
                minScore: 0.2
            }
        });
        
        // Extract unique terms from the results
        const suggestions = new Set<string>();
        
        for (const result of response.results) {
            const record = result.record;
            
            // Add words from name
            this.extractWords(record.name, partialText).forEach(word => suggestions.add(word));
            
            // Add words from description
            if (record.description) {
                this.extractWords(record.description, partialText).forEach(word => suggestions.add(word));
            }
            
            // Add metadata fields that are string arrays
            Object.values(record.metadata).forEach(value => {
                if (Array.isArray(value)) {
                    value.forEach(term => {
                        if (typeof term === 'string' && term.toLowerCase().startsWith(partialText.toLowerCase())) {
                            suggestions.add(term);
                        }
                    });
                }
            });
            
            if (suggestions.size >= maxSuggestions) {
                break;
            }
        }
        
        return Array.from(suggestions).slice(0, maxSuggestions);
    }
    
    /**
     * Get search statistics for all records
     */
    public getSearchStats(): {
        totalRecords: number;
        languages: string[];
        frameworks: string[];
        topics: string[];
        folders: string[];
    } {
        const records = this.trainingDataManager.getTrainingRecords();
        const languages = new Set<string>();
        const frameworks = new Set<string>();
        const topics = new Set<string>();
        const folders = new Set<string>();
        
        for (const record of records) {
            if (record.metadata.languages) {
                record.metadata.languages.forEach((lang: string) => languages.add(lang));
            }
            if (record.metadata.frameworks) {
                record.metadata.frameworks.forEach((fw: string) => frameworks.add(fw));
            }
            if (record.metadata.topics) {
                record.metadata.topics.forEach((topic: string) => topics.add(topic));
            }
            if (record.folder) {
                folders.add(record.folder);
            }
        }
        
        return {
            totalRecords: records.length,
            languages: Array.from(languages).sort((a, b) => a.localeCompare(b)),
            frameworks: Array.from(frameworks).sort((a, b) => a.localeCompare(b)),
            topics: Array.from(topics).sort((a, b) => a.localeCompare(b)),
            folders: Array.from(folders).sort((a, b) => a.localeCompare(b))
        };
    }
    
    private getConfiguredSearchMode(): SearchMode {
        const config = vscode.workspace.getConfiguration('copilotLibrary.copilot.chatParticipant');
        return config.get('searchMode', 'exact') as SearchMode;
    }
    
    private applyFilters(records: TrainingRecord[], filters: NonNullable<SearchQuery['filters']>): TrainingRecord[] {
        return records.filter(record => {
            // Language filter
            if (filters.languages && filters.languages.length > 0) {
                if (!Array.isArray(record.metadata.languages) || 
                    !filters.languages.some(lang => record.metadata.languages.includes(lang))) {
                    return false;
                }
            }
            
            // Framework filter
            if (filters.frameworks && filters.frameworks.length > 0) {
                if (!Array.isArray(record.metadata.frameworks) || 
                    !filters.frameworks.some(fw => record.metadata.frameworks.includes(fw))) {
                    return false;
                }
            }
            
            // Topic filter
            if (filters.topics && filters.topics.length > 0) {
                if (!Array.isArray(record.metadata.topics) || 
                    !filters.topics.some(topic => record.metadata.topics.includes(topic))) {
                    return false;
                }
            }
            
            // Folder filter
            if (filters.folders && filters.folders.length > 0) {
                if (!record.folder || !filters.folders.includes(record.folder)) {
                    return false;
                }
            }
            
            return true;
        });
    }
    
    private extractWords(text: string, partialText: string): string[] {
        const words = text.toLowerCase().split(/\s+/);
        const partial = partialText.toLowerCase();
        
        return words.filter(word => 
            word.length > partial.length && 
            word.startsWith(partial)
        );
    }
}