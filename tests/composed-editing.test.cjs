'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript');
const { ChangeSet, EditorState, StateEffect, Transaction } = require('@codemirror/state');
const { history, undo } = require('@codemirror/commands');
function load(name) {
  const file = path.join(__dirname, '../src/editor', name + '.ts'), context = { exports: {}, require };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context, { filename: file });
  return context.exports;
}
const { composedEditorHandle, guardWritingChanges, externalWritingUpdate } = load('composedEditing');

test('composed commands follow focus, while captured edits and file rebases retain their owner', () => {
  const calls = [];
  const editor = file => ({ getPath: () => file, getContent: () => file + ' content', insert: value => calls.push([file, 'insert', value]), applyWriting: target => { calls.push([file, 'apply', target.id]); return true; }, applyProjectChanges: change => calls.push([file, 'rebase', change]), getSession: () => file + ' state', restorePosition: point => calls.push([file, 'restore', point.head]) });
  const main = editor('main'), a = editor('a'), b = editor('b'), files = new Map([['main', main], ['a', a], ['b', b]]);
  let active = main;
  const surface = composedEditorHandle(() => main, () => active, file => files.get(file) || null);
  active = a; assert.equal(surface.getPath(), 'a'); surface.insert('typing');
  active = b; assert.equal(surface.getContent(), 'b content');
  assert.equal(surface.applyWriting({ file: 'a', id: 'anchor' }, 'replacement'), true);
  surface.applyProjectChanges('labels', 'main'); surface.restorePosition({ file: 'a', head: 4 });
  assert.equal(surface.getSession('main'), 'main state');
  files.delete('a'); assert.equal(surface.applyWriting({ file: 'a', id: 'obsolete' }, 'replacement'), false);
  assert.equal(surface.getSession('a'), null);
  assert.deepEqual(calls, [['a', 'insert', 'typing'], ['a', 'apply', 'anchor'], ['main', 'rebase', 'labels'], ['a', 'restore', 4]]);
});

test('a stale embedded transaction cannot overwrite a newer buffer or contaminate undo', () => {
  let buffer = 'Original';
  let state = EditorState.create({ doc: buffer, extensions: [history(), guardWritingChanges(source => source === buffer)] });
  buffer = 'External update';
  const stale = state.update({ changes: { from: 0, to: state.doc.length, insert: 'Stale replacement' }, userEvent: 'input' });
  assert.equal(stale.docChanged, false); state = stale.state;
  state = state.update({ changes: { from: 0, to: state.doc.length, insert: buffer }, annotations: [externalWritingUpdate.of(true), Transaction.addToHistory.of(false)] }).state;
  state = state.update({ changes: { from: state.doc.length, insert: ' typed' }, userEvent: 'input' }).state;
  buffer = state.doc.toString(); assert.equal(buffer, 'External update typed');
  assert.equal(undo({ state, dispatch: transaction => { state = transaction.state; } }), true);
  assert.equal(state.doc.toString(), 'External update');
});

test('nested file positions use the outer paper scroll container', () => {
  const { writingScrollDOM } = load('writingSession');
  const outer = { parentElement: { closest: () => null } }, inner = { parentElement: { closest: () => outer } };
  const view = { dom: { parentElement: { closest: () => inner } }, scrollDOM: {} };
  assert.equal(writingScrollDOM(view), outer);
  assert.equal(writingScrollDOM({ dom: { parentElement: null }, scrollDOM: inner }), inner);
});

const { detachedHistoryState, historyTransaction, projectEdit, projectFileHistory, ProjectWritingHistory } = load('projectWritingHistory');

function projectHistoryFixture() {
  const history = new ProjectWritingHistory();
  const states = new Map();
  const open = (file, doc = '') => {
    const extensions = projectFileHistory(() => history.canJoin(file), () => true);
    const cached = states.get(file);
    states.set(file, cached ? cached.update({ effects: StateEffect.reconfigure.of(extensions) }).state : EditorState.create({ doc, extensions }));
  };
  const edit = (file, insert, time) => {
    const state = states.get(file);
    const transaction = state.update({ changes: { from: state.doc.length, insert }, userEvent: 'input.type', annotations: Transaction.time.of(time) });
    states.set(file, transaction.state);
    history.record(file, transaction);
  };
  const replay = (redo = false) => {
    const step = history.getStep(redo);
    if (!step) return null;
    const transactions = step.files.map(file => [file, historyTransaction(states.get(file), step, redo)]);
    assert.ok(transactions.every(([, transaction]) => transaction), 'every file can replay the expected CodeMirror group');
    for (const [file, transaction] of transactions) states.set(file, transaction.state);
    history.advance(redo);
    return [...step.files];
  };
  return { history, states, open, edit, replay, text: file => states.get(file).doc.toString() };
}

test('the project history splits adjacent typing across file switches and clears cross-file redo on new input', () => {
  const { open, edit, replay, text } = projectHistoryFixture();
  open('a'); open('b');
  edit('a', 'a', 1000); edit('a', 'b', 1010); edit('b', 'x', 1020); edit('a', 'c', 1030);
  assert.deepEqual(replay(), ['a']); assert.equal(text('a'), 'ab');
  assert.deepEqual(replay(), ['b']); assert.equal(text('b'), '');
  assert.deepEqual(replay(), ['a']); assert.equal(text('a'), '');
  assert.equal(replay(), null);
  assert.deepEqual(replay(true), ['a']); assert.equal(text('a'), 'ab');
  edit('a', 'd', 1040);
  assert.equal(replay(true), null); assert.equal(text('b'), '');
  assert.deepEqual(replay(), ['a']); assert.equal(text('a'), 'ab');
});

test('moving a file remaps both sides of project history without replacing its CodeMirror groups', () => {
  const { history, states, open, edit, replay, text } = projectHistoryFixture();
  open('old/a'); edit('old/a', 'a', 1000); edit('old/a', 'b', 2000);
  replay();
  states.set('new/a', states.get('old/a')); states.delete('old/a');
  history.renameFiles(file => file.replace('old/', 'new/'));
  open('new/a');
  assert.deepEqual(replay(true), ['new/a']); assert.equal(text('new/a'), 'ab');
  assert.deepEqual(replay(), ['new/a']); assert.equal(text('new/a'), 'a');
  assert.deepEqual(replay(), ['new/a']); assert.equal(text('new/a'), '');
});

test('grouped edits undo across unopened files while preserving older typing and rejecting mismatched history', () => {
  const { history, states, open, edit, replay, text } = projectHistoryFixture();
  open('a'); edit('a', 'old', 1000);
  states.set('b', detachedHistoryState('old reference'));
  const member = Symbol();
  for (const file of ['a', 'b']) {
    const state = states.get(file);
    states.set(file, projectEdit(state, ChangeSet.of({ from: 0, to: 3, insert: 'new' }, state.doc.length), member).state);
  }
  history.recordGroup(member, ['a', 'b']);
  open('b'); edit('b', '!', 1010);
  assert.deepEqual(replay(), ['b']);
  assert.deepEqual(replay(), ['a', 'b']); assert.equal(text('a'), 'old'); assert.equal(text('b'), 'old reference');
  assert.deepEqual(replay(), ['a']); assert.equal(text('a'), '');
  assert.deepEqual(replay(true), ['a']); assert.equal(text('a'), 'old');
  assert.equal(historyTransaction(states.get('a'), { token: Symbol() }, true), undefined);
  assert.deepEqual(replay(true), ['a', 'b']); assert.equal(text('a'), 'new'); assert.equal(text('b'), 'new reference');
  assert.deepEqual(replay(true), ['b']); assert.equal(text('b'), 'new reference!');
});
