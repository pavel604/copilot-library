/**
 * Training Record Form Provider
 * 
 * Provides a comprehensive form interface for creating and editing training records
 * with support for prompt, correct/incorrect responses, and configurable metadata.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { TrainingDataManager } from './trainingDataManager';
import { TrainingRecord, TrainingDataUtils } from './trainingDataModel';

export class TrainingRecordFormProvider {
    private panel: vscode.WebviewPanel | undefined;
    private currentRecord: TrainingRecord | undefined;
    private isEditing: boolean = false;

    constructor(
        private readonly context: vscode.ExtensionContext,
        private readonly trainingDataManager: TrainingDataManager
    ) {}

    /** Opens the form for creating a new training record with optional pre-populated data */
    public async showCreateForm(selectedCode?: {
        content: string;
        language: string;
        filePath: string;
        fileName: string;
        startLine: number;
        endLine: number;
    }, snippetType?: 'correct' | 'incorrect', presetFolder?: string): Promise<void> {
        this.isEditing = false;
        this.currentRecord = undefined;

        await this.createPanel('Create Training Record');
        
        // Pre-populate with selected code if available
        if (selectedCode && this.panel) {
            this.panel.webview.postMessage({
                type: 'setSelectedCode',
                selectedCode: selectedCode,
                snippetType: snippetType
            });
        }

        // Pre-populate with preset folder if available
        if (presetFolder && this.panel) {
            this.panel.webview.postMessage({
                type: 'setPresetFolder',
                folder: presetFolder
            });
        }
    }

    /** Opens the form for editing an existing training record */
    public async showEditForm(record: TrainingRecord): Promise<void> {
        this.isEditing = true;
        this.currentRecord = record;

        await this.createPanel('Edit Training Record');
        
        // Note: loadRecord message will be sent in sendInitialData after webview is ready
    }

    /** Refreshes the active panel with updated data (for real-time sync) */
    public refreshActivePanel(): void {
        if (this.panel?.webview) {
            // Send updated folders and configuration to the active panel
            this.sendInitialData();
        }
    }

    /** Creates and configures the webview panel with HTML content and message handling */
    private async createPanel(title: string): Promise<void> {
        // Preserve state before disposing existing panel
        const wasEditing = this.isEditing;
        const currentRecord = this.currentRecord;
        
        if (this.panel) {
            this.panel.dispose();
        }
        
        // Restore state after disposal
        this.isEditing = wasEditing;
        this.currentRecord = currentRecord;

        this.panel = vscode.window.createWebviewPanel(
            'trainingRecordForm',
            title,
            vscode.ViewColumn.Beside,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    this.context.extensionUri,
                    vscode.Uri.joinPath(this.context.extensionUri, 'dist'),
                    vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'monaco-editor')
                ]
            }
        );

        this.panel.webview.html = await this.getHtmlForWebview();
        this.panel.webview.onDidReceiveMessage(this.handleMessage.bind(this));
        
        this.panel.onDidDispose(() => {
            this.panel = undefined;
            this.currentRecord = undefined;
            this.isEditing = false;
        });

        // Initial data will be sent when the webview signals it's ready
    }

    /** Sends initial data to the webview once it's ready to receive messages */
    private async sendInitialData(): Promise<void> {
        if (!this.panel) {
            return;
        }

        // Send configuration data to the webview
        const config = this.trainingDataManager.getConfiguration();
        this.panel.webview.postMessage({
            type: 'setConfiguration',
            config: config
        });

        // Send available folders to the webview
        const folders = this.trainingDataManager.getAllFolders();
        const selectedFolderId = this.trainingDataManager.getSelectedFolderId();
        this.panel.webview.postMessage({
            type: 'setFolders',
            folders: folders,
            selectedFolderId: selectedFolderId
        });

        // Load metadata templates
        const recordTemplateId = this.isEditing && this.currentRecord?.templateId ? this.currentRecord.templateId : undefined;
        await this.handleGetMetadataTemplates(recordTemplateId);

        // If editing, send the record data after configuration and templates are loaded
        if (this.isEditing && this.currentRecord) {
            this.panel.webview.postMessage({
                type: 'loadRecord',
                record: this.currentRecord
            });
        }
    }

    /** Routes incoming webview messages to appropriate handler methods */
    private async handleMessage(message: any): Promise<void> {
        switch (message.type) {
            case 'webviewReady':
                await this.sendInitialData();
                break;
            case 'save':
                await this.handleSave(message.data);
                break;
            case 'cancel':
                this.panel?.dispose();
                break;
            case 'preview':
                await this.handlePreview(message.data);
                break;
            case 'getMetadataTemplates':
                await this.handleGetMetadataTemplates();
                break;
            case 'loadMetadataTemplate':
                await this.handleLoadMetadataTemplate(message.templateId);
                break;
            case 'saveMetadataTemplate':
                await this.handleSaveMetadataTemplate(message.templateName, message.metadata);
                break;
            case 'deleteMetadataTemplate':
                await this.handleDeleteMetadataTemplate(message.templateId);
                break;
            case 'manageMetadataTemplates':
                await this.handleManageMetadataTemplates();
                break;
            case 'renameMetadataTemplate':
                await this.handleRenameMetadataTemplate(message.templateId, message.newName);
                break;
            case 'exportMetadataTemplates':
                await this.handleExportMetadataTemplates();
                break;
            case 'importMetadataTemplates':
                await this.handleImportMetadataTemplates();
                break;
            case 'setSelectedTemplate':
                await this.handleSetSelectedTemplate(message.templateId);
                break;
            case 'setSelectedFolder':
                await this.handleSetSelectedFolder(message.folderId);
                break;
            case 'monacoLoadError':
                vscode.window.showWarningMessage(`Monaco Editor failed to load: ${message.message || 'Unknown error'}`);
                break;
        }
    }

    /** Validates and saves training record data, either creating new or updating existing */
    private async handleSave(formData: any): Promise<void> {
        try {
             
            const trainingRecord: Omit<TrainingRecord, 'id' | 'timestamp'> = {
                name: formData.name,
                folder: formData.folder,
                description: formData.description,
                prompt: formData.prompt,
                incorrect_response: {
                    files: formData.incorrectResponse.files,
                    context: formData.incorrectResponse.context
                },
                explanation: formData.explanation,
                correct_response: {
                    files: formData.correctResponse.files,
                    context: formData.correctResponse.context
                },
                templateId: formData.templateId,
                metadata: formData.metadata
            };
            
            // Validate the record
            const completeRecord: TrainingRecord = {
                ...trainingRecord,
                id: 'temp',
                timestamp: new Date().toISOString()
            };
            const errors = TrainingDataUtils.validateTrainingRecord(completeRecord);

            if (errors.length > 0) {
                this.panel?.webview.postMessage({
                    type: 'validationErrors',
                    errors: errors
                });
                return;
            }

            // Save or update the record
            if (this.isEditing && this.currentRecord) {
                this.trainingDataManager.updateTrainingRecord(this.currentRecord.id, trainingRecord);
                vscode.window.setStatusBarMessage('Training record updated successfully!', 2000);
            } else {
                this.trainingDataManager.addTrainingRecord(trainingRecord);
                vscode.window.setStatusBarMessage('Training record created successfully!', 2000);
            }

            // Close the form
            this.panel?.dispose();

            // Refresh the tree view
            vscode.commands.executeCommand('copilot-library.refreshSnippets');

        } catch (error) {
            vscode.window.showErrorMessage(`Failed to save training record: ${error}`);
            this.panel?.webview.postMessage({
                type: 'saveError',
                error: String(error)
            });
        }
    }

    /** Generates and displays a JSON preview of the training record data */
    private async handlePreview(formData: any): Promise<void> {
        // Show a preview of what the exported JSONL would look like
        const exportData = {
            prompt: formData.prompt,
            incorrect_response: formData.incorrectResponse.files,
            explanation: formData.explanation,
            correct_response: formData.correctResponse.files,
            metadata: formData.metadata
        };

        const previewContent = JSON.stringify(exportData, null, 2);
        
        const doc = await vscode.workspace.openTextDocument({
            content: previewContent,
            language: 'json'
        });
        
        await vscode.window.showTextDocument(doc);
    }

    /** Generates HTML content programmatically with proper resource URIs and CSP headers */
    private async getHtmlForWebview(): Promise<string> {
        try {
            if (!this.panel) {
                throw new Error('Panel not available');
            }

            // Get the script URI for the webview module
            const scriptUri = this.panel.webview.asWebviewUri(
                vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'trainingRecordForm', 'main.js')
            );

            // Get the CSS URI
            let cssUri;
            const devCssPath = path.join(this.context.extensionUri.fsPath, 'src', 'trainingRecordForm.css');
            
            if (fs.existsSync(devCssPath)) {
                cssUri = this.panel.webview.asWebviewUri(
                    vscode.Uri.joinPath(this.context.extensionUri, 'src', 'trainingRecordForm.css')
                );
                console.log('[TrainingRecordFormProvider] Using dev CSS URI:', cssUri.toString());
            } else {
                cssUri = this.panel.webview.asWebviewUri(
                    vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'src', 'trainingRecordForm.css')
                );
                console.log('[TrainingRecordFormProvider] Using dist CSS URI:', cssUri.toString());
            }

            // Get Monaco Editor CSS URI
            const monacoCssUri = this.panel.webview.asWebviewUri(
                vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'monaco-editor', 'vs', 'style.css')
            );

            // Generate HTML content programmatically
            const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${this.panel.webview.cspSource} 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; style-src ${this.panel.webview.cspSource} 'unsafe-inline'; img-src ${this.panel.webview.cspSource} data:; font-src ${this.panel.webview.cspSource} data:;">
    <title>Training Record Form</title>
    <link rel="stylesheet" href="${monacoCssUri.toString()}">
    <link rel="stylesheet" href="${cssUri.toString()}">
</head>
<body>
    <training-record-form></training-record-form>
    <script type="module" src="${scriptUri.toString()}"></script>
    <script>
        // Ensure the form sends initial data request after module loads
        window.addEventListener('DOMContentLoaded', () => {
            // Wait a brief moment for the custom element to be defined and connected
            setTimeout(() => {
                const formElement = document.querySelector('training-record-form');
                if (formElement && formElement.vscode) {
                    formElement.vscode.postMessage({ type: 'webviewReady' });
                } else {
                    // Fallback: send ready message from window
                    if (window.acquireVsCodeApi) {
                        const vscode = window.acquireVsCodeApi();
                        vscode.postMessage({ type: 'webviewReady' });
                    }
                }
            }, 100);
        });
    </script>
</body>
</html>`;
            
            console.log('[TrainingRecordFormProvider] Generated HTML programmatically');
            return htmlContent;
            
        } catch (error) {
            console.error('Failed to generate HTML content:', error);
            // Fallback to a basic error message
            return `
                <!DOCTYPE html>
                <html>
                <head>
                    <title>Error</title>
                </head>
                <body>
                    <h1>Error Loading Form</h1>
                    <p>Failed to generate the training record form content.</p>
                    <p>Error: ${error}</p>
                </body>
                </html>
            `;
        }
    }

    /** Retrieves and sends metadata templates to the webview */
    private async handleGetMetadataTemplates(forceSelectedTemplateId?: string): Promise<void> {
        try {
            const templates = await this.trainingDataManager.getMetadataTemplates();
            const selectedTemplateId = forceSelectedTemplateId || this.trainingDataManager.getSelectedTemplateId();
            
            this.panel?.webview.postMessage({
                type: 'setMetadataTemplates',
                templates: templates,
                selectedTemplateId: selectedTemplateId
            });
        } catch (error) {
            console.error('Error getting metadata templates:', error);
        }
    }

    /** Loads a specific metadata template and sends it to the webview */
    private async handleLoadMetadataTemplate(templateId: string): Promise<void> {
        try {
            const template = await this.trainingDataManager.getMetadataTemplate(templateId);
            if (template) {
                this.panel?.webview.postMessage({
                    type: 'loadMetadataTemplate',
                    metadata: template.metadata
                });
            }
        } catch (error) {
            console.error('Error loading metadata template:', error);
        }
    }

    /** Saves a new metadata template with the given name and data */
    private async handleSaveMetadataTemplate(templateName: string, metadata: any): Promise<void> {
        try {
            const templateId = await this.trainingDataManager.saveMetadataTemplate(templateName, metadata);
            
            // Set the newly created template as selected
            this.trainingDataManager.setSelectedTemplateId(templateId);
            
            this.panel?.webview.postMessage({
                type: 'templateSaved',
                templateId: templateId
            });
            
            // Refresh templates list with the new template automatically selected
            await this.handleGetMetadataTemplates();
        } catch (error) {
            console.error('Error saving metadata template:', error);
            this.panel?.webview.postMessage({
                type: 'saveError',
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    /** Deletes a metadata template by its ID */
    private async handleDeleteMetadataTemplate(templateId: string): Promise<void> {
        try {
            await this.trainingDataManager.deleteMetadataTemplate(templateId);
            this.panel?.webview.postMessage({
                type: 'templateDeleted'
            });
        } catch (error) {
            console.error('Error deleting metadata template:', error);
            this.panel?.webview.postMessage({
                type: 'saveError',
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    /** Refreshes metadata templates list for frontend management */
    private async handleManageMetadataTemplates(): Promise<void> {
        // Template manager is now handled in the frontend
        await this.handleGetMetadataTemplates();
    }

    /** Renames an existing metadata template */
    private async handleRenameMetadataTemplate(templateId: string, newName: string): Promise<void> {
        try {
            await this.trainingDataManager.renameMetadataTemplate(templateId, newName);
            this.panel?.webview.postMessage({
                type: 'templateRenamed'
            });
        } catch (error) {
            console.error('Error renaming metadata template:', error);
            this.panel?.webview.postMessage({
                type: 'saveError',
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    /** Exports all metadata templates to clipboard as JSON */
    private async handleExportMetadataTemplates(): Promise<void> {
        try {
            const templates = await this.trainingDataManager.getMetadataTemplates();
            // For now, just copy to clipboard - could be enhanced to save file
            vscode.env.clipboard.writeText(JSON.stringify(templates, null, 2));
            this.panel?.webview.postMessage({
                type: 'saveError', // Using saveError for notification
                error: 'Templates copied to clipboard!'
            });
        } catch (error) {
            console.error('Error exporting metadata templates:', error);
            this.panel?.webview.postMessage({
                type: 'saveError',
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    /** Imports metadata templates from a selected JSON file */
    private async handleImportMetadataTemplates(): Promise<void> {
        try {
            // Show file picker for JSON files
            const result = await vscode.window.showOpenDialog({
                canSelectFiles: true,
                canSelectFolders: false,
                canSelectMany: false,
                filters: {
                    'JSON Files': ['json']
                },
                title: 'Import Metadata Templates'
            });

            if (result?.[0]) {
                const fileContent = await vscode.workspace.fs.readFile(result[0]);
                const templatesData = JSON.parse(Buffer.from(fileContent).toString('utf8'));
                
                // Import templates
                await this.trainingDataManager.importMetadataTemplates(templatesData);
                
                this.panel?.webview.postMessage({
                    type: 'templateSaved' // Reuse templateSaved to trigger refresh
                });
            }
        } catch (error) {
            console.error('Error importing metadata templates:', error);
            this.panel?.webview.postMessage({
                type: 'saveError',
                error: error instanceof Error ? error.message : String(error)
            });
        }
    }

    /** Sets the currently selected metadata template ID */
    private async handleSetSelectedTemplate(templateId: string | null): Promise<void> {
        try {
            this.trainingDataManager.setSelectedTemplateId(templateId);
        } catch (error) {
            console.error('Error setting selected template:', error);
        }
    }

    /** Sets the currently selected folder ID */
    private async handleSetSelectedFolder(folderId: string | null): Promise<void> {
        try {
            this.trainingDataManager.setSelectedFolderId(folderId);
        } catch (error) {
            console.error('Error setting selected folder:', error);
        }
    }

    /** Adds selected code to the currently open form as correct or incorrect response */
    public addCodeToCurrentForm(selectedCode: any, responseType: 'correct' | 'incorrect'): void {
        this.panel?.webview?.postMessage({
            type: 'setSelectedCode',
            selectedCode: selectedCode,
            snippetType: responseType
        });
    }
}