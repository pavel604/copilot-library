import './settingsViewElement';

const existing = document.querySelector('settings-view');
if (!existing) {
	const app = document.createElement('settings-view');
	document.body.appendChild(app as unknown as HTMLElement);
}