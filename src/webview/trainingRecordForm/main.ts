// Configure Monaco Editor environment for webviews
// @ts-ignore - MonacoEnvironment is a global configuration for Monaco
self.MonacoEnvironment = {
	getWorkerUrl: function (_workerId: any, label: any) {
		// In VS Code webviews, we can't use web workers, but we can provide
		// a fallback that disables worker-based features
		return 'data:application/javascript;charset=utf-8,' + encodeURIComponent(`
			self.MonacoEnvironment = { 
				baseUrl: 'data:text/javascript;base64,',
				getWorkerUrl: function() { return null; }
			};
			// Disable worker-based features
			importScripts = function() {};
		`);
	}
};

import './monacoEditorElement';
import './trainingRecordFormElement';

const existing = document.querySelector('training-record-form');
if (!existing) {
	const app = document.createElement('training-record-form');
	document.body.appendChild(app as unknown as HTMLElement);
}
