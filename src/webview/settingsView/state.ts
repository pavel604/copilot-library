import type { SettingsViewState } from './types';

export class SettingsViewStateManager {
	private state: SettingsViewState = {
		storagePath: '',
		isCustomStoragePath: false,
		configExists: false,
		configPath: ''
	};

	private listeners: Array<(state: SettingsViewState) => void> = [];

	public getState(): SettingsViewState {
		return { ...this.state };
	}

	public setState(newState: Partial<SettingsViewState>): void {
		this.state = { ...this.state, ...newState };
		this.notifyListeners();
	}

	public onStateChange(listener: (state: SettingsViewState) => void): () => void {
		this.listeners.push(listener);
		return () => {
			const index = this.listeners.indexOf(listener);
			if (index > -1) {
				this.listeners.splice(index, 1);
			}
		};
	}

	private notifyListeners(): void {
		this.listeners.forEach(listener => listener(this.getState()));
	}
}