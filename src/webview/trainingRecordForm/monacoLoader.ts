import * as monaco from 'monaco-editor';

declare global {
	interface Window {
		acquireVsCodeApi?: () => unknown;
	}
}

let monacoLoadFailed = false;
let currentTheme = 'vs-dark';
let monacoLoadPromise: Promise<typeof monaco> | null = null;
let vscodeApi: any = null;

const THEME_ATTRIBUTE = 'data-vscode-theme-kind';

/** Detects and returns the current VS Code theme name from the document body */
function getThemeFromBody(): string {
	try {
		const attr = document.body?.getAttribute(THEME_ATTRIBUTE);
		if (attr) {
			switch (attr) {
				case 'vscode-light':
					return 'vs';
				case 'vscode-high-contrast':
					return 'hc-black';
				default:
					return 'vs-dark';
			}
		}

		if (document.body?.classList.contains('vscode-light')) {
			return 'vs';
		}
		if (document.body?.classList.contains('vscode-high-contrast')) {
			return 'hc-black';
		}
		return 'vs-dark';
	} catch (error) {
		console.warn('[Monaco] Failed to detect theme from body, using default:', error);
		return 'vs-dark';
	}
}

/** Sets up a mutation observer to automatically update Monaco Editor theme when VS Code theme changes */
function attachThemeObserver(monacoApi: typeof monaco) {
	try {
		const observer = new MutationObserver(() => {
			try {
				const nextTheme = getThemeFromBody();
				if (nextTheme !== currentTheme) {
					currentTheme = nextTheme;
					monacoApi.editor.setTheme(nextTheme);
				}
			} catch (error) {
				console.warn('[Monaco] Failed to update theme:', error);
			}
		});

		if (document.body) {
			observer.observe(document.body, {
				attributes: true,
				attributeFilter: ['class', THEME_ATTRIBUTE]
			});
		}
	} catch (error) {
		console.warn('[Monaco] Failed to set up theme observer:', error);
	}
}

/** Returns whether Monaco Editor failed to load */
export function hasMonacoLoadFailed(): boolean {
	return monacoLoadFailed;
}

/** Loads and initializes Monaco Editor, returning a promise that resolves to the Monaco API */
export async function ensureMonaco(): Promise<typeof monaco> {
	if (monacoLoadPromise) {
		return monacoLoadPromise;
	}

	monacoLoadPromise = new Promise((resolve, reject) => {
		try {
			// Monaco is imported directly, so it should be available immediately
			if (monaco?.editor) {
				monacoLoadFailed = false;
				currentTheme = getThemeFromBody();
				monaco.editor.setTheme(currentTheme);
				attachThemeObserver(monaco);
				resolve(monaco);
			} else {
				monacoLoadFailed = true;
				reject(new Error('Monaco Editor is not available'));
			}
		} catch (error) {
			monacoLoadFailed = true;
			reject(error instanceof Error ? error : new Error(String(error)));
		}
	});

	return monacoLoadPromise;
}

/** Configures clipboard operations (copy/cut/paste/select-all) for Monaco Editor in VS Code webview */
function setupWebviewClipboard(editor: import('monaco-editor').editor.IStandaloneCodeEditor, monacoApi: typeof monaco): void {
	// Acquire VS Code API only once and cache it
	if (!vscodeApi && window.acquireVsCodeApi) {
		try {
			vscodeApi = window.acquireVsCodeApi();
		} catch (error) {
			console.warn('[Monaco] Failed to acquire VS Code API:', error);
		}
	}
	
	// Set up keyboard event handling to intercept clipboard shortcuts
	const domNode = editor.getDomNode();
	if (domNode) {
		domNode.addEventListener('keydown', (e) => {
			const isCtrlOrCmd = e.ctrlKey || e.metaKey;
			if (!isCtrlOrCmd) {
				return;
			}

			switch (e.key.toLowerCase()) {
				case 'c':
					e.preventDefault();
					e.stopPropagation();
					handleCopy(editor);
					break;
				case 'x':
					e.preventDefault();
					e.stopPropagation();
					handleCut(editor);
					break;
				case 'v':
					e.preventDefault();
					e.stopPropagation();
					handlePaste(editor);
					break;
				case 'a':
					e.preventDefault();
					e.stopPropagation();
					handleSelectAll(editor, monacoApi);
					break;
			}
		}, true); // Use capture phase to intercept before Monaco
	}

	// Add keyboard shortcuts for clipboard operations as fallback
	editor.addCommand(monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.KeyC, () => handleCopy(editor));
	editor.addCommand(monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.KeyX, () => handleCut(editor));
	editor.addCommand(monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.KeyV, () => handlePaste(editor));
	editor.addCommand(monacoApi.KeyMod.CtrlCmd | monacoApi.KeyCode.KeyA, () => handleSelectAll(editor, monacoApi));
}

/** Copies selected text from Monaco Editor to clipboard */
function handleCopy(editor: import('monaco-editor').editor.IStandaloneCodeEditor): void {
	const selection = editor.getSelection();
	if (selection && !selection.isEmpty()) {
		const selectedText = editor.getModel()?.getValueInRange(selection) || '';
		copyToClipboard(selectedText);
	}
}

/** Cuts selected text from Monaco Editor to clipboard and removes it from editor */
function handleCut(editor: import('monaco-editor').editor.IStandaloneCodeEditor): void {
	const selection = editor.getSelection();
	if (selection && !selection.isEmpty()) {
		const selectedText = editor.getModel()?.getValueInRange(selection) || '';
		copyToClipboard(selectedText).then(() => {
			// Delete the selected text after successful copy
			editor.executeEdits('cut', [{
				range: selection,
				text: ''
			}]);
		});
	}
}

/** Pastes clipboard content into Monaco Editor at current cursor position */
function handlePaste(editor: import('monaco-editor').editor.IStandaloneCodeEditor): void {
	readFromClipboard().then(text => {
		if (text) {
			const selection = editor.getSelection();
			if (selection) {
				editor.executeEdits('paste', [{
					range: selection,
					text: text
				}]);
			}
		}
	});
}

/** Selects all text in the Monaco Editor */
function handleSelectAll(editor: import('monaco-editor').editor.IStandaloneCodeEditor, monacoApi: typeof monaco): void {
	const model = editor.getModel();
	if (model) {
		const fullRange = model.getFullModelRange();
		editor.setSelection(fullRange);
	}
}

/** Copies text to clipboard using modern API with legacy fallback */
async function copyToClipboard(text: string): Promise<void> {
	try {
		// Try modern clipboard API first
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			return;
		}
	} catch (err) {
		console.warn('[Monaco] Clipboard API failed, trying fallback:', err);
	}

	// Fallback to execCommand
	try {
		const textArea = document.createElement('textarea');
		textArea.value = text;
		textArea.style.position = 'fixed';
		textArea.style.left = '-9999px';
		textArea.style.opacity = '0';
		document.body.appendChild(textArea);
		textArea.select();
		// Note: execCommand is deprecated but required as fallback for clipboard operations
		// in webview contexts where modern Clipboard API may not be available
		const success = document.execCommand('copy');
		document.body.removeChild(textArea);
		if (!success) {
			throw new Error('execCommand copy failed');
		}
	} catch (err) {
		console.warn('[Monaco] All clipboard copy methods failed:', err);
	}
}

/** Reads text from clipboard using modern API with fallback handling */
async function readFromClipboard(): Promise<string> {
	try {
		// Try modern clipboard API first
		if (navigator.clipboard?.readText) {
			return await navigator.clipboard.readText();
		}
	} catch (err) {
		console.warn('[Monaco] Clipboard read API failed:', err);
	}

	// For paste, we can't really fallback in a webview context
	// The user will need to use the context menu or VS Code's paste command
	return '';
}

export interface MonacoEditorHandle {
	editor: import('monaco-editor').editor.IStandaloneCodeEditor;
	monaco: typeof monaco;
}

/** Creates a new Monaco Editor instance with specified options and clipboard support */
export async function createEditor(
	container: HTMLElement,
	options: {
		value: string;
		language: string;
		readOnly?: boolean;
	}
): Promise<MonacoEditorHandle> {
	const monacoApi = await ensureMonaco();
	const editor = monacoApi.editor.create(container, {
		value: options.value,
		language: options.language,
		theme: currentTheme,
		minimap: { enabled: false },
		scrollBeyondLastLine: false,
		wordWrap: 'on',
		automaticLayout: true,
		fontSize: 14,
		lineNumbers: 'on',
		folding: false,
		scrollbar: {
			verticalScrollbarSize: 8,
			horizontalScrollbarSize: 8
		},
		tabSize: 2,
		readOnly: Boolean(options.readOnly),
		// Explicitly enable clipboard and context menu support
		links: true,
		contextmenu: true,
		// Enable multi-cursor support which also helps with paste
		multiCursorModifier: 'alt',
		// Ensure keyboard shortcuts are enabled
		accessibilitySupport: 'auto',
		// Allow the editor to handle standard editing commands
		quickSuggestions: false,
		// Disable some features that might interfere in webview
		parameterHints: { enabled: false },
		hover: { enabled: false }
	});

	// Register clipboard actions for webview compatibility
	setupWebviewClipboard(editor, monacoApi);

	try {
		// Disable validation for TypeScript/JavaScript
		if (monacoApi.languages.typescript) {
			monacoApi.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
				noSemanticValidation: true,
				noSyntaxValidation: true,
				noSuggestionDiagnostics: true
			});
			monacoApi.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
				noSemanticValidation: true,
				noSyntaxValidation: true,
				noSuggestionDiagnostics: true
			});
		}

		// Disable validation for JSON
		if (monacoApi.languages.json) {
			monacoApi.languages.json.jsonDefaults.setDiagnosticsOptions({
				validate: false,
				allowComments: true,
				schemas: [],
				enableSchemaRequest: false
			});
		}

		// Disable validation for CSS
		if (monacoApi.languages.css) {
			monacoApi.languages.css.cssDefaults.setOptions({
				validate: false
			});
			monacoApi.languages.css.scssDefaults.setOptions({
				validate: false
			});
			monacoApi.languages.css.lessDefaults.setOptions({
				validate: false
			});
		}

		// Disable validation for HTML
		if (monacoApi.languages.html) {
			monacoApi.languages.html.htmlDefaults.setOptions({
				suggest: {
					html5: false,
					angular1: false,
					ionic: false
				}
			});
		}
	} catch (error) {
		console.warn('[TrainingRecordForm] Failed to configure language diagnostics:', error);
	}

	return { editor, monaco: monacoApi };
}
