/**
 * Copilot Library Chat Participant Provider
 * 
 * Implements GitHub Copilot Chat integration to search and utilize training data
 * as context for AI-assisted coding conversations.
 */

import * as vscode from 'vscode';
import { TrainingDataManager } from './trainingDataManager';
import { TrainingDataSearchManager, SearchQuery, SearchResponse } from './trainingDataSearchManager';
import { SearchResult, SearchField } from './searchEngine';

export interface CopilotChatConfig {
    enabled: boolean;
    maxResults: number;
    searchMode: 'exact' | 'fuzzy';
    includeMetadata: boolean;
}

/**
 * Chat participant that integrates training data with GitHub Copilot Chat
 */
export class CopilotChatParticipantProvider {
    private participant: vscode.ChatParticipant | undefined;
    private config: CopilotChatConfig;

    constructor(
        private readonly trainingDataManager: TrainingDataManager,
        private readonly searchManager: TrainingDataSearchManager
    ) {
        this.config = this.loadConfiguration();
        this.initializeParticipant();
    }

    /**
     * Load configuration from VS Code settings
     */
    private loadConfiguration(): CopilotChatConfig {
        const configuration = vscode.workspace.getConfiguration('copilotLibrary.copilot.chatParticipant');
        
        return {
            enabled: configuration.get<boolean>('enabled', true),
            maxResults: configuration.get<number>('maxResults', 5),
            searchMode: configuration.get<'exact' | 'fuzzy'>('searchMode', 'exact'),
            includeMetadata: configuration.get<boolean>('includeMetadata', true)
        };
    }

    /**
     * Initialize the chat participant if enabled
     */
    private initializeParticipant(): void {
        if (!this.config.enabled) {
            return;
        }

        try {
            // Check if vscode.chat is available
            if (!vscode.chat) {
                return;
            }

            this.participant = vscode.chat.createChatParticipant(
                'copilot-library',
                this.handleChatRequest.bind(this)
            );

            // Set participant properties
            this.participant.iconPath = new vscode.ThemeIcon('database');
            this.participant.followupProvider = {
                provideFollowups: this.provideFollowups.bind(this)
            };
            
        } catch (error) {
            // Don't show error message to user - this is expected if Copilot isn't installed
            console.debug('[CopilotChatParticipant] Chat participant not available:', error);
        }
    }

    /**
     * Handle chat requests from users
     */
    private async handleChatRequest(
        request: vscode.ChatRequest,
        context: vscode.ChatContext,
        stream: vscode.ChatResponseStream,
        token: vscode.CancellationToken
    ): Promise<void> {
        try {
            // Check if the request was cancelled
            if (token.isCancellationRequested) {
                return;
            }

            // Parse the user's query
            const query = this.parseUserQuery(request.prompt);
            
            // Show progress indicator
            stream.progress('Searching training data...');

            // Search training records
            const searchResponse = await this.searchTrainingData(query);

            // Check for cancellation again
            if (token.isCancellationRequested) {
                return;
            }

            // Format and stream the response
            await this.streamSearchResults(stream, query, searchResponse);

        } catch (error) {
            console.error('[CopilotChatParticipant] Search failed:', error);
            stream.markdown('❌ **Error**: Failed to search training data. Please try again.');
        }
    }

    /**
     * Parse user query to extract search parameters
     */
    private parseUserQuery(prompt: string): SearchQuery & { isPathQuery?: boolean; recordPath?: string } {
        // Check for path query first - using // syntax
        const pathRegex = /^\/\/(.+)$/;
        const pathMatch = pathRegex.exec(prompt);
        if (pathMatch) {
            return {
                text: '',
                mode: 'exact',
                options: { maxResults: 1 },
                isPathQuery: true,
                recordPath: pathMatch[1]
            };
        }

        // Extract potential filters from the prompt
        const languageRegex = /\b(?:language|lang):\s*(\w+)/i;
        const frameworkRegex = /\b(?:framework|tech):\s*([^\s,]+)/i;
        const topicRegex = /\b(?:topic|tag):\s*([^\s,]+)/i;
        const folderRegex = /\b(?:folder|dir):\s*([^\s,]+)/i;
        
        const languageMatch = languageRegex.exec(prompt);
        const frameworkMatch = frameworkRegex.exec(prompt);
        const topicMatch = topicRegex.exec(prompt);
        const folderMatch = folderRegex.exec(prompt);

        // Clean the prompt by removing filter syntax
        const cleanPrompt = prompt
            .replace(/\b(?:language|lang|framework|tech|topic|tag|folder|dir):\s*[^\s,]+/gi, '')
            .trim();

        const query: SearchQuery = {
            text: cleanPrompt,
            mode: this.config.searchMode,
            options: {
                maxResults: this.config.maxResults,
                fields: [SearchField.ALL]
            }
        };

        // Add filters if found
        const filters: any = {};
        if (languageMatch) { filters.languages = [languageMatch[1]]; }
        if (frameworkMatch) { filters.frameworks = [frameworkMatch[1]]; }
        if (topicMatch) { filters.topics = [topicMatch[1]]; }
        if (folderMatch) { filters.folders = [folderMatch[1]]; }

        if (Object.keys(filters).length > 0) {
            query.filters = filters;
        }

        return query;
    }

    /**
     * Search training data using the search manager
     */
    private async searchTrainingData(query: SearchQuery & { isPathQuery?: boolean; recordPath?: string }): Promise<SearchResponse> {
        if (query.isPathQuery && query.recordPath) {
            return this.findRecordByPath(query.recordPath);
        }
        return this.searchManager.search(query);
    }

    /**
     * Find a specific record by its path (folder/recordName)
     */
    private async findRecordByPath(recordPath: string): Promise<SearchResponse> {
        const startTime = Date.now();
        
        try {
            // Parse the path to extract folder and record name
            const pathParts = recordPath.split('/');
            const recordName = pathParts.pop(); // Last part is the record name
            const folderPath = pathParts.length > 0 ? pathParts.join('/') : undefined;
            
            if (!recordName) {
                throw new Error('Invalid path: missing record name');
            }
            
            // Get all records
            const allRecords = this.trainingDataManager.getTrainingRecords();
            
            // Find records that match the path
            const matchingRecords = allRecords.filter(record => {
                // Match record name (case-insensitive)
                const nameMatches = record.name.toLowerCase() === recordName.toLowerCase();
                
                // Match folder if specified
                const folderMatches = folderPath === undefined || 
                    (record.folder && record.folder.toLowerCase() === folderPath.toLowerCase());
                
                return nameMatches && folderMatches;
            });
            
            const executionTime = Date.now() - startTime;
            
            if (matchingRecords.length === 0) {
                return {
                    results: [],
                    stats: {
                        totalRecords: allRecords.length,
                        resultCount: 0,
                        executionTime,
                        engine: 'path-lookup',
                        query: { text: recordPath, mode: 'exact' }
                    },
                    errors: [`No record found at path: ${recordPath}`]
                };
            }
            
            // Convert to SearchResult format
            const results = matchingRecords.map(record => ({
                record,
                score: 1.0, // Perfect match for path lookup
                matchedFields: ['path'],
                highlights: { path: recordPath }
            }));
            
            return {
                results,
                stats: {
                    totalRecords: allRecords.length,
                    resultCount: results.length,
                    executionTime,
                    engine: 'path-lookup',
                    query: { text: recordPath, mode: 'exact' }
                }
            };
            
        } catch (error) {
            const executionTime = Date.now() - startTime;
            const errorMessage = error instanceof Error ? error.message : 'Unknown path lookup error';
            
            return {
                results: [],
                stats: {
                    totalRecords: 0,
                    resultCount: 0,
                    executionTime,
                    engine: 'path-lookup',
                    query: { text: recordPath, mode: 'exact' }
                },
                errors: [errorMessage]
            };
        }
    }

    /**
     * Stream formatted search results to the chat
     */
    private async streamSearchResults(
        stream: vscode.ChatResponseStream,
        query: SearchQuery & { isPathQuery?: boolean; recordPath?: string },
        searchResponse: SearchResponse
    ): Promise<void> {
        const { results, stats } = searchResponse;

        if (results.length === 0) {
            if (query.isPathQuery) {
                stream.markdown(`🔍 **Record not found** at path \`${query.recordPath}\`\n\n`);
                stream.markdown('**Suggestions:**\n');
                stream.markdown('- Check the spelling of the folder and record name\n');
                stream.markdown('- Use forward slashes (/) to separate folder paths\n');
                stream.markdown('- Try searching without the path: `@copilot-library recordName`\n');
                stream.markdown('- List all records to find the correct path\n');
            } else {
                stream.markdown(`🔍 **No training data found** for "${query.text}"\n\n`);
                stream.markdown('Try:\n');
                stream.markdown('- Using different keywords\n');
                stream.markdown('- Adding filters like `language:javascript` or `topic:authentication`\n');
                stream.markdown('- Using fuzzy search mode\n');
                stream.markdown('- Using path lookup: `//folder/recordName`\n');
            }
            return;
        }

        // Special formatting for path queries (single record)
        if (query.isPathQuery) {
            stream.markdown(`📁 **Record found at path** \`${query.recordPath}\`\n\n`);
            if (results.length > 1) {
                stream.markdown(`*Found ${results.length} records with this name. Showing all matches:*\n\n`);
            }
        } else {
            // Header with search summary for regular queries
            stream.markdown(`📚 **Found ${results.length} relevant training record${results.length === 1 ? '' : 's'}** (searched ${stats.totalRecords} records in ${stats.executionTime}ms)\n\n`);
        }

        // Display each result
        for (let i = 0; i < results.length; i++) {
            const result = results[i];
            if (query.isPathQuery) {
                await this.streamTrainingRecordForPathQuery(stream, result);
            } else {
                await this.streamTrainingRecordForSearch(stream, result, i + 1);
            }
        }

        // Add usage suggestions
        // stream.markdown('\n---\n\n');
        // if (query.isPathQuery) {
        //     stream.markdown('💡 **Working with this record:**\n');
        //     stream.markdown('- Ask me to explain this specific pattern\n');
        //     stream.markdown('- Request variations or improvements to this code\n');
        //     stream.markdown('- Ask about best practices shown in this example\n');
        //     stream.markdown('- Use this as context for generating similar code\n');
        // } else {
        //     stream.markdown('💡 **How to use this context:**\n');
        //     stream.markdown('- Ask me to explain any of these patterns\n');
        //     stream.markdown('- Request code generation based on these examples\n');
        //     stream.markdown('- Ask for variations or improvements\n');
        //     stream.markdown('- Inquire about best practices shown in the examples\n');
        //     stream.markdown('- Access specific records using `//folder/recordName`\n');
        // }
    }



    /**
     * Stream a training record for path queries
     */
    private async streamTrainingRecordForPathQuery(
        stream: vscode.ChatResponseStream,
        result: SearchResult
    ): Promise<void> {
        await this.streamPathQueryRecord(stream, result);
    }

    /**
     * Stream a training record for search results  
     */
    private async streamTrainingRecordForSearch(
        stream: vscode.ChatResponseStream,
        result: SearchResult,
        index: number
    ): Promise<void> {
        await this.streamSearchResultRecord(stream, result, index);
    }

    /**
     * Stream a training record for path query results
     */
    private async streamPathQueryRecord(
        stream: vscode.ChatResponseStream,
        result: SearchResult
    ): Promise<void> {
        const record = result.record;
        
        this.streamPathQueryHeader(stream, record);
        this.streamRecordBasicInfo(stream, record);
        this.streamRecordCodeExamples(stream, record);
        // No footer separator for path queries
    }

    /**
     * Stream a training record for search results
     */
    private async streamSearchResultRecord(
        stream: vscode.ChatResponseStream,
        result: SearchResult,
        index: number
    ): Promise<void> {
        const record = result.record;
        
        this.streamSearchResultHeader(stream, record, index);
        this.streamRecordBasicInfo(stream, record);
        this.streamRecordCodeExamples(stream, record);
        this.streamSearchResultFooter(stream, result);
    }



    /**
     * Stream header for path query results with detailed path information
     */
    private streamPathQueryHeader(stream: vscode.ChatResponseStream, record: any): void {
        const fullPath = record.folder ? `${record.folder}/${record.name}` : record.name;
        stream.markdown(`## 📋 ${record.name}\n`);
        stream.markdown(`**Full Path:** \`${fullPath}\`\n\n`);
        
        if (record.folder) {
            stream.markdown(`**Folder:** ${record.folder}\n\n`);
        }
    }

    /**
     * Stream header for search results with indexed title
     */
    private streamSearchResultHeader(stream: vscode.ChatResponseStream, record: any, index: number): void {
        stream.markdown(`### ${index}. ${record.name || 'Untitled Record'}\n\n`);
    }

    /**
     * Stream basic record information (description, metadata, prompt)
     */
    private streamRecordBasicInfo(stream: vscode.ChatResponseStream, record: any): void {
        if (record.description) {
            stream.markdown(`**Description:** ${record.description}\n\n`);
        }

        if (this.config.includeMetadata && record.metadata) {
            const metadata = this.formatMetadata(record.metadata);
            if (metadata) {
                stream.markdown(`**Context:** ${metadata}\n\n`);
            }
        }

        if (record.prompt) {
            stream.markdown(`**Prompt:**\n\`\`\`\n${record.prompt}\n\`\`\`\n\n`);
        }
    }

    /**
     * Stream code examples and explanations
     */
    private streamRecordCodeExamples(stream: vscode.ChatResponseStream, record: any): void {
        if (record.correct_response?.files) {
            const language = this.detectLanguageFromMetadata(record.metadata) || 'text';
            const fileNames = Object.keys(record.correct_response.files);
            
            this.streamCodeFiles(stream, record.correct_response.files, fileNames, language);
            
            if (record.correct_response.context) {
                stream.markdown(`**Code Context:** ${record.correct_response.context}\n\n`);
            }
        }

        if (record.explanation) {
            stream.markdown(`**Explanation:** ${record.explanation}\n\n`);
        }
    }

    /**
     * Stream code files based on whether there's one file or multiple files
     */
    private streamCodeFiles(
        stream: vscode.ChatResponseStream,
        files: Record<string, string>,
        fileNames: string[],
        defaultLanguage: string
    ): void {
        if (fileNames.length === 1) {
            const fileName = fileNames[0];
            const content = files[fileName];
            stream.markdown(`**Code Example** (\`${fileName}\`):\n\`\`\`${defaultLanguage}\n${content}\n\`\`\`\n\n`);
        } else if (fileNames.length > 1) {
            stream.markdown(`**Code Examples** (${fileNames.length} files):\n\n`);
            for (const fileName of fileNames) {
                const content = files[fileName];
                const fileLanguage = this.detectLanguageFromFileName(fileName) || defaultLanguage;
                stream.markdown(`**${fileName}:**\n\`\`\`${fileLanguage}\n${content}\n\`\`\`\n\n`);
            }
        }
    }

    /**
     * Stream footer for search result records with relevance score and separator
     */
    private streamSearchResultFooter(
        stream: vscode.ChatResponseStream,
        result: SearchResult
    ): void {
        if (result.score < 1) {
            stream.markdown(`*Relevance: ${Math.round(result.score * 100)}%*\n\n`);
        }
        stream.markdown('---\n\n');
    }

    /**
     * Format metadata for display
     */
    private formatMetadata(metadata: any): string {
        if (!metadata || typeof metadata !== 'object') {
            return '';
        }

        const parts: string[] = [];
        
        // Common metadata fields
        if (metadata.languages && Array.isArray(metadata.languages)) {
            parts.push(`Languages: ${metadata.languages.join(', ')}`);
        }
        
        if (metadata.frameworks && Array.isArray(metadata.frameworks)) {
            parts.push(`Frameworks: ${metadata.frameworks.join(', ')}`);
        }
        
        if (metadata.topics && Array.isArray(metadata.topics)) {
            parts.push(`Topics: ${metadata.topics.join(', ')}`);
        }

        if (metadata.difficulty) {
            parts.push(`Difficulty: ${metadata.difficulty}`);
        }

        return parts.join(' | ');
    }

    /**
     * Detect programming language from metadata
     */
    private detectLanguageFromMetadata(metadata: any): string | undefined {
        if (!metadata) { return undefined; }
        
        if (metadata.languages && Array.isArray(metadata.languages) && metadata.languages.length > 0) {
            // Map common language names to syntax highlighting identifiers
            const languageMap: { [key: string]: string } = {
                'javascript': 'javascript',
                'js': 'javascript',
                'typescript': 'typescript',
                'ts': 'typescript',
                'python': 'python',
                'py': 'python',
                'java': 'java',
                'csharp': 'csharp',
                'c#': 'csharp',
                'cpp': 'cpp',
                'c++': 'cpp',
                'go': 'go',
                'rust': 'rust',
                'php': 'php',
                'ruby': 'ruby',
                'swift': 'swift',
                'kotlin': 'kotlin',
                'html': 'html',
                'css': 'css',
                'sql': 'sql',
                'bash': 'bash',
                'shell': 'bash',
                'json': 'json',
                'yaml': 'yaml',
                'xml': 'xml'
            };
            
            const language = metadata.languages[0].toLowerCase();
            return languageMap[language] || language;
        }
        
        return undefined;
    }

    /**
     * Detect programming language from file name
     */
    private detectLanguageFromFileName(fileName: string): string | undefined {
        const extension = fileName.split('.').pop()?.toLowerCase();
        
        const extensionMap: { [key: string]: string } = {
            'js': 'javascript',
            'jsx': 'javascript',
            'ts': 'typescript',
            'tsx': 'typescript',
            'py': 'python',
            'java': 'java',
            'cs': 'csharp',
            'cpp': 'cpp',
            'cc': 'cpp',
            'cxx': 'cpp',
            'c': 'c',
            'h': 'c',
            'hpp': 'cpp',
            'go': 'go',
            'rs': 'rust',
            'php': 'php',
            'rb': 'ruby',
            'swift': 'swift',
            'kt': 'kotlin',
            'html': 'html',
            'htm': 'html',
            'css': 'css',
            'scss': 'scss',
            'sass': 'sass',
            'less': 'less',
            'sql': 'sql',
            'sh': 'bash',
            'bash': 'bash',
            'zsh': 'bash',
            'fish': 'bash',
            'json': 'json',
            'yaml': 'yaml',
            'yml': 'yaml',
            'xml': 'xml',
            'md': 'markdown',
            'dockerfile': 'dockerfile',
            'vue': 'vue',
            'svelte': 'svelte',
            'razor': 'razor'
        };
        
        return extension ? extensionMap[extension] : undefined;
    }

    /**
     * Provide follow-up suggestions for the chat
     */
    private async provideFollowups(
        result: vscode.ChatResult,
        context: vscode.ChatContext,
        token: vscode.CancellationToken
    ): Promise<vscode.ChatFollowup[]> {
        const followups: vscode.ChatFollowup[] = [];

        // Generic follow-ups
        followups.push(
            {
                prompt: 'Explain the patterns shown in these examples',
                label: '🔍 Explain patterns',
                command: 'explain'
            },
            {
                prompt: 'Generate similar code based on these examples',
                label: '⚡ Generate similar code',
                command: 'generate'
            },
            {
                prompt: 'Show best practices from these examples',
                label: '✨ Best practices',
                command: 'best-practices'
            }
        );

        return followups;
    }

    /**
     * Update configuration and reinitialize if needed
     */
    public updateConfiguration(): void {
        const newConfig = this.loadConfiguration();
        const wasEnabled = this.config.enabled;
        this.config = newConfig;

        // Handle enable/disable state changes
        if (!wasEnabled && newConfig.enabled) {
            this.initializeParticipant();
        } else if (wasEnabled && !newConfig.enabled) {
            this.dispose();
        }
    }

    /**
     * Get current configuration
     */
    public getConfiguration(): CopilotChatConfig {
        return { ...this.config };
    }

    /**
     * Check if chat participant is enabled and registered
     */
    public isEnabled(): boolean {
        return this.config.enabled && this.participant !== undefined;
    }

    /**
     * Dispose of the chat participant
     */
    public dispose(): void {
        if (this.participant) {
            this.participant.dispose();
            this.participant = undefined;
        }
    }
}