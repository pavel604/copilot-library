import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

import {
	extractUriFromArgs,
	shouldPreferEditorSelection
} from '../extension';

const createUri = (fileName: string): vscode.Uri => {
	const filePath = path.join(__dirname, fileName);
	return vscode.Uri.file(filePath);
};

const createSelection = (start: [number, number], end: [number, number]): vscode.Selection => {
	const [startLine, startCharacter] = start;
	const [endLine, endCharacter] = end;
	return new vscode.Selection(
		new vscode.Position(startLine, startCharacter),
		new vscode.Position(endLine, endCharacter)
	);
};

const createEditorStub = (
	uri: vscode.Uri,
	selection: vscode.Selection
): vscode.TextEditor => {
	const documentStub = { uri } as unknown as vscode.TextDocument;
	return {
		document: documentStub,
		selection
	} as unknown as vscode.TextEditor;
};

suite('Command helper utilities', () => {
	test('extractUriFromArgs returns direct uri argument', () => {
		const uri = createUri('direct.ts');
		const result = extractUriFromArgs([uri]);
		assert.strictEqual(result?.toString(), uri.toString());
	});

	test('extractUriFromArgs returns first uri within array argument', () => {
		const target = createUri('array.ts');
		const other = createUri('other.ts');
		const result = extractUriFromArgs([[target, other]]);
		assert.strictEqual(result?.toString(), target.toString());
	});

	test('extractUriFromArgs returns resourceUri from object argument', () => {
		const target = createUri('resource.ts');
		const result = extractUriFromArgs([{ resourceUri: target }]);
		assert.strictEqual(result?.toString(), target.toString());
	});

	test('shouldPreferEditorSelection is false when selection belongs to different file', () => {
		const editorUri = createUri('editor.ts');
		const clickedUri = createUri('explorer.ts');
		const editor = createEditorStub(editorUri, createSelection([0, 0], [0, 5]));
		const result = shouldPreferEditorSelection(editor, clickedUri);
		assert.strictEqual(result, false);
	});

	test('shouldPreferEditorSelection is true when selection matches clicked file', () => {
		const sharedUri = createUri('shared.ts');
		const editor = createEditorStub(sharedUri, createSelection([1, 0], [1, 3]));
		const result = shouldPreferEditorSelection(editor, sharedUri);
		assert.strictEqual(result, true);
	});

	test('shouldPreferEditorSelection is true when no resource is provided but selection exists', () => {
		const editorUri = createUri('selection-only.ts');
		const editor = createEditorStub(editorUri, createSelection([2, 0], [2, 4]));
		const result = shouldPreferEditorSelection(editor, undefined);
		assert.strictEqual(result, true);
	});

	test('shouldPreferEditorSelection is false when selection is empty', () => {
		const editorUri = createUri('empty.ts');
		const emptySelection = createSelection([0, 0], [0, 0]);
		const editor = createEditorStub(editorUri, emptySelection);
		const result = shouldPreferEditorSelection(editor, undefined);
		assert.strictEqual(result, false);
	});
});
