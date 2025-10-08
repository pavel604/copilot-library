import type { SettingsMessage, WebviewMessageHandlers } from './types';
import { SettingsViewStateManager } from './state';

declare const acquireVsCodeApi: () => WebviewMessageHandlers;

class SettingsViewElement extends HTMLElement {
	private stateManager = new SettingsViewStateManager();
	private vscode = acquireVsCodeApi();

	connectedCallback() {
		this.render();
		this.setupEventListeners();
		
		// Notify extension that webview is ready
		this.vscode.postMessage({ type: 'ready' });

		// Listen for state changes
		this.stateManager.onStateChange(() => {
			this.render();
		});
	}

	private setupEventListeners() {
		// Listen for messages from the extension
		window.addEventListener('message', event => {
			const message = event.data;
			if (message.type === 'updateState') {
				this.stateManager.setState(message.state);
			}
		});
	}

	private render() {
		const state = this.stateManager.getState();
		
		this.innerHTML = `
			<div class="settings-container">
				<div class="settings-header">
					<h1>
						<span class="codicon codicon-settings-gear"></span>
						Copilot Library Settings
					</h1>
				</div>
				
				<div class="settings-content">
					<div class="settings-section">
						<h2>Storage Configuration</h2>
						<div class="setting-item">
							<label>Current Storage Path:</label>
							<div class="storage-path">
								<code>${state.storagePath}</code>
								<span class="storage-type">${state.isCustomStoragePath ? '(Custom)' : '(Default)'}</span>
							</div>
							<p class="setting-description">
								${state.isCustomStoragePath 
									? 'You are using a custom storage location. Change this in VS Code settings.' 
									: 'You are using the default extension storage. You can set a custom path in VS Code settings for cloud sync.'}
							</p>
							<div class="button-group">
								<button class="primary-button" id="select-storage-btn">
									<span class="codicon codicon-folder-opened"></span>
									Select Storage Folder
								</button>
							</div>
						</div>
					</div>

					<div class="settings-section">
						<h2>Extension Configuration</h2>
						<div class="setting-item">
							<p class="setting-description">
								Configure metadata field definitions and other customization options for the extension.
							</p>
							<button class="primary-button" id="open-config-btn">
								<span class="codicon codicon-edit"></span>
								Edit Extension Config
							</button>
						</div>
					</div>
				</div>
			</div>
		`;

		this.setupButtonListeners();
	}

	private setupButtonListeners() {
		const openConfigBtn = this.querySelector('#open-config-btn');
		const selectStorageBtn = this.querySelector('#select-storage-btn');

		openConfigBtn?.addEventListener('click', () => {
			this.sendMessage({ type: 'openConfig' });
		});

		selectStorageBtn?.addEventListener('click', () => {
			this.sendMessage({ type: 'selectStorageFolder' });
		});
	}

	private sendMessage(message: SettingsMessage) {
		this.vscode.postMessage(message);
	}
}

customElements.define('settings-view', SettingsViewElement);