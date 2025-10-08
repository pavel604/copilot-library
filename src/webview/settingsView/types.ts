export interface SettingsViewState {
	storagePath: string;
	isCustomStoragePath: boolean;
	configExists: boolean;
	configPath: string;
}

export interface WebviewMessageHandlers {
	postMessage(message: unknown): void;
}

export type SettingsMessage =
	| { type: 'openConfig' }
	| { type: 'selectStorageFolder' }
	| { type: 'ready' };