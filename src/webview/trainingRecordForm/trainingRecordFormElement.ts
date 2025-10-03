import { html, LitElement, nothing, PropertyValues } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { MetadataFieldConfig } from '../../trainingDataModel';
import { createSnippetFile, initializeMetadataValues, updateFileLanguage } from './state';
import type { IncomingMessage, MetadataTemplateSummary, SnippetFileModel, SnippetKind, TrainingRecordFormState } from './types';
import './monacoEditorElement';

interface VSCodeApi {
	postMessage<T>(message: T): void;
	getState<T>(): T | undefined;
	setState<T>(newState: T): void;
}

interface VSCodeWindow extends Window {
	acquireVsCodeApi?: () => VSCodeApi;
}

/** Acquires VS Code API for webview communication with error handling */
function getVsCodeApi(): VSCodeApi | null {
	try {
		const vsWindow = window as VSCodeWindow;
		return vsWindow.acquireVsCodeApi ? vsWindow.acquireVsCodeApi() : null;
	} catch (error) {
		console.warn('[TrainingRecordForm] acquireVsCodeApi unavailable:', error);
		return null;
	}
}

@customElement('training-record-form')
export class TrainingRecordFormElement extends LitElement {
	/** Disables Shadow DOM to allow global styles and avoid encapsulation issues */
	createRenderRoot(): HTMLElement | DocumentFragment {
		return this;
	}

	private readonly vscode = getVsCodeApi();
	@state() private showTemplateMenu = false;
	private readonly handleOutsideClick = (event: MouseEvent) => {
		if (!this.showTemplateMenu) {
			return;
		}
		const controls = this.renderRoot?.querySelector('.template-controls');
		const menu = this.renderRoot?.querySelector('.template-menu');
		const target = event.target as Node;
		
		// Close menu if clicked outside both controls and menu
		const isInsideControls = controls?.contains(target);
		const isInsideMenu = menu?.contains(target);
		
		if (!isInsideControls && !isInsideMenu) {
			this.showTemplateMenu = false;
		}
	};

	/** Sets up event listeners when element is connected to DOM */
	connectedCallback(): void {
		super.connectedCallback();
		window.addEventListener('message', this.onMessage);
		window.addEventListener('click', this.handleOutsideClick, true);
		
		// Signal that the webview is ready to receive data
		this.vscode?.postMessage({ type: 'webviewReady' });
	}

	/** Cleans up event listeners when element is removed from DOM */
	disconnectedCallback(): void {
		window.removeEventListener('message', this.onMessage);
		window.removeEventListener('click', this.handleOutsideClick, true);
		super.disconnectedCallback();
	}

	/** Synchronizes select element values after property updates */
	protected updated(changedProperties: PropertyValues): void {
		super.updated(changedProperties);
		
		// Ensure template select value is set correctly after rendering
		if (changedProperties.has('selectedTemplateId') || changedProperties.has('templates')) {
			this.syncTemplateSelectValue();
		}
		
		// Ensure folder select value is set correctly after rendering
		if (changedProperties.has('folder') || changedProperties.has('folders')) {
			this.syncFolderSelectValue();
		}
	}

	/** Ensures template select element reflects current selectedTemplateId value */
	private syncTemplateSelectValue(): void {
		const selectElement = this.renderRoot.querySelector('#template-select') as HTMLSelectElement;
		if (selectElement && selectElement.value !== (this.selectedTemplateId ?? '')) {
			selectElement.value = this.selectedTemplateId ?? '';
		}
	}

	/** Ensures folder select element reflects current folder value */
	private syncFolderSelectValue(): void {
		const selectElement = this.renderRoot.querySelector('#folder') as HTMLSelectElement;
		if (selectElement && selectElement.value !== (this.folder ?? '')) {
			selectElement.value = this.folder ?? '';
		}
	}

	private readonly onMessage = (event: MessageEvent<IncomingMessage>) => {
		const message = event.data;
		switch (message?.type) {
			case 'setConfiguration':
				this.handleSetConfiguration(message.config);
				break;
			case 'setFolders':
				this.folders = message.folders ?? [];
				if (message.selectedFolderId) {
					this.folder = message.selectedFolderId;
				}
				break;
			case 'setMetadataTemplates':
				this.templates = message.templates ?? [];
				
				// If we have a pending template selection (just saved a template), apply and select it
				if (this.pendingTemplateSelection) {
					this.selectedTemplateId = this.pendingTemplateSelection;
					// Apply the template's metadata if found
					const pendingTemplate = this.templates.find(t => t.id === this.pendingTemplateSelection);
					if (pendingTemplate) {
						this.applyMetadataTemplate(pendingTemplate.metadata);
						// Let the backend know about the selection
						this.vscode?.postMessage({ type: 'setSelectedTemplate', templateId: this.pendingTemplateSelection });
					}
					this.pendingTemplateSelection = null; // Clear the pending selection
				} else if (message.selectedTemplateId) {
					// Use the selectedTemplateId from the message (which includes record-specific template ID when editing)
					this.selectedTemplateId = message.selectedTemplateId;
					
					// Apply the template's metadata for new records and when editing
					const selectedTemplate = this.templates.find(t => t.id === message.selectedTemplateId);
					if (selectedTemplate) {
						this.applyMetadataTemplate(selectedTemplate.metadata);
					}
				}
				break;
			case 'setSelectedCode':
				this.handleSelectedCode(message.selectedCode, message.snippetType ?? 'correct');
				break;
			case 'setPresetFolder':
				this.folder = message.folder;
				break;
			case 'loadRecord':
				this.loadRecord(message.record);
				break;
			case 'loadMetadataTemplate':
				this.applyMetadataTemplate(message.metadata);
				break;
			case 'templateSaved':
				this.pendingTemplateSelection = message.templateId;
				this.requestTemplates();
				break;
			case 'templateDeleted':
				if (this.selectedTemplateId === this.pendingTemplateSelection) {
					this.selectedTemplateId = null;
				}
				this.requestTemplates();
				break;
			case 'templateRenamed':
				this.requestTemplates();
				break;
			case 'validationErrors':
				this.validationErrors = [...message.errors];
				break;
			case 'saveError':
				this.showTransientMessage(message.error, 'warning');
				break;
		}
	};

	@state() private validationErrors: string[] = [];
	@state() private templates: MetadataTemplateSummary[] = [];
	@state() private selectedTemplateId: string | null = null;
	@state() private metadataValues: Record<string, unknown> = {};
	@state() private tagValues: Record<string, string[]> = {};
	@state() private folders: string[] = [];
	@state() private folder: string | null = null;
	@state() private name = '';
	@state() private description = '';
	@state() private prompt = '';
	@state() private explanation = '';
	@state() private correctFiles: SnippetFileModel[] = [];
	@state() private incorrectFiles: SnippetFileModel[] = [];
	@state() private config: TrainingRecordFormState['config'] = null;
	@state() private isEditMode = false;
	@state() private currentRecordId: string | null = null;
	@state() private pendingTemplateSelection: string | null = null;
	@state() private showModal: string | null = null;
	@state() private modalData: any = null;
	@state() private collapsedEditors: Set<string> = new Set();
	@state() private copyFeedback: boolean = false;

	/** Dispatches a custom event to show temporary user messages */
	private showTransientMessage(message: string, type: 'info' | 'warning' = 'info') {
		const event = new CustomEvent('training-record-message', {
			detail: { message, type },
			bubbles: true,
			composed: true
		});
		this.dispatchEvent(event);
	}

	/** Initializes form configuration and metadata field default values */
	private handleSetConfiguration(config: TrainingRecordFormState['config']) {
		this.config = config;
		initializeMetadataValues(config?.metadataFields, this.metadataValues, this.tagValues);
		this.metadataValues = { ...this.metadataValues };
		this.tagValues = { ...this.tagValues };
	}

	/** Processes selected code from VS Code and adds it as a snippet file */
	private handleSelectedCode(
		selectedCode: { content: string; language?: string; fileName?: string },
		snippetType: SnippetKind
	) {
		const file = createSnippetFile(snippetType, selectedCode.fileName ?? '');
		file.content = selectedCode.content;
		if (selectedCode.language) {
			file.language = selectedCode.language;
		}
		this.appendFile(snippetType, file);

		if (!this.name.trim() && selectedCode.fileName) {
			this.name = selectedCode.fileName;
		}
		if (!this.prompt.trim() && selectedCode.fileName) {
			this.prompt = `Create ${selectedCode.fileName}`;
		}
	}

	/** Adds a snippet file to the correct or incorrect files list */
	private appendFile(kind: SnippetKind, file: SnippetFileModel) {
		const list = kind === 'correct' ? [...this.correctFiles, file] : [...this.incorrectFiles, file];
		if (kind === 'correct') {
			this.correctFiles = list;
		} else {
			this.incorrectFiles = list;
		}
	}

	/** Requests metadata templates from the extension backend */
	private requestTemplates() {
		this.vscode?.postMessage({ type: 'getMetadataTemplates' });
	}

	/** Populates form with existing training record data for editing */
	private loadRecord(record: any) {
		this.isEditMode = true;
		this.currentRecordId = record.id ?? null;
		this.name = record.name ?? '';
		this.folder = record.folder ?? null;
		this.description = record.description ?? '';
		this.prompt = record.prompt ?? '';
		this.explanation = record.explanation ?? '';
		
		// Template selection is handled by the provider passing the correct templateId

		const incorrectFiles = Object.entries(record.incorrect_response?.files ?? {}).map(([fileName, content]) => {
			const file = createSnippetFile('incorrect', fileName);
			file.content = content as string;
			return file;
		});
		const correctFiles = Object.entries(record.correct_response?.files ?? {}).map(([fileName, content]) => {
			const file = createSnippetFile('correct', fileName);
			file.content = content as string;
			return file;
		});

		this.incorrectFiles = incorrectFiles;
		this.correctFiles = correctFiles;

		// Set editors to collapsed by default when editing
		const allFileIds = [...incorrectFiles, ...correctFiles].map(file => file.id);
		this.collapsedEditors = new Set(allFileIds.filter(id => {
			const file = [...incorrectFiles, ...correctFiles].find(f => f.id === id);
			return file && file.content.split('\n').length > 10;
		}));

		if (this.config?.metadataFields) {
			initializeMetadataValues(this.config.metadataFields, this.metadataValues, this.tagValues);
			this.metadataValues = { ...this.metadataValues };
			this.tagValues = { ...this.tagValues };
		}

		if (record.metadata && this.config?.metadataFields) {
			this.applyMetadataTemplate(record.metadata);
		}
	}

	/** Applies metadata template values to form fields with type-appropriate handling */
	private applyMetadataTemplate(metadata: Record<string, unknown>) {
		if (!this.config?.metadataFields) {
			return;
		}

		const nextMetadata: Record<string, unknown> = { ...this.metadataValues };
		const nextTags: Record<string, string[]> = { ...this.tagValues };

		this.config.metadataFields.forEach((field) => {
			const value = metadata[field.id];
			switch (field.type) {
				case 'tags':
					nextTags[field.id] = Array.isArray(value) ? (value as string[]) : [];
					break;
				case 'multiselect':
					nextMetadata[field.id] = Array.isArray(value) ? value : [];
					break;
				case 'boolean':
					nextMetadata[field.id] = Boolean(value);
					break;
				default:
					nextMetadata[field.id] = value ?? '';
			}
		});

		this.metadataValues = nextMetadata;
		this.tagValues = nextTags;
	}

	/** Renders the complete training record form layout */
	render() {
		return html`
			<div class="form-container">
				${this.renderValidationErrors()}
				${this.renderHeaderRow()}
				${this.renderBasicInformation()}
				${this.renderSnippetSection('correct')}
				${this.renderSnippetSection('incorrect')}
				${this.renderMetadataSection()}
				${this.renderFooterButtons()}
			</div>
			${this.renderModal()}
		`;
	}

	/** Renders validation error messages if any exist */
	private renderValidationErrors() {
		if (this.validationErrors.length === 0) {
			return nothing;
		}

		return html`
			<div id="validation-errors" class="validation-errors">
				<strong>Please fix the following errors:</strong>
				<ul>
					${this.validationErrors.map((error) => html`<li>${error}</li>`)}
				</ul>
			</div>
		`;
	}

	/** Renders the header row with folder selection and action buttons */
	private renderHeaderRow() {
		return html`
			<div class="header-row">
				<div class="form-section">
					<div class="form-group">
						<label for="folder">Folder</label>
						<select id="folder" @change=${this.onFolderChange} .value=${this.folder ?? ''}>
							<option value="">-- Select folder or leave uncategorized --</option>
							${this.folders.map((folder) => {
								// Calculate indentation level based on folder path depth
								const depth = folder === 'Uncategorized' ? 0 : folder.split('/').length - 1;
								const indent = '　'.repeat(depth); // Use full-width space for consistent indentation
								const displayName = folder === 'Uncategorized' ? folder : 
									folder.split('/').pop() || folder; // Show only the folder name, not full path
								return html`<option value=${folder} title=${folder}>${indent}${displayName}</option>`;
							})}
						</select>
						<div class="help-text">Folder/category to store this record</div>
					</div>
				</div>
				<div class="form-section">
					<div class="form-group">
						<label>Actions</label>
						<div class="actions">
							<button type="button" class="secondary-btn" @click=${this.preview}>Preview</button>
							<button type="button" class="secondary-btn" @click=${this.cancel}>Cancel</button>
							<button type="button" class="primary-btn" @click=${this.save}>${this.isEditMode ? 'Update' : 'Create'}</button>
						</div>
					</div>
				</div>
			</div>
		`;
	}

	/** Renders basic record information fields (name, description, prompt) */
	private renderBasicInformation() {
		return html`
			<div class="form-section">
				<h2>Record Information</h2>
				<div class="form-group">
					<label for="name">Name <span class="required">*</span></label>
					<input id="name" type="text" .value=${this.name} @input=${(event: Event) => (this.name = (event.target as HTMLInputElement).value)} />
					<div class="help-text">A descriptive name for this training example</div>
				</div>
				<div class="form-group">
					<label for="description">Description</label>
					<textarea id="description" .value=${this.description} @input=${(event: Event) => (this.description = (event.target as HTMLTextAreaElement).value)}></textarea>
					<div class="help-text">Explain what patterns, concepts, or problems this example addresses</div>
				</div>
				<div class="form-group">
					<label for="prompt">Training Prompt <span class="required">*</span></label>
					<textarea id="prompt" .value=${this.prompt} @input=${(event: Event) => (this.prompt = (event.target as HTMLTextAreaElement).value)}></textarea>
					<div class="help-text">The prompt that should generate the code responses</div>
				</div>
			</div>
		`;
	}

	/** Renders a section for correct or incorrect response snippets */
	private renderSnippetSection(kind: SnippetKind) {
		const files = kind === 'correct' ? this.correctFiles : this.incorrectFiles;
		return html`
			<div class="form-section">
				<h2>
					${kind === 'correct' ? 'Valid Response' : 'Invalid Response'}
					<button type="button" class="add-file-btn" @click=${() => this.addSnippet(kind)}>Add snippet</button>
				</h2>
				<div class="help-text">
					${kind === 'correct'
						? 'Provide an example of what the model SHOULD generate'
						: 'Provide an example of what the model should NOT generate'}
				</div>
				<div class="file-list" data-kind=${kind}>
					${files.length === 0
						? html`<div class="empty-state">No snippets yet. Click “Add snippet” to start.</div>`
						: files.map((file) => this.renderSnippetFile(kind, file))}
				</div>
				${kind === 'incorrect'
					? html`<div class="form-group">
						<label for="explanation">Explanation</label>
						<textarea id="explanation" .value=${this.explanation} @input=${(event: Event) => (this.explanation = (event.target as HTMLTextAreaElement).value)}></textarea>
						<div class="help-text">Explain why the incorrect response is wrong.</div>
					</div>`
					: nothing}
			</div>
		`;
	}

	/** Renders an individual snippet file with name input and Monaco editor */
	private renderSnippetFile(kind: SnippetKind, file: SnippetFileModel) {
		const isCollapsed = this.collapsedEditors.has(file.id);
		const lineCount = file.content.split('\n').length;
		const showToggle = lineCount > 10; // Only show toggle for files with more than 10 lines
		
		const toggleTitle = isCollapsed ? 'Expand editor' : 'Collapse editor';
		const toggleIcon = isCollapsed ? '▼' : '▲';
		
		return html`
			<div class="file-group" data-file-id=${file.id}>
				<div class="file-header">
					<div class="file-header-left">
						${showToggle ? html`
							<button 
								type="button" 
								class="chevron-toggle-btn" 
								@click=${() => this.toggleEditorCollapse(file.id)}
								title=${toggleTitle}
							>
								${toggleIcon}
							</button>
						` : ''}
						<input
							type="text"
							class="file-name"
							placeholder="File name (e.g., User.razor)"
							.value=${file.fileName}
							@input=${(event: Event) => this.onFileNameChange(kind, file.id, (event.target as HTMLInputElement).value)}
						/>
					</div>
					<div class="file-header-actions">
						<button type="button" class="remove-file-btn" @click=${() => this.removeFile(kind, file.id)}>Remove</button>
					</div>
				</div>
				<cs-monaco-editor
					.language=${file.language ?? 'plaintext'}
					.value=${file.content}
					.collapsed=${isCollapsed && showToggle}
					@value-change=${(event: CustomEvent<string>) => this.onFileContentChange(kind, file.id, event.detail)}
				></cs-monaco-editor>
			</div>
		`;
	}

	/** Renders the metadata section with template controls and field grid */
	private renderMetadataSection() {
		if (!this.config?.metadataFields || this.config.metadataFields.length === 0) {
			return nothing;
		}

			return html`
			<div class="form-section">
				<div class="metadata-header">
					<h2>Metadata</h2>
					<div class="template-controls">
						<select id="template-select" .value=${this.selectedTemplateId ?? ''} @change=${this.onTemplateChanged}>
							<option value="">-- Select metadata template --</option>
							${this.templates.map((template) => html`<option value=${template.id}>${template.name}</option>`)}
						</select>
						<div style="position: relative;">
							<button 
								type="button" 
								class="template-menu-btn" 
								@click=${this.toggleTemplateMenu} 
								title="Template options"
							>⋯</button>
							${this.showTemplateMenu ? this.renderTemplateMenu() : nothing}
						</div>
					</div>
				</div>
				<div class="metadata-grid">
					${this.config.metadataFields.map((field) => this.renderMetadataField(field))}
				</div>
			</div>
		`;
	}

	/** Renders a single metadata field based on its type configuration */
	private renderMetadataField(field: MetadataFieldConfig) {
		const required = field.required ? html`<span class="required">*</span>` : nothing;
		const value = this.metadataValues[field.id];
		const tags = this.tagValues[field.id] ?? [];

		switch (field.type) {
			case 'text':
			case 'number':
				return html`
					<div class="form-group">
						<label for=${`meta-${field.id}`}>${field.label} ${required}</label>
						<input
							id=${`meta-${field.id}`}
							type=${field.type === 'number' ? 'number' : 'text'}
							.value=${value ?? ''}
							@input=${(event: Event) => {
								const input = event.target as HTMLInputElement;
								if (field.type === 'number') {
									const numerical = input.value.trim();
									this.onMetadataValueChange(field.id, numerical === '' ? null : Number(numerical));
								} else {
									this.onMetadataValueChange(field.id, input.value);
								}
							}}
						/>
						${field.description ? html`<div class="help-text">${field.description}</div>` : nothing}
					</div>
				`;
			case 'boolean':
				return html`
					<div class="form-group">
						<label class="checkbox-label">
							<input
								id=${`meta-${field.id}`}
								type="checkbox"
								.checked=${Boolean(value)}
								@change=${(event: Event) => this.onMetadataValueChange(field.id, (event.target as HTMLInputElement).checked)}
							/>
							${field.label}
						</label>
						${field.description ? html`<div class="help-text">${field.description}</div>` : nothing}
					</div>
				`;
			case 'select':
				return html`
					<div class="form-group">
						<label for=${`meta-${field.id}`}>${field.label} ${required}</label>
						<select id=${`meta-${field.id}`} .value=${(value as string) ?? ''} @change=${(event: Event) => this.onMetadataValueChange(field.id, (event.target as HTMLSelectElement).value)}>
							<option value="">-- Select ${field.label} --</option>
							${(field.options ?? []).map((option) => html`<option value=${option}>${option}</option>`)}
						</select>
						${field.description ? html`<div class="help-text">${field.description}</div>` : nothing}
					</div>
				`;
			case 'multiselect':
				return html`
					<div class="form-group">
						<label>${field.label} ${required}</label>
						<div class="metadata-multiselect">
							${(field.options ?? []).map((option) => {
								const checked = Array.isArray(value) ? (value as string[]).includes(option) : false;
								return html`
									<label>
										<input
											type="checkbox"
											.value=${option}
											.checked=${checked}
											@change=${(event: Event) => this.onMultiselectChange(field.id, option, (event.target as HTMLInputElement).checked)}
										/>
										${option}
									</label>
								`;
							})}
						</div>
						${field.description ? html`<div class="help-text">${field.description}</div>` : nothing}
					</div>
				`;
			case 'tags':
				return html`
					<div class="form-group">
						<label>${field.label} ${required}</label>
						<div class="tag-input-container">
							<input
								type="text"
								placeholder="Type tag and press Enter"
								@keydown=${(event: KeyboardEvent) => this.onTagInputKeydown(event, field.id)}
							/>
							<button type="button" class="template-menu-btn" @click=${(event: Event) => this.onTagAddClick(event, field.id)}>Add</button>
						</div>
						<div class="tag-list">
							${tags.map((tag) => html`<span class="tag">${tag}<span class="remove" @click=${() => this.removeTag(field.id, tag)}>×</span></span>`)}
						</div>
						${field.description ? html`<div class="help-text">${field.description}</div>` : nothing}
					</div>
				`;
			default:
				return nothing;
		}
	}

	/** Renders the footer action buttons (preview, cancel, save) */
	private renderFooterButtons() {
		return html`
			<div class="button-group">
				<button type="button" class="secondary-btn" @click=${this.preview}>Preview</button>
				<button type="button" class="secondary-btn" @click=${this.cancel}>Cancel</button>
				<button type="button" class="primary-btn" @click=${this.save}>${this.isEditMode ? 'Update' : 'Create'}</button>
			</div>
		`;
	}

	/** Renders the dropdown menu for template management actions */
	private renderTemplateMenu() {
		if (!this.showTemplateMenu) {
			return nothing;
		}

		return html`
			<div class="template-menu">
				<button type="button" class="template-menu-item" @click=${this.saveMetadataTemplate}>Save as Template</button>
				<button type="button" class="template-menu-item" @click=${this.deleteMetadataTemplate} ?disabled=${!this.selectedTemplateId}>Delete Template</button>
			</div>
		`;
	}

	private readonly onFolderChange = (event: Event) => {
		const value = (event.target as HTMLSelectElement).value || null;
		this.folder = value;
		this.vscode?.postMessage({ type: 'setSelectedFolder', folderId: value });
	};

	/** Creates and adds a new empty snippet file */
	private addSnippet(kind: SnippetKind) {
		const file = createSnippetFile(kind);
		this.appendFile(kind, file);
	}

	/** Removes a snippet file from the appropriate list */
	private removeFile(kind: SnippetKind, fileId: string) {
		if (kind === 'correct') {
			this.correctFiles = this.correctFiles.filter((file) => file.id !== fileId);
		} else {
			this.incorrectFiles = this.incorrectFiles.filter((file) => file.id !== fileId);
		}
	}

	/** Updates file name and auto-detects language from file extension */
	private onFileNameChange(kind: SnippetKind, fileId: string, value: string) {
		const list = kind === 'correct' ? [...this.correctFiles] : [...this.incorrectFiles];
		const target = list.find((file) => file.id === fileId);
		if (!target) {
			return;
		}
		updateFileLanguage(target, value);
		if (kind === 'correct') {
			this.correctFiles = list;
		} else {
			this.incorrectFiles = list;
		}
	}

	/** Updates the content of a specific snippet file */
	private onFileContentChange(kind: SnippetKind, fileId: string, content: string) {
		const list = kind === 'correct' ? [...this.correctFiles] : [...this.incorrectFiles];
		const target = list.find((file) => file.id === fileId);
		if (!target) {
			return;
		}
		target.content = content;
		if (kind === 'correct') {
			this.correctFiles = list;
		} else {
			this.incorrectFiles = list;
		}
	}

	private readonly onTemplateChanged = (event: Event) => {
		const templateId = (event.target as HTMLSelectElement).value || null;
		this.selectedTemplateId = templateId;
		if (templateId) {
			this.vscode?.postMessage({ type: 'loadMetadataTemplate', templateId });
			this.vscode?.postMessage({ type: 'setSelectedTemplate', templateId });
		} else {
			// Reset metadata values to defaults when no template is selected
			if (this.config?.metadataFields) {
				initializeMetadataValues(this.config.metadataFields, this.metadataValues, this.tagValues);
				this.metadataValues = { ...this.metadataValues };
				this.tagValues = { ...this.tagValues };
			}
			this.vscode?.postMessage({ type: 'setSelectedTemplate', templateId: null });
		}
	};

	private readonly toggleTemplateMenu = () => {
		this.showTemplateMenu = !this.showTemplateMenu;
	};

	private readonly saveMetadataTemplate = () => {
		const metadata = this.collectMetadata();
		this.modalData = { metadata };
		this.showModal = 'save-template';
		this.showTemplateMenu = false;
	};

	private readonly deleteMetadataTemplate = () => {
		if (!this.selectedTemplateId) {
			return;
		}
		this.modalData = { templateId: this.selectedTemplateId };
		this.showModal = 'delete-template';
		this.showTemplateMenu = false;
	};

	/** Renders modal dialogs based on current modal state */
	private renderModal() {
		if (!this.showModal) {
			return nothing;
		}

		switch (this.showModal) {
			case 'save-template':
				return this.renderSaveTemplateModal();
			case 'delete-template':
				return this.renderDeleteTemplateModal();
			case 'preview':
				return this.renderPreviewModal();
			default:
				return nothing;
		}
	}

	/** Renders modal dialog for saving metadata template with user-provided name */
	private renderSaveTemplateModal() {
		return html`
			<div class="modal-overlay" @click=${this.closeModal}>
				<div class="modal-content" @click=${(e: Event) => e.stopPropagation()}>
					<div class="modal-header">
						<h3>Save Metadata Template</h3>
						<button type="button" class="modal-close" @click=${this.closeModal}>×</button>
					</div>
					<div class="modal-body">
						<div class="form-group">
							<label for="template-name">Template Name</label>
							<input 
								id="template-name" 
								type="text" 
								placeholder="Enter template name"
								autofocus
								@keydown=${(e: KeyboardEvent) => e.key === 'Enter' && this.confirmSaveTemplate()}
							/>
						</div>
					</div>
					<div class="modal-footer">
						<button type="button" class="secondary-btn" @click=${this.closeModal}>Cancel</button>
						<button type="button" class="primary-btn" @click=${this.confirmSaveTemplate}>Save Template</button>
					</div>
				</div>
			</div>
		`;
	}

	/** Renders confirmation modal for deleting a metadata template */
	private renderDeleteTemplateModal() {
		const template = this.templates.find(t => t.id === this.modalData?.templateId);
		const templateName = template?.name || 'this template';
		
		return html`
			<div class="modal-overlay" @click=${this.closeModal}>
				<div class="modal-content" @click=${(e: Event) => e.stopPropagation()}>
					<div class="modal-header">
						<h3>Delete Template</h3>
						<button type="button" class="modal-close" @click=${this.closeModal}>×</button>
					</div>
					<div class="modal-body">
						<p>Are you sure you want to delete <strong>${templateName}</strong>?</p>
						<p>This action cannot be undone.</p>
					</div>
					<div class="modal-footer">
						<button type="button" class="secondary-btn" @click=${this.closeModal}>Cancel</button>
						<button type="button" class="danger-btn" @click=${this.confirmDeleteTemplate}>Delete</button>
					</div>
				</div>
			</div>
		`;
	}

	/** Renders preview modal with formatted JSON data */
	private renderPreviewModal() {
		const previewData = this.modalData?.previewData;
		const formattedData = JSON.stringify(previewData, null, 2);
		
		return html`
			<div class="modal-overlay" @click=${this.closeModal}>
				<div class="modal-content preview-modal" @click=${(e: Event) => e.stopPropagation()}>
					<div class="modal-header">
						<h3>Training Record Preview</h3>
						<button type="button" class="modal-close" @click=${this.closeModal}>×</button>
					</div>
					<div class="modal-body">
						<pre class="preview-content">${formattedData}</pre>
					</div>
					<div class="modal-footer">
						<button 
							type="button" 
							class="secondary-btn ${this.copyFeedback ? 'copy-success' : ''}" 
							@click=${() => this.copyToClipboard(formattedData)}
							?disabled=${this.copyFeedback}
						>
							${this.copyFeedback ? '✓ Copied!' : 'Copy to Clipboard'}
						</button>
						<button type="button" class="primary-btn" @click=${this.closeModal}>Close</button>
					</div>
				</div>
			</div>
		`;
	}



	private readonly closeModal = () => {
		this.showModal = null;
		this.modalData = null;
		this.copyFeedback = false;
	};

	private readonly confirmSaveTemplate = () => {
		const input = this.renderRoot?.querySelector('#template-name') as HTMLInputElement;
		const name = input?.value?.trim();
		if (!name) {
			return;
		}
		
		this.vscode?.postMessage({ 
			type: 'saveMetadataTemplate', 
			templateName: name, 
			metadata: this.modalData.metadata 
		});
		this.closeModal();
	};

	private readonly confirmDeleteTemplate = () => {
		this.vscode?.postMessage({ 
			type: 'deleteMetadataTemplate', 
			templateId: this.modalData.templateId 
		});
		this.closeModal();
	};

	/** Copies text to clipboard with fallback for different environments */
	private async copyToClipboard(text: string) {
		try {
			// Try modern clipboard API first
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(text);
				this.showCopySuccess();
				return;
			}

			// Fallback for older browsers or environments where clipboard API is not available
			const textArea = document.createElement('textarea');
			textArea.value = text;
			textArea.style.position = 'fixed';
			textArea.style.left = '-999999px';
			textArea.style.top = '-999999px';
			document.body.appendChild(textArea);
			textArea.focus();
			textArea.select();
			
			// Note: execCommand is deprecated but required as fallback for clipboard operations
			// in webview contexts where modern Clipboard API may not be available
			const successful = document.execCommand('copy');
			document.body.removeChild(textArea);
			
			if (successful) {
				this.showCopySuccess();
			} else {
				this.showTransientMessage('Failed to copy to clipboard', 'warning');
			}
		} catch (error) {
			console.error('Failed to copy to clipboard:', error);
			this.showTransientMessage('Failed to copy to clipboard', 'warning');
		}
	}

	/** Shows copy success feedback with automatic reset */
	private showCopySuccess() {
		this.copyFeedback = true;
		this.showTransientMessage('Copied to clipboard!', 'info');
		
		// Reset the feedback state after 2 seconds
		setTimeout(() => {
			this.copyFeedback = false;
		}, 2000);
	}

	/** Updates a metadata field value and triggers reactivity */
	private onMetadataValueChange(fieldId: string, value: unknown) {
		this.metadataValues = { ...this.metadataValues, [fieldId]: value };
	}

	/** Handles checkbox changes for multiselect metadata fields */
	private onMultiselectChange(fieldId: string, option: string, checked: boolean) {
		const current = Array.isArray(this.metadataValues[fieldId]) ? [...(this.metadataValues[fieldId] as string[])] : [];
		const next = checked ? [...current, option] : current.filter((item) => item !== option);
		this.metadataValues = { ...this.metadataValues, [fieldId]: next };
	}

	/** Handles Enter key press in tag input fields to add tags */
	private onTagInputKeydown(event: KeyboardEvent, fieldId: string) {
		if (event.key === 'Enter') {
			event.preventDefault();
			const input = event.target as HTMLInputElement;
			const tag = input.value.trim();
			if (tag) {
				this.addTag(fieldId, tag);
				input.value = '';
			}
		}
	}

	/** Handles click on Add button for tag input fields */
	private onTagAddClick(event: Event, fieldId: string) {
		const container = (event.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement | null;
		if (!container) {
			return;
		}
		const tag = container.value.trim();
		if (tag) {
			this.addTag(fieldId, tag);
			container.value = '';
		}
	}

	/** Adds a tag to a metadata field, avoiding duplicates */
	private addTag(fieldId: string, value: string) {
		const current = new Set(this.tagValues[fieldId] ?? []);
		current.add(value);
		this.tagValues = { ...this.tagValues, [fieldId]: [...current] };
	}

	/** Removes a tag from a metadata field */
	private removeTag(fieldId: string, value: string) {
		const current = new Set(this.tagValues[fieldId] ?? []);
		current.delete(value);
		this.tagValues = { ...this.tagValues, [fieldId]: [...current] };
	}

	/** Toggles the collapsed state of a Monaco editor */
	private toggleEditorCollapse(fileId: string) {
		const newCollapsedEditors = new Set(this.collapsedEditors);
		if (newCollapsedEditors.has(fileId)) {
			newCollapsedEditors.delete(fileId);
		} else {
			newCollapsedEditors.add(fileId);
		}
		this.collapsedEditors = newCollapsedEditors;
	}

	/** Collects and formats metadata values for saving, handling type conversions */
	private collectMetadata() {
		const metadata: Record<string, unknown> = {};
		this.config?.metadataFields?.forEach((field) => {
			const rawValue = this.metadataValues[field.id];
			switch (field.type) {
				case 'tags':
					metadata[field.id] = this.tagValues[field.id] ?? [];
					break;
				case 'multiselect':
					metadata[field.id] = Array.isArray(rawValue) ? rawValue : [];
					break;
				case 'boolean':
					metadata[field.id] = Boolean(rawValue);
					break;
				case 'number': {
					if (rawValue === '' || rawValue === null || rawValue === undefined) {
						metadata[field.id] = null;
					} else {
						const numeric = Number(rawValue);
						metadata[field.id] = Number.isNaN(numeric) ? null : numeric;
					}
					break;
				}
				default: {
					if (typeof rawValue === 'string') {
						const trimmed = rawValue.trim();
						metadata[field.id] = trimmed.length > 0 ? trimmed : null;
					} else {
						metadata[field.id] = rawValue ?? null;
					}
				}
			}
		});
		return metadata;
	}

	/** Collects all form data into a structured object for saving */
	private collectFormData() {
		const incorrectFiles: Record<string, string> = {};
		this.incorrectFiles.forEach((file) => {
			if (file.fileName.trim()) {
				incorrectFiles[file.fileName.trim()] = file.content;
			}
		});

		const correctFiles: Record<string, string> = {};
		this.correctFiles.forEach((file) => {
			if (file.fileName.trim()) {
				correctFiles[file.fileName.trim()] = file.content;
			}
		});

		return {
			name: this.name,
			folder: this.folder,
			description: this.description,
			prompt: this.prompt,
			incorrectResponse: { files: incorrectFiles },
			explanation: this.explanation,
			correctResponse: { files: correctFiles },
			templateId: this.selectedTemplateId,
			metadata: this.collectMetadata()
		};
	}

	private readonly save = () => {
		const data = this.collectFormData();
		if (this.isEditMode && this.currentRecordId) {
			// include optional metadata for edit, though extension handles
			(data as Record<string, unknown>).id = this.currentRecordId;
			(data as Record<string, unknown>).isEdit = true;
		}
		this.vscode?.postMessage({ type: 'save', data });
	};

	private readonly cancel = () => {
		this.vscode?.postMessage({ type: 'cancel' });
	};

	private readonly preview = () => {
		const data = this.collectFormData();
		this.modalData = { previewData: data };
		this.showModal = 'preview';
	};
}

declare global {
	interface HTMLElementTagNameMap {
		'training-record-form': TrainingRecordFormElement;
	}
}
