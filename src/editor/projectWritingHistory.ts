import { history, invertedEffects, isolateHistory, redo, undo, undoDepth } from '@codemirror/commands';
import { Annotation, EditorState, Facet, StateEffect, Transaction, type ChangeSet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

const token = Annotation.define<symbol>();
const historyMember = StateEffect.define<symbol>();
const routeHistory = Facet.define<(redo: boolean) => boolean>();

interface Step {
  token: symbol;
  files: readonly string[];
  typing: boolean;
}

/** CodeMirror owns changes and selections; this list orders their groups across files. */
export class ProjectWritingHistory {
  private steps: Step[] = [];
  private cursor = 0;

  clear() { this.steps = []; this.cursor = 0; }

  renameFiles(resolvePath: (file: string) => string) {
    this.steps = this.steps.map(step => ({ ...step, files: step.files.map(resolvePath) }));
  }

  canJoin(file: string) {
    const previous = this.steps[this.cursor - 1];
    return this.cursor === this.steps.length && previous?.typing === true && previous.files[0] === file;
  }

  record(file: string, transaction: Transaction) {
    const member = transaction.annotation(token);
    if (!member || !transaction.docChanged) return;
    const joined = this.canJoin(file) && undoDepth(transaction.startState) === undoDepth(transaction.state);
    this.append({ token: member, files: [file], typing: true }, joined ? this.cursor - 1 : this.cursor);
  }

  recordGroup(member: symbol, files: readonly string[]) {
    if (files.length) this.append({ token: member, files, typing: false });
  }

  private append(step: Step, at = this.cursor) {
    // Each file's CodeMirror history retains at least 100 change groups.
    this.steps = [...this.steps.slice(0, at), step].slice(-100);
    this.cursor = this.steps.length;
  }

  getStep(redo: boolean) { return this.steps[redo ? this.cursor : this.cursor - 1]; }

  advance(redo: boolean) { this.cursor += redo ? 1 : -1; }
}

const historyMembers = invertedEffects.of(transaction => {
  const member = transaction.annotation(token);
  if (member) return [historyMember.of(member)];
  // CodeMirror calls inversion again during undo and redo. Keep the same
  // identities so a stale branch can never replay a different change group.
  return transaction.effects.filter(effect => effect.is(historyMember));
});

export function projectFileHistory(canJoin: () => boolean, route: (redo: boolean) => boolean) {
  return [
    history({ joinToEvent: (_transaction, adjacent) => adjacent && canJoin() }),
    historyMembers,
    routeHistory.of(route),
    EditorState.transactionExtender.of(transaction => {
      if (!transaction.docChanged || transaction.annotation(token) || transaction.annotation(Transaction.addToHistory) === false
        || transaction.isUserEvent('undo') || transaction.isUserEvent('redo')) return null;
      return { annotations: token.of(Symbol()) };
    }),
  ];
}

export function runWritingHistory(view: EditorView, redoing: boolean) {
  return view.state.facet(routeHistory)[0]?.(redoing) || (redoing ? redo(view) : undo(view));
}

export function detachedHistoryState(doc: string) {
  return EditorState.create({ doc, extensions: [history(), historyMembers] });
}

export function projectEdit(state: EditorState, changes: ChangeSet, member: symbol) {
  return state.update({ changes, annotations: [token.of(member), isolateHistory.of('full')], filter: false });
}

export function historyTransaction(state: EditorState, step: Step, redoing: boolean): Transaction | undefined {
  let transaction: Transaction | undefined;
  (redoing ? redo : undo)({ state, dispatch: change => { transaction = change; } });
  return transaction?.effects.some(effect => effect.is(historyMember) && effect.value === step.token)
    ? transaction : undefined;
}
