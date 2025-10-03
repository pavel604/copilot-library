import { css, html, LitElement } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type { editor as MonacoEditor } from 'monaco-editor';
import { createEditor, type MonacoEditorHandle } from './monacoLoader';

const MIN_HEIGHT = 120;

@customElement('cs-monaco-editor')
export class CodeSnippetMonacoEditor extends LitElement {
	/** Disables Shadow DOM to allow Monaco Editor to work properly with global styles */
	createRenderRoot(): HTMLElement | DocumentFragment {
		return this;
	}

	static readonly styles = css`
		cs-monaco-editor {
			display: block;
		}

		cs-monaco-editor .editor-container {
			border-radius: 4px;
			min-height: ${MIN_HEIGHT}px;
			height: auto;
			overflow: hidden;
		}
	`;

	@property({ type: String })
	value = '';

	@property({ type: String })
	language = 'plaintext';

	@property({ type: Boolean, reflect: true })
	readonly = false;

	@property({ type: Boolean, reflect: true })
	collapsed = false;

	@state()
	private _error: string | null = null;

	private editor: MonacoEditor.IStandaloneCodeEditor | null = null;
	private monacoHandle: MonacoEditorHandle | null = null;
	private resizeObserver?: ResizeObserver;
	private layoutTimeout?: ReturnType<typeof setTimeout>;

	/** Renders the editor container with error handling or Monaco editor mount point */
	render() {
		return html`
			<div class="editor-container" part="container">
				${this._error
					? html`<div class="error" part="error">${this._error}</div>`
					: html`<div id="monaco" part="monaco-root"></div>`}
			</div>
		`;
	}

	/** Initializes Monaco Editor after the element is first rendered to the DOM */
	protected firstUpdated(): void {
		const container = this.renderRoot?.querySelector('#monaco') as HTMLElement;
		if (!container) {
			this._error = 'Unable to initialize editor container.';
			return;
		}

		createEditor(container, { 
			value: this.value, 
			language: this.language, 
			readOnly: this.readonly 
		})
		.then((handle) => {
			this.monacoHandle = handle;
			this.editor = handle.editor;
			this.registerListeners();
			this.layoutEditor();
		})
		.catch((error) => {
			console.error('[Monaco] Failed to initialize editor:', error);
			this._error = 'Failed to initialize Monaco Editor. Please refresh the page.';
		});
	}

	/** Sets up event listeners for content changes, focus handling, and resize observation */
	private registerListeners() {
		if (!this.editor) {
			return;
		}

		// Listen for content changes
		this.editor.onDidChangeModelContent(() => {
			const currentValue = this.editor?.getValue() ?? '';
			this.value = currentValue;
			this.dispatchEvent(new CustomEvent('value-change', { 
				detail: currentValue, 
				bubbles: true, 
				composed: true 
			}));
			this.layoutEditor();
		});

		// Focus handling to ensure clipboard operations work
		this.editor.onDidFocusEditorWidget(() => {
			// Ensure the editor DOM node is focused for clipboard operations
			const domNode = this.editor?.getDomNode();
			if (domNode && document.activeElement !== domNode) {
				domNode.focus();
			}
		});

		// Set up resize observer for layout updates
		this.resizeObserver = new ResizeObserver(() => {
			// Debounce the layout calls
			if (this.layoutTimeout) {
				clearTimeout(this.layoutTimeout);
			}
			this.layoutTimeout = setTimeout(() => this.layoutEditor(), 100);
		});
		
		const container = this.renderRoot?.querySelector('.editor-container');
		if (container) {
			this.resizeObserver.observe(container);
		}
	}

	/** Handles property changes and updates Monaco Editor configuration accordingly */
	protected updated(changed: Map<string, unknown>): void {
		if (!this.editor) {
			return;
		}

		if (changed.has('value')) {
			const incoming = this.value ?? '';
			const current = this.editor.getValue();
			if (current !== incoming) {
				// Update editor without triggering change events
				const model = this.editor.getModel();
				if (model) {
					model.setValue(incoming);
				}
				this.layoutEditor();
			}
		}

		if (changed.has('language') && this.language) {
			const model = this.editor.getModel();
			if (model && this.monacoHandle) {
				this.monacoHandle.monaco.editor.setModelLanguage(model, this.language);
			}
		}

		if (changed.has('readonly')) {
			this.editor.updateOptions({ readOnly: this.readonly });
		}

		if (changed.has('collapsed')) {
			this.layoutEditor();
		}
	}

	/** Calculates and applies appropriate height based on content and triggers Monaco layout */
	private layoutEditor() {
		if (!this.editor) {
			return;
		}

		const container = this.renderRoot?.querySelector('.editor-container') as HTMLElement;
		const monacoRoot = this.renderRoot?.querySelector('#monaco') as HTMLElement;
		if (!container || !monacoRoot) {
			return;
		}

		// Get exact line height from Monaco Editor configuration
		const model = this.editor.getModel();
		if (model && this.monacoHandle) {
			const lineCount = model.getLineCount();
			
			// Get the actual line height from Monaco Editor
			// Use the font size and calculate line height (Monaco typically uses 1.2-1.4x font size)
			const fontSize = this.editor.getOption(this.monacoHandle.monaco.editor.EditorOption.fontSize) || 14;
			const lineHeight = Math.ceil(fontSize * 1.35); // Monaco's typical line height ratio
			
			const padding = 20; // Add some padding for scrollbars and margins
			
			let contentHeight: number;
			if (this.collapsed && lineCount > 10) {
				// When collapsed, limit to 10 lines
				contentHeight = Math.max(MIN_HEIGHT, 10 * lineHeight + padding);
			} else {
				// Normal behavior - adjust to content
				contentHeight = Math.max(MIN_HEIGHT, lineCount * lineHeight + padding);
			}
			
			container.style.height = `${contentHeight}px`;
			monacoRoot.style.height = `${contentHeight}px`;
		}

		this.editor.layout();
	}

	/** Cleans up resources when the element is removed from the DOM */
	disconnectedCallback(): void {
		super.disconnectedCallback();
		if (this.layoutTimeout) {
			clearTimeout(this.layoutTimeout);
		}
		this.editor?.dispose();
		this.resizeObserver?.disconnect();
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'cs-monaco-editor': CodeSnippetMonacoEditor;
	}
}