/**
 * Enhanced Commands for Copilot Integration
 * 
 * Provides context menu commands and toolbar buttons that allow users to quickly
 * send training records to GitHub Copilot Chat with pre-formatted prompts.
 * 
 * Features:
 * - Send individual training records to Copilot Chat
 * - Send multiple records in bulk operations
 * - Pre-formatted prompt templates for different use cases
 * - Integration with tree view context menus and toolbar buttons
 */

import * as vscode from 'vscode';
import { TrainingRecord, TrainingDataManager } from './trainingDataManager';
import { TrainingRecordTreeItem } from './snippetTreeProvider';

/**
 * Template types for different Copilot interaction scenarios
 */
export enum PromptTemplate {
    SEND_TO_CHAT = 'sendToChat',
    EXPLAIN_PATTERN = 'explainPattern', 
    IMPLEMENT_THIS = 'implementThis'
}

/**
 * Interface for prompt generation options
 */
export interface PromptOptions {
    template: PromptTemplate;
    record: TrainingRecord;
    additionalContext?: string;
}

/**
 * Manager class for handling enhanced Copilot commands
 */
export class CopilotEnhancedCommandsManager {
    constructor(private readonly trainingDataManager: TrainingDataManager) {}

    /**
     * Registers all enhanced commands with VS Code
     */
    public registerCommands(context: vscode.ExtensionContext): void {
        // Single record commands
        const sendToChatCommand = vscode.commands.registerCommand(
            'copilot-library.sendToCopilotChat',
            this.sendToCopilotChat.bind(this)
        );

        const explainPatternCommand = vscode.commands.registerCommand(
            'copilot-library.askCopilotToExplain',
            this.askCopilotToExplain.bind(this)
        );

        const implementThisCommand = vscode.commands.registerCommand(
            'copilot-library.implementThis',
            this.implementThis.bind(this)
        );

        // Register disposables
        context.subscriptions.push(
            sendToChatCommand,
            explainPatternCommand,
            implementThisCommand
        );
    }

    /**
     * Send a single training record to Copilot Chat without triggering response
     */
    private async sendToCopilotChat(item: TrainingRecordTreeItem): Promise<void> {
        if (!item?.record) {
            vscode.window.showErrorMessage('Please select a training record first.');
            return;
        }

        const prompt = this.generatePrompt({
            template: PromptTemplate.SEND_TO_CHAT,
            record: item.record
        });

        await this.sendPromptToCopilotChatWithoutResponse(prompt);
    }

    /**
     * Ask Copilot to explain patterns from the training record (with automatic response)
     */
    private async askCopilotToExplain(item: TrainingRecordTreeItem): Promise<void> {
        if (!item?.record) {
            vscode.window.showErrorMessage('Please select a training record first.');
            return;
        }

        const prompt = this.generatePrompt({
            template: PromptTemplate.EXPLAIN_PATTERN,
            record: item.record
        });

        await this.sendPromptToCopilotChatWithResponse(prompt);
    }

    /**
     * Ask Copilot to implement this feature in the current project
     */
    private async implementThis(item: TrainingRecordTreeItem): Promise<void> {
        if (!item?.record) {
            vscode.window.showErrorMessage('Please select a training record first.');
            return;
        }

        const prompt = this.generatePrompt({
            template: PromptTemplate.IMPLEMENT_THIS,
            record: item.record
        });

        await this.sendPromptToCopilotChatWithResponse(prompt);
    }



    /**
     * Generate formatted prompt based on template and options
     */
    private generatePrompt(options: PromptOptions): string {
        const { template, record } = options;

        switch (template) {
            case PromptTemplate.SEND_TO_CHAT:
                return this.buildBasicPrompt(record);

            case PromptTemplate.EXPLAIN_PATTERN:
                return this.buildExplainPrompt(record);

            case PromptTemplate.IMPLEMENT_THIS:
                return this.buildImplementThisPrompt(record);

            default:
                return this.buildBasicPrompt(record);
        }
    }

    /**
     * Build basic prompt with training record context
     */
    private buildBasicPrompt(record: TrainingRecord): string {
        const metadata = this.formatMetadata(record);
        const codeExamples = this.formatCodeExamples(record);

        return `
**${record.name}**
${record.description ? `Description: ${record.description}` : ''}

${metadata}

**Prompt/Question:**
${record.prompt}

${codeExamples}
`;
    }

    /**
     * Build prompt asking Copilot to explain patterns
     */
    private buildExplainPrompt(record: TrainingRecord): string {
        const metadata = this.formatMetadata(record);
        const codeExamples = this.formatCodeExamples(record);

        return `Please analyze and explain the coding patterns shown in this training record:

**${record.name}**
${record.description ? `Description: ${record.description}` : ''}

${metadata}

**Context/Question:**
${record.prompt}

${codeExamples}

Please explain what this code is about.`;
    }

    /**
     * Build prompt for implementing the feature in current project
     */
    private buildImplementThisPrompt(record: TrainingRecord): string {
        const metadata = this.formatMetadata(record);
        const codeExamples = this.formatCodeExamples(record);

        return `I want to implement this feature in my current project based on this example:

**${record.name}**
${record.description ? `Description: ${record.description}` : ''}

${metadata}

**Feature Requirements:**
${record.prompt}

${codeExamples}

Create a todo list and implement this feature in my current project.`;
    }



    /**
     * Format metadata for display in prompts
     */
    private formatMetadata(record: TrainingRecord): string {
        const metadata = record.metadata;
        const parts: string[] = [];

        if (metadata.languages && metadata.languages.length > 0) {
            parts.push(`**Languages:** ${metadata.languages.join(', ')}`);
        }

        if (metadata.frameworks && metadata.frameworks.length > 0) {
            parts.push(`**Frameworks:** ${metadata.frameworks.join(', ')}`);
        }

        if (metadata.topics && metadata.topics.length > 0) {
            parts.push(`**Topics:** ${metadata.topics.join(', ')}`);
        }

        if (record.folder) {
            parts.push(`**Folder:** ${record.folder}`);
        }

        return parts.length > 0 ? parts.join('\n') + '\n' : '';
    }

    /**
     * Format code examples for display in prompts
     */
    private formatCodeExamples(record: TrainingRecord): string {
        const examples: string[] = [];

        // Add correct responses
        if (record.correct_response?.files) {
            Object.entries(record.correct_response.files).forEach(([filename, content]) => {
                examples.push(`**✅ Valid Example** (${filename}):\n\`\`\`\n${content}\n\`\`\``);
            });
        }

        // Add incorrect responses with clear labeling
        if (record.incorrect_response?.files) {
            Object.entries(record.incorrect_response.files).forEach(([filename, content]) => {
                examples.push(`**❌ Invalid Example** (${filename}):\n\`\`\`\n${content}\n\`\`\``);
            });
        }

        return examples.length > 0 ? examples.join('\n\n') : 'No code examples available.';
    }

    /**
     * Send the formatted prompt to Copilot Chat without triggering automatic response
     */
    private async sendPromptToCopilotChatWithoutResponse(prompt: string): Promise<void> {
        try {
            // Open Copilot Chat and insert the prompt without sending
            await vscode.commands.executeCommand('workbench.action.chat.open');
            // Wait a bit for chat to open
            await new Promise(resolve => setTimeout(resolve, 500));
            // Copy to clipboard for user to paste
            await vscode.env.clipboard.writeText(prompt);
            vscode.window.showInformationMessage('Prompt copied to clipboard. Paste it in Copilot Chat when ready.');
        } catch (error) {
            console.error('Failed to open Copilot Chat:', error);
            await vscode.env.clipboard.writeText(prompt);
            vscode.window.showErrorMessage('Failed to open Copilot Chat. Prompt copied to clipboard.');
        }
    }

    /**
     * Send the formatted prompt to Copilot Chat and trigger automatic response
     */
    private async sendPromptToCopilotChatWithResponse(prompt: string): Promise<void> {
        try {
            // Try to open Copilot Chat and send the prompt with automatic response
            await vscode.commands.executeCommand('workbench.action.chat.open', {
                query: prompt
            });
        } catch (error) {
            // Fallback: If direct chat opening fails, copy to clipboard and notify user
            console.error('Failed to send prompt to Copilot Chat:', error);
            await vscode.env.clipboard.writeText(prompt);
            
            const openChat = await vscode.window.showInformationMessage(
                'Prompt copied to clipboard. GitHub Copilot Chat could not be opened automatically.',
                'Open Chat',
                'OK'
            );
            
            if (openChat === 'Open Chat') {
                try {
                    await vscode.commands.executeCommand('workbench.action.chat.open');
                } catch (chatError) {
                    console.error('Failed to open Copilot Chat:', chatError);
                    vscode.window.showErrorMessage('Failed to open GitHub Copilot Chat. Please ensure GitHub Copilot extension is installed and active.');
                }
            }
        }
    }
}