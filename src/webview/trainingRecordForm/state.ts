/**
 * Training Record Form State Management
 * 
 * Provides utility functions for managing the state of the training record form,
 * including snippet file creation, language detection from file extensions,
 * metadata initialization, and form state management.
 */

import type { MetadataFieldConfig } from '../../trainingDataModel';
import type {
	SnippetCollection,
	SnippetFileModel,
	SnippetKind,
	TrainingRecordFormState
} from './types';

let idCounter = 0;

/** Generates unique IDs for snippet files by incrementing a global counter */
function nextId(kind: SnippetKind): string {
	idCounter += 1;
	return `${kind}-${idCounter}`;
}

/** Creates an empty snippet collection for correct or incorrect responses */
export function createSnippetCollection(kind: SnippetKind): SnippetCollection {
	return {
		files: [],
		context: ''
	};
}

/** Creates a new snippet file with auto-detected language from filename */
export function createSnippetFile(kind: SnippetKind, fileName = ''): SnippetFileModel {
	return {
		id: nextId(kind),
		fileName,
		language: deriveLanguage(fileName),
		content: ''
	};
}

/** Maps file extensions to Monaco Editor language identifiers for syntax highlighting */
export function deriveLanguage(fileName: string | null | undefined): string | null {
	if (!fileName) {
		return null;
	}

	const extensionMap: Record<string, string> = {
		// JavaScript/TypeScript
		'js': 'javascript',
		'jsx': 'javascriptreact',
		'mjs': 'javascript',
		'ts': 'typescript',
		'tsx': 'typescriptreact',
		
		// C# and .NET
		'cs': 'csharp',
		'csx': 'csharp',
		'razor': 'razor', // Razor uses HTML syntax highlighting as base
		'cshtml': 'html',
		'vb': 'vb',
		
		// Other compiled languages
		'java': 'java',
		'c': 'c',
		'cpp': 'cpp',
		'cc': 'cpp',
		'cxx': 'cpp',
		'h': 'c',
		'hpp': 'cpp',
		'swift': 'swift',
		'kt': 'kotlin',
		'rs': 'rust',
		'go': 'go',
		
		// Web technologies
		'html': 'html',
		'htm': 'html',
		'xhtml': 'html',
		'css': 'css',
		'scss': 'scss',
		'sass': 'scss',
		'less': 'less',
		'vue': 'html',
		
		// Scripting languages
		'py': 'python',
		'pyw': 'python',
		'php': 'php',
		'rb': 'ruby',
		'pl': 'perl',
		'ps1': 'powershell',
		'sh': 'shell',
		'bash': 'shell',
		'zsh': 'shell',
		'fish': 'shell',
		
		// Data formats
		'json': 'json',
		'jsonc': 'jsonc',
		'xml': 'xml',
		'yaml': 'yaml',
		'yml': 'yaml',
		'toml': 'toml',
		'ini': 'ini',
		'cfg': 'ini',
		'conf': 'ini',
		
		// Database
		'sql': 'sql',
		'mysql': 'sql',
		'pgsql': 'sql',
		
		// Other languages
		'r': 'r',
		'dart': 'dart',
		'lua': 'lua',
		'dockerfile': 'dockerfile',
		'md': 'markdown',
		'markdown': 'markdown',
		'tex': 'latex',
		'f': 'fsharp',
		'fs': 'fsharp',
		'fsx': 'fsharp'
	};

	const lower = fileName.toLowerCase();
	const dotIndex = lower.lastIndexOf('.');
	
	if (dotIndex === -1) {
		// Handle special cases without extensions
		if (lower === 'dockerfile') {
			return 'dockerfile';
		}
		return null;
	}
	
	const extension = lower.substring(dotIndex + 1);
	return extensionMap[extension] || null;
}

/** Creates the initial state object for a new training record form */
export function createInitialState(): TrainingRecordFormState {
	return {
		config: null,
		isEditMode: false,
		validationErrors: [],
		name: '',
		description: '',
		prompt: '',
		explanation: '',
		folder: null,
		templates: [],
		selectedTemplateId: null,
		metadataValues: {},
		tagValues: {},
		folders: [],
		correctResponse: createSnippetCollection('correct'),
		incorrectResponse: createSnippetCollection('incorrect'),
		activeModal: null,
		pendingTemplateSelection: null
	};
}

/** Initializes metadata field values with defaults based on field type and configuration */
export function initializeMetadataValues(
	fields: MetadataFieldConfig[] | undefined,
	metadataValues: Record<string, unknown>,
	tagValues: Record<string, string[]>
) {
	if (!fields) {
		return;
	}

	fields.forEach((field) => {
		switch (field.type) {
			case 'tags': {
				tagValues[field.id] = Array.isArray(field.defaultValue)
					? [...field.defaultValue]
					: [];
				break;
			}
			case 'multiselect': {
				metadataValues[field.id] = Array.isArray(field.defaultValue)
					? [...field.defaultValue]
					: [];
				break;
			}
			case 'boolean': {
				metadataValues[field.id] = Boolean(field.defaultValue);
				break;
			}
			case 'number': {
				metadataValues[field.id] = field.defaultValue ?? null;
				break;
			}
			default: {
				metadataValues[field.id] =
					typeof field.defaultValue === 'string' ? field.defaultValue : '';
				break;
			}
		}
	});
}

/** Updates a snippet file's name and auto-detects language from the new filename */
export function updateFileLanguage(file: SnippetFileModel, fileName: string) {
	file.fileName = fileName;
	file.language = deriveLanguage(fileName);
}
