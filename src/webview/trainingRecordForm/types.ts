import type { TrainingDatasetConfig } from '../../trainingDataModel';

export type SnippetKind = 'correct' | 'incorrect';

export interface SnippetFileModel {
	id: string;
	fileName: string;
	language: string | null;
	content: string;
}

export interface SnippetCollection {
	files: SnippetFileModel[];
	context: string;
}

export interface MetadataTemplateSummary {
	id: string;
	name: string;
	metadata: Record<string, unknown>;
}

export interface TrainingRecordFormState {
	config: TrainingDatasetConfig | null;
	isEditMode: boolean;
	validationErrors: string[];
	name: string;
	description: string;
	prompt: string;
	explanation: string;
	folder: string | null;
	templates: MetadataTemplateSummary[];
	selectedTemplateId: string | null;
	metadataValues: Record<string, unknown>;
	tagValues: Record<string, string[]>;
	folders: string[];
	correctResponse: SnippetCollection;
	incorrectResponse: SnippetCollection;
	activeModal: ModalState | null;
	pendingTemplateSelection: string | null;
}

export type ModalState =
	| { type: 'save-template' }
	| { type: 'manage-templates'; templates: MetadataTemplateSummary[] }
	| { type: 'rename-template'; templateId: string; currentName: string }
	| { type: 'confirm'; message: string; confirmLabel?: string; resolve: (confirmed: boolean) => void };

export interface WebviewMessageHandlers {
	postMessage(message: unknown): void;
}

export interface ConfigurationMessagePayload {
	type: 'setConfiguration';
	config: TrainingDatasetConfig;
}

export interface FoldersMessagePayload {
	type: 'setFolders';
	folders: string[];
	selectedFolderId?: string | null;
}

export interface MetadataTemplatesPayload {
	type: 'setMetadataTemplates';
	templates: MetadataTemplateSummary[];
	selectedTemplateId?: string | null;
}

export interface SelectedCodePayload {
	type: 'setSelectedCode';
	selectedCode: {
		content: string;
		language?: string;
		fileName?: string;
	};
	snippetType?: SnippetKind;
}

export interface PresetFolderPayload {
	type: 'setPresetFolder';
	folder: string;
}

export interface LoadRecordPayload {
	type: 'loadRecord';
	record: any;
}

export interface LoadMetadataTemplatePayload {
	type: 'loadMetadataTemplate';
	metadata: Record<string, unknown>;
}

export interface TemplateSavedPayload {
	type: 'templateSaved';
	templateId: string;
}

export interface TemplateDeletedPayload {
	type: 'templateDeleted';
}

export interface TemplateRenamedPayload {
	type: 'templateRenamed';
}

export interface ValidationErrorsPayload {
	type: 'validationErrors';
	errors: string[];
}

export interface SaveErrorPayload {
	type: 'saveError';
	error: string;
}

export type IncomingMessage =
	| ConfigurationMessagePayload
	| FoldersMessagePayload
	| MetadataTemplatesPayload
	| SelectedCodePayload
	| PresetFolderPayload
	| LoadRecordPayload
	| LoadMetadataTemplatePayload
	| TemplateSavedPayload
	| TemplateDeletedPayload
	| TemplateRenamedPayload
	| ValidationErrorsPayload
	| SaveErrorPayload;

export interface EditorInstance {
	dispose(): void;
	getValue(): string;
	setValue(value: string): void;
	updateOptions(options: Record<string, unknown>): void;
}
