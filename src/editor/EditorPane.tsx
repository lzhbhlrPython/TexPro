import { stableViewport } from './stableViewport';
import { applyExternalEdits } from './externalEdits';
import { extensionCompletionSource, extensionHover } from './extensionProviders';
import { labelAt, textChange } from '../lib/labelRename';
import { msg, useI18n } from '../i18n';
import { smartInput } from './smartInput';
import { prosePosition, TEX_CLIPBOARD } from '../lib/writingFormats';
import { rememberWritingPosition, resumePosition } from '../lib/writingResume';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Compartment, EditorState, Prec, StateEffect, StateField, Transaction, ChangeSet, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
  rectangularSelection,
  crosshairCursor,
  Decoration,
  type DecorationSet,
} from '@codemirror/view';
import { canRedoSelection, canUndoSelection, cursorLineDown, cursorLineUp, defaultKeymap, indentWithTab, isolateHistory, redoSelection, selectLineDown, selectLineUp, undoSelection } from '@codemirror/commands';
import { projectFileHistory, runWritingHistory } from './projectWritingHistory';
import { moveWritingContent } from '../lib/writingStructure';
import { writingReview, reviewWriting } from './writingReview';
import { WritingReviewBar } from '../components/WritingReviewBar';
import { writingFeedback, writingDiagnostics } from './writingFeedback';
import { writingPosition, restoreWritingPosition, type WritingPosition, type WritingSessions } from './writingSession';
import { toggleWritingNote, type WritingNote } from '../lib/writingNotes';
import { parseWritingAids, writingPositionAllowed } from '../../electron/services/writing-aids-core.mjs';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { Bold, Code2, Italic, Link2, Quote, Sigma, Check, X, MessageSquare } from 'lucide-react';
import {
  autocompletion,
  acceptCompletion,
  closeBrackets,
  completionStatus,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
} from '@codemirror/language';
import { linter, lintGutter, lintKeymap, setDiagnostics } from '@codemirror/lint';
import type { Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { latexLanguage } from './latexLanguage';
import { makeLatexCompletionSource } from './completions';
import { editorHighlighting, editorTheme } from './theme';
import { writingReferenceHover } from './referenceSupport';
import { completionAppearance, completionTheme } from './completionAppearance';
import { composingWriting, leaveWritingBlock, stableWritingInput } from './writing';
import { enterWritingTable } from './tableWidget';
import { applyWriting, rememberWriting, restoreWriting, writingTargets, type WritingTarget } from './writingTargets';
import { ensureTexPackages, texDocumentStart, applyLayoutPreamble } from '../lib/texDocument';
import { focusMode, typewriterMode, visualLatex, refreshWritingPreview, type VisualContext } from './visual';
import type { CursorInfo, Diagnostic, ProjectSymbols, Settings, SourceJump } from '../types';
import type { ProjectWritingContext } from '../lib/writingEngine/project';
import { dirname } from '../lib/latex';
import { findSpellingIssues } from '../lib/spellcheck';
import { smartPaste } from '../lib/pasteCleaner';
import { externalWritingUpdate, guardWritingChanges, type IncludedEditorHost } from './composedEditing';

export interface EditorHandle {
  getDocumentIdentity: () => object | null;
  selectRange: (from: number, to: number) => void;
  renameLabel: () => void;
  applyProjectChanges: (changes: ChangeSet, file?: string) => void;
  applyExtensionEdits: (source: string, edits: Array<{ from: number; to: number; insert: string }>) => boolean;
  getSession: (file?: string) => import('./writingSession').WritingSession | null;
  dispatchHistory: (transaction: Transaction, file?: string) => void;
  focusHistory: (file?: string) => void;
  leaveNote: () => void;
  toggleNote: (note: WritingNote) => boolean;
  moveContent: (direction: -1 | 1) => boolean;
  toggleReview: () => void;
  getPosition: () => WritingPosition | null;
  restorePosition: (point: WritingPosition) => void;
  getPath: () => string;
  getContent: () => string;
  gotoLine: (line: number, column?: number) => void;
  insert: (template: string) => void;
  insertLiteral: (text: string, range?: { from: number; to: number }) => void;
  getSelectionRange: () => { from: number; to: number };
  captureWriting: (range?: { from: number; to: number }) => WritingTarget | null;
  applyWriting: (target: WritingTarget, text: string, cursor?: number) => boolean;
  restoreWriting: (target: WritingTarget) => void;
  ensurePackages: (packages: string[]) => void;
  wrapSelection: (before: string, after: string) => void;
  getSelection: () => string;
  focus: () => void;
  undo: () => void;
  redo: () => void;
  scrollToBottom: () => void;
  ensurePackage: (name: string) => void;
  applyLayout: (options: { documentClassOptions: string; preambleBlock: string }) => void;
  insertBeforeEndDocument: (text: string) => void;
  replaceRange: (from: number, to: number, text: string) => void;
  replaceAll: (text: string) => void;
  replaceSelection: (text: string) => void;
  applyBibliography: (options: { mode: 'bibtex' | 'biblatex'; bibPath: string; style: string }) => void;
  applyModules: (files: string[]) => void;
  applyToc: (options: { enabled: boolean; depth: number; numbered: boolean }) => void;
}

export interface EditorPaneProps {
  path: string;
  value: string;
  savedContent: string;
  sessions: WritingSessions;
  diagnosticsStale: boolean;
  root: string;
  mainText?: string;
  writingContext?: ProjectWritingContext;
  writingComposition?: import('../lib/writingEngine/includes').WritingComposition;
  nativeWriting?: import('../lib/writingEngine/native').NativeWritingProjection;
  settings: Settings;
  symbols: ProjectSymbols;
  diagnostics: Diagnostic[];
  readSource: (file: string) => Promise<string>;
  onRenameLabel: (before: string, after: string) => Promise<number>;
  onProjectHistory: (redo: boolean) => boolean;
  canJoinHistory: (file: string) => boolean;
  onHistoryTransactions: (file: string, transactions: readonly Transaction[]) => void;
  onChange: (value: string, before: string) => void;
  inclusionHost?: IncludedEditorHost;
  embedded?: boolean;
  ancestry?: string[];
  onFocus?: () => void;
  isActive?: () => boolean;
  canEdit?: (source: string) => boolean;
  onWritingArrow?: (direction: -1 | 1, vertical: boolean) => boolean;
  onCompositionChange?: (composing: boolean) => void;
  onCursor: (cursor: CursorInfo) => void;
  onSave: () => void;
  onCompile: () => void;
  onPalette: () => void;
  onForwardSync: () => void;
  onPasteImage?: (file: File) => void;
  onDropFiles?: (files: File[]) => void;
  spellWords?: Set<string>;
  gotoRequest?: SourceJump | null;
  collabExtension?: Extension | null;
}

function insertText(view: EditorView, template: string) {
  const marker = template.indexOf('|');
  const text = marker >= 0 ? template.slice(0, marker) + template.slice(marker + 1) : template;
  const selection = view.state.selection.main;
  const anchor = selection.from + (marker >= 0 ? marker : text.length);
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: text },
    selection: { anchor },
    scrollIntoView: true,
  });
  view.focus();
}

function wrapText(view: EditorView, before: string, after: string) {
  const selection = view.state.selection.main;
  if (selection.empty) {
    const text = before + after;
    view.dispatch({
      changes: { from: selection.from, insert: text },
      selection: { anchor: selection.from + before.length },
      scrollIntoView: true,
    });
  } else {
    const selected = view.state.sliceDoc(selection.from, selection.to);
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: before + selected + after },
      selection: { anchor: selection.from + before.length, head: selection.from + before.length + selected.length },
      scrollIntoView: true,
    });
  }
  view.focus();
}

function moveContent(view: EditorView, direction: -1 | 1) {
  if (view.composing) return false;
  const change = moveWritingContent(view.state.doc.toString(), view.state.selection.main.head, direction);
  if (!change) return false;
  view.dispatch({ changes: { from: change.from, to: change.to, insert: change.insert }, selection: { anchor: change.anchor }, annotations: isolateHistory.of('full'), scrollIntoView: true });
  view.focus(); return true;
}

function moveWritingLine(view: EditorView, direction: -1 | 1, enter?: EditorPaneProps['onWritingArrow']) {
  if (view.composing) return false;
  const status = completionStatus(view.state);
  if (status === 'active' || status === 'pending') return false;
  return !!enter?.(direction, true) || moveLogicalLine(view, direction, false);
}

function moveLogicalLine(view: EditorView, direction: 1 | -1, select: boolean): boolean {
  if (view.composing) return false;
  const status = completionStatus(view.state);
  if (status === 'active' || status === 'pending') return false;
  const before = view.state.selection.main;
  const beforeLine = view.state.doc.lineAt(before.head);
  const command = select
    ? direction > 0 ? selectLineDown : selectLineUp
    : direction > 0 ? cursorLineDown : cursorLineUp;
  if (!command(view)) return false;
  const after = view.state.selection.main;
  const afterLine = view.state.doc.lineAt(after.head);
  const skipped = Math.abs(afterLine.number - beforeLine.number) > 1;
  if (!skipped) return true;
  const targetNumber = Math.max(1, Math.min(view.state.doc.lines, beforeLine.number + direction));
  const target = view.state.doc.line(targetNumber);
  const column = before.head - beforeLine.from;
  const head = Math.min(target.to, target.from + Math.min(column, target.length));
  view.dispatch({
    selection: select ? { anchor: before.anchor, head } : { anchor: head },
    scrollIntoView: true,
  });
  return true;
}

const flashEffect = StateEffect.define<number>();

const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(flashEffect)) continue;
      if (effect.value < 1) {
        next = Decoration.none;
      } else {
        const line = transaction.state.doc.line(
          Math.max(1, Math.min(transaction.state.doc.lines, effect.value)),
        );
        next = Decoration.set([Decoration.line({ class: 'cm-flash-line' }).range(line.from)]);
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const EditorPane = forwardRef<EditorHandle, EditorPaneProps>(function EditorPane(props, ref) {
  const { language } = useI18n();
  const [renaming, setRenaming] = useState<{ before: string; value: string; error: string; busy: boolean } | null>(null);
  const [resumeMemo] = useState(() => parseWritingAids(props.value, props.path).memos.filter(memo => !memo.done && memo.text.trim()).at(-1));
  const [memoDismissed, setMemoDismissed] = useState(false);
  const liveResumeMemo = resumeMemo && parseWritingAids(props.value, props.path).memos.find(memo => !memo.done && memo.text === resumeMemo.text);
  const startRename = (key?: string) => {
    const view = viewRef.current; if (!view || view.composing) return;
    const before = key || labelAt(view.state.doc.toString(), view.state.selection.main.head);
    if (before) setRenaming({ before, value: before, error: '', busy: false });
  };
  const plainPasteUntil = useRef(0);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const dispatchingHistory = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;
  const focusView = (view: EditorView | null) => {
    if (!view) return;
    propsRef.current.onFocus?.(); view.focus();
  };
  const mainPreamble = props.writingContext?.preamble ?? props.mainText?.slice(0, texDocumentStart(props.mainText)?.to ?? props.mainText.length);
  const visualRef = useRef<VisualContext>({
    filePath: props.path,
    projectRoot: props.root,
    engine: props.settings.engine,
    collapsePreamble: props.settings.collapsePreamble,
    preamble: mainPreamble,
    project: props.writingContext,
    native: props.nativeWriting,
    composition: props.writingComposition,
    inclusionHost: props.inclusionHost,
    ancestry: props.ancestry,
  });
  visualRef.current = {
    filePath: props.path,
    projectRoot: props.root,
    engine: props.settings.engine,
    collapsePreamble: props.settings.collapsePreamble,
    preamble: mainPreamble,
    project: props.writingContext,
    native: props.nativeWriting,
    composition: props.writingComposition,
    inclusionHost: props.inclusionHost,
    ancestry: props.ancestry,
  };
  const symbolsRef = useRef({
    symbols: props.symbols,
    filePath: props.path,
    root: props.root,
  });
  symbolsRef.current = {
    symbols: props.symbols,
    filePath: props.path,
    root: props.root,
  };
  const spellWordsRef = useRef(props.spellWords || new Set<string>());
  spellWordsRef.current = props.spellWords || new Set<string>();

  const compartments = useRef({
    visual: new Compartment(),
    focus: new Compartment(),
    typewriter: new Compartment(),
    lineNumbers: new Compartment(),
    collab: new Compartment(),
  }).current;
  const completionSource = useRef(makeLatexCompletionSource(() => symbolsRef.current)).current;
  const cursorFrame = useRef(0);
  const [selectionBubble, setSelectionBubble] = useState<{ from: number; to: number; left: number; top: number } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const bubbleFrame = useRef(0);
  const scheduleBubble = (view: EditorView) => {
    if (bubbleFrame.current) cancelAnimationFrame(bubbleFrame.current);
    bubbleFrame.current = requestAnimationFrame(() => {
      bubbleFrame.current = 0;
      const selection = view.state.selection.main;
      if (selection.empty || !view.hasFocus) {
        setSelectionBubble(null);
        return;
      }
      const start = view.coordsAtPos(selection.from);
      const end = view.coordsAtPos(selection.to);
      if (!start || !end) {
        setSelectionBubble(null);
        return;
      }
      setSelectionBubble({
        from: selection.from,
        to: selection.to,
        left: Math.max(12, Math.min(window.innerWidth - 286, (start.left + end.right) / 2 - 132)),
        top: Math.max(10, start.top - 40),
      });
    });
  };
  const [state] = useState(() => {
    const extensions: Extension[] = [
      guardWritingChanges(source => propsRef.current.canEdit?.(source) ?? true),
      ...(props.embedded ? [EditorView.theme({
        '&': { height: 'auto' },
        '.cm-scroller': { overflow: 'visible', padding: '0', lineHeight: 'inherit' },
        '.cm-content': { padding: '0', margin: '0', maxWidth: 'none' },
      })] : []),
      extensionHover,
        compartments.lineNumbers.of(props.settings.showLineNumbers && !props.embedded ? lineNumbers() : []),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        projectFileHistory(
          () => !!propsRef.current.collabExtension || propsRef.current.canJoinHistory(props.path),
          redo => propsRef.current.onProjectHistory(redo),
        ),
        Prec.high(EditorView.domEventHandlers({
          beforeinput(event, view) {
            if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return false;
            event.preventDefault();
            if (!view.composing) runWritingHistory(view, event.inputType === 'historyRedo');
            return true;
          },
        })),
        writingTargets,
        stableWritingInput,
        stableViewport,
        writingReview,
        writingFeedback,
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        rectangularSelection(),
        crosshairCursor(),
        autocompletion({
          ...completionAppearance,
          override: [completionSource, extensionCompletionSource],
          activateOnTyping: true,
          maxRenderedOptions: 80,
          defaultKeymap: false,
        }),
        completionTheme,
        props.embedded ? [] : foldGutter({ openText: '⌄', closedText: '›' }),
        highlightSelectionMatches(),
        keymap.of([
          { key: 'Mod-Shift-u', run: () => { window.dispatchEvent(new Event('texpro:revision-memos')); return true; } },
          { key: 'F4', run: view => navigatePlaceholder(view, 1) },
          { key: 'Shift-F4', run: view => navigatePlaceholder(view, -1) },
          { key: 'F2', run: () => { startRename(); return true; } },
          { key: 'Mod-z', run: view => !view.composing && runWritingHistory(view, false), preventDefault: true },
          { key: 'Mod-Shift-z', run: view => !view.composing && runWritingHistory(view, true), preventDefault: true },
          { key: 'Mod-y', run: view => !view.composing && runWritingHistory(view, true), preventDefault: true },
          { key: 'Mod-u', run: view => canUndoSelection(view.state) && undoSelection(view), preventDefault: true },
          { win: 'Alt-u', linux: 'Alt-u', run: view => canRedoSelection(view.state) && redoSelection(view), preventDefault: true },
          ...completionKeymap,
          { key: 'Tab', run: view => !view.composing && acceptCompletion(view) },
          { key: 'Escape', run: view => view.dom.querySelector('.cm-tooltip') ? false : leaveWritingBlock(view) },
          { key: 'Alt-Enter', run: leaveWritingBlock },
          { key: 'Alt-Shift-ArrowUp', run: view => moveContent(view, -1) },
          { key: 'Alt-Shift-ArrowDown', run: view => moveContent(view, 1) },
          { key: 'ArrowLeft', run: view => !view.composing && !!propsRef.current.onWritingArrow?.(-1, false) },
          { key: 'ArrowRight', run: view => !view.composing && !!propsRef.current.onWritingArrow?.(1, false) },
          {
            key: 'ArrowDown',
            run: (view) => moveWritingLine(view, 1, propsRef.current.onWritingArrow),
          },
          {
            key: 'ArrowUp',
            run: (view) => moveWritingLine(view, -1, propsRef.current.onWritingArrow),
          },
          {
            key: 'Shift-ArrowDown',
            run: (view) => moveLogicalLine(view, 1, true),
          },
          {
            key: 'Shift-ArrowUp',
            run: (view) => moveLogicalLine(view, -1, true),
          },
          {
            key: 'Mod-Enter',
            run: () => {
              propsRef.current.onCompile();
              return true;
            },
          },
          {
            key: 'Mod-s',
            run: () => {
              propsRef.current.onSave();
              return true;
            },
          },
          {
            key: 'Mod-k',
            run: () => {
              propsRef.current.onPalette();
              return true;
            },
          },
          {
            key: 'Mod-b',
            run: (view) => {
              wrapText(view, '\\textbf{', '}');
              return true;
            },
          },
          {
            key: 'Mod-i',
            run: (view) => {
              wrapText(view, '\\textit{', '}');
              return true;
            },
          },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...foldKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        latexLanguage(),
        editorHighlighting,
        editorTheme,
        EditorView.lineWrapping,
        EditorState.tabSize.of(2),
        indentUnit.of('  '),
        EditorView.scrollMargins.of(() => ({ top: 80, bottom: 120 })),
        EditorView.contentAttributes.of({
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
          'aria-label': msg("app.latex.source.editor"),
        }),
        placeholder(msg("app.start.writing.or.open.a.tex.file.from.the")),
        props.embedded ? [] : lintGutter(),
        linter((view) => findSpellingIssues(view.state.doc.toString(), spellWordsRef.current).map((issue) => ({
          from: issue.from,
          to: issue.to,
          severity: 'info' as const,
          message: `Possible spelling: ${issue.word}`,
          source: 'spellcheck',
        })), { delay: 900 }),

        flashField,
        smartInput(() => propsRef.current.settings.smartInput),
        writingReferenceHover(() => symbolsRef.current.symbols, () => symbolsRef.current.filePath, file => file === propsRef.current.path ? Promise.resolve(viewRef.current?.state.doc.toString() || propsRef.current.value) : propsRef.current.readSource(file)),
        compartments.collab.of(props.collabExtension || []),
        compartments.visual.of(
          props.settings.visual
            ? visualLatex({ get: () => visualRef.current })
            : [],
        ),
        compartments.focus.of(props.settings.focus ? focusMode() : []),
        compartments.typewriter.of(props.settings.typewriter ? typewriterMode() : []),
        EditorView.domEventHandlers({
          compositionstart() { propsRef.current.onCompositionChange?.(true); return false; },
          compositionend() { propsRef.current.onCompositionChange?.(false); return false; },
          copy(event, view) {
            if (!event.clipboardData || (event.target instanceof Element && event.target.closest('.cm-table-cell'))) return false;
            const selected = view.state.selection.ranges.filter(range => !range.empty).map(range => view.state.sliceDoc(range.from, range.to)).join('\n');
            if (!selected) return false;
            event.clipboardData.setData(TEX_CLIPBOARD, selected);
            event.clipboardData.setData('text/plain', selected);
            event.preventDefault(); return true;
          },
          cut(event, view) {
            if (!event.clipboardData || !view.state.selection.ranges.some(range => !range.empty) || (event.target instanceof Element && event.target.closest('.cm-table-cell'))) return false;
            const selected = view.state.selection.ranges.map(range => view.state.sliceDoc(range.from, range.to)).join('\n');
            event.clipboardData.setData(TEX_CLIPBOARD, selected); event.clipboardData.setData('text/plain', selected);
            event.preventDefault(); view.dispatch(view.state.replaceSelection(''), { annotations: isolateHistory.of('full'), userEvent: 'delete.cut' }); return true;
          },
          keydown(event) { if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'v') plainPasteUntil.current = Date.now() + 1500; return false; },
          paste(event, view) {
            if (Date.now() < plainPasteUntil.current) { plainPasteUntil.current = 0; return false; }
            const own = event.clipboardData?.getData(TEX_CLIPBOARD);
            if (own) { event.preventDefault(); view.dispatch(view.state.replaceSelection(own), { annotations: isolateHistory.of('full'), userEvent: 'input.paste' }); return true; }
            const items = event.clipboardData?.items;
            if (items && propsRef.current.onPasteImage) {
              for (const item of Array.from(items)) {
                if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
                const file = item.getAsFile();
                if (!file) continue;
                event.preventDefault();
                propsRef.current.onPasteImage(file);
                return true;
              }
            }
            if (!propsRef.current.settings.smartPaste || !event.clipboardData || !prosePosition(view.state.doc.toString(), view.state.selection.main.from)) return false;
            const raw = event.clipboardData.getData('text/plain');
            const html = event.clipboardData.getData('text/html');
            if (!raw && !html) return false;
            try {
              const cleaned = smartPaste(raw, html);
              if (!cleaned || cleaned === raw) return false;
              event.preventDefault();
              const selection = view.state.selection.main;
              view.dispatch({
                changes: { from: selection.from, to: selection.to, insert: cleaned },
                selection: { anchor: selection.from + cleaned.length },
                annotations: isolateHistory.of('full'),
                userEvent: 'input.paste',
                scrollIntoView: true,
              });
              return true;
            } catch {
              return false;
            }
          },
          dragover(event) {
            if (event.dataTransfer?.files?.length) {
              event.preventDefault();
              return true;
            }
            return false;
          },
          drop(event, view) {
            const files = Array.from(event.dataTransfer?.files || []);
            if (!files.length || !propsRef.current.onDropFiles) return false;
            event.preventDefault();
            const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (pos !== null) view.dispatch({ selection: { anchor: pos } });
            propsRef.current.onDropFiles(files);
            return true;
          },
          mousedown(event) {
            if ((event.metaKey || event.ctrlKey) && event.button === 0) {
              event.preventDefault();
              propsRef.current.onForwardSync();
              return true;
            }
            return false;
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !dispatchingHistory.current) {
            if (!update.transactions.some(transaction => transaction.annotation(externalWritingUpdate))) propsRef.current.onFocus?.();
            propsRef.current.onChange(update.state.doc.toString(), update.startState.doc.toString());
            propsRef.current.onHistoryTransactions(props.path, update.transactions);
          }
          if (update.selectionSet || update.docChanged || update.focusChanged) {
            scheduleBubble(update.view);
          }
          if (update.docChanged || update.selectionSet) {
            cancelAnimationFrame(cursorFrame.current);
            cursorFrame.current = requestAnimationFrame(() => {
              if (viewRef.current !== update.view) return;
              const selection = update.view.state.selection.main;
              const line = update.view.state.doc.lineAt(selection.head);
              propsRef.current.onCursor({
                line: line.number,
                column: selection.head - line.from + 1,
                selected: Math.abs(selection.head - selection.anchor),
              });
            });
          }
        }),
      ];
    const cached = props.sessions.get(props.path);
    return cached && cached.state.doc.toString() === props.value
      ? cached.state.update({ effects: [StateEffect.reconfigure.of(extensions), composingWriting.of(false)] }).state
      : EditorState.create({ doc: props.value, extensions, selection: resumePosition(props.root, props.path, props.value) || undefined });
  });

  useEffect(() => {
    if (!hostRef.current) return;
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    // Capture native focus before CodeMirror/widget event filtering.
    const focus = (event: FocusEvent) => {
      if (event.target === view.contentDOM) propsRef.current.onFocus?.();
    };
    const pointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('.cm-editor') !== view.dom) return;
      propsRef.current.onFocus?.();
      // Widget tools must return to their own file, even if another file had focus.
      if (target.closest('button')) view.focus();
    };
    view.contentDOM.addEventListener('focus', focus, true);
    view.contentDOM.addEventListener('mousedown', pointer, true);
    const cached = props.sessions.get(props.path);
    const resumed = !cached && resumePosition(props.root, props.path, props.value);
    if (resumed && !props.embedded) { restoreWritingPosition(view, resumed); if (!resumed.top) view.dispatch({ effects: EditorView.scrollIntoView(resumed.head, { y: 'center' }) }); }
    if (cached?.focusOnMount) {
      delete cached.focusOnMount;
      view.dispatch({ scrollIntoView: true });
      focusView(view);
    } else if (cached) view.requestMeasure({ read: () => null, write: () => { view.scrollDOM.scrollTop = cached.top; view.scrollDOM.scrollLeft = cached.left; } });
    const selection = state.selection.main;
    const line = state.doc.lineAt(selection.head);
    propsRef.current.onCursor({
      line: line.number,
      column: selection.head - line.from + 1,
      selected: 0,
    });
    const persist = () => rememberWritingPosition(props.root, writingPosition(view, props.path), view.state.doc.toString());
    let persistTimer = 0;
    const schedulePersist = () => { window.clearTimeout(persistTimer); persistTimer = window.setTimeout(persist, 250); };
    view.scrollDOM.addEventListener('scroll', schedulePersist);
    view.contentDOM.addEventListener('keyup', schedulePersist);
    view.contentDOM.addEventListener('pointerup', schedulePersist);
    window.addEventListener('beforeunload', persist);
    return () => {
      window.clearTimeout(persistTimer); persist();
      view.scrollDOM.removeEventListener('scroll', schedulePersist); view.contentDOM.removeEventListener('keyup', schedulePersist); view.contentDOM.removeEventListener('pointerup', schedulePersist); window.removeEventListener('beforeunload', persist);
      props.sessions.set(props.path, { state: view.state, top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft });
      cancelAnimationFrame(cursorFrame.current);
      propsRef.current.onCompositionChange?.(false);
      view.contentDOM.removeEventListener('focus', focus, true);
      view.contentDOM.removeEventListener('mousedown', pointer, true);
      view.destroy();
      viewRef.current = null;
    };
  }, [state]);

  useEffect(() => { if (!viewRef.current?.composing) viewRef.current?.dispatch({ effects: refreshWritingPreview.of(null) }); }, [mainPreamble, props.writingContext, props.nativeWriting, props.writingComposition, language]);
  useEffect(() => { if (!reviewing) viewRef.current?.dispatch({ effects: reviewWriting.of(null) }); }, [reviewing]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        compartments.visual.reconfigure(
          props.settings.visual
            ? visualLatex({ get: () => visualRef.current })
            : [],
        ),
        compartments.focus.reconfigure(props.settings.focus ? focusMode() : []),
        compartments.typewriter.reconfigure(
          props.settings.typewriter ? typewriterMode() : [],
        ),
        compartments.lineNumbers.reconfigure(
          props.settings.showLineNumbers && !props.embedded ? lineNumbers() : [],
        ),
      ],
    });
  }, [
    compartments,
    props.settings.visual,
    props.settings.focus,
    props.settings.typewriter,
    props.settings.showLineNumbers,
    props.settings.collapsePreamble,
  ]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: compartments.collab.reconfigure(props.collabExtension || []) });
  }, [compartments, props.collabExtension]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (props.value === view.state.doc.toString()) return;
    view.dispatch({
      changes: textChange(view.state.doc.toString(), props.value),
      annotations: [Transaction.addToHistory.of(false), externalWritingUpdate.of(true)],
      effects: view.scrollSnapshot(),
    });
  }, [props.value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !props.gotoRequest) return;
    if (props.gotoRequest.file && props.gotoRequest.file.replaceAll('\\', '/') !== props.path.replaceAll('\\', '/')) return;
    const lineNumber = Math.max(1, Math.min(view.state.doc.lines, props.gotoRequest.line));
    const info = view.state.doc.line(lineNumber);
    const column = Math.max(1, props.gotoRequest.column || 1);
    const pos = Math.min(info.to, info.from + column - 1);
    const end = view.state.doc.line(Math.max(lineNumber, Math.min(view.state.doc.lines, props.gotoRequest.endLine || lineNumber)));
    const selection = props.gotoRequest.select ? { anchor: info.from, head: end.to } : { anchor: pos };
    view.dispatch({
      selection,
      effects: [
        EditorView.scrollIntoView(pos, { y: 'center' }),
        ...(props.gotoRequest.flash ? [flashEffect.of(lineNumber)] : []),
      ],
    });
    focusView(view);
    if (props.gotoRequest.flash) {
      const timer = window.setTimeout(() => { if (viewRef.current === view) view.dispatch({ effects: flashEffect.of(-1) }); }, 1600);
      return () => window.clearTimeout(timer);
    }
  }, [props.gotoRequest?.key, props.path]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const file = props.path.replace(/\/\.\//g, '/');
    const diagnostics: CmDiagnostic[] = props.diagnostics
      .filter((diagnostic) => !diagnostic.file || diagnostic.file.replace(/\/\.\//g, '/') === file)
      .map((diagnostic) => {
        const lineNumber = Math.max(1, Math.min(view.state.doc.lines, diagnostic.line || 1));
        const line = view.state.doc.line(lineNumber);
        const column = Math.max(0, Math.min(line.length, (diagnostic.column || 1) - 1));
        return {
          from: line.from + column,
          to: Math.min(line.to, line.from + column + 1),
          severity: diagnostic.severity,
          message: diagnostic.message,
          source: diagnostic.source || 'latex',
        };
      });
    view.dispatch(setDiagnostics(view.state, diagnostics));
    view.dispatch({ effects: writingDiagnostics.of({ items: props.diagnostics.filter(item => !item.file || item.file.replaceAll('\\', '/') === file), stale: props.diagnosticsStale }) });
  }, [props.diagnostics, props.path, props.diagnosticsStale]);

  useImperativeHandle(
    ref,
    () => ({
      getDocumentIdentity() { return viewRef.current?.state.doc ?? null; },
      renameLabel() { startRename(); },
      getSession() { const view = viewRef.current; return view ? { state: view.state, top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft } : null; },
      dispatchHistory(transaction) {
        const view = viewRef.current;
        if (!view) return;
        dispatchingHistory.current = true;
        try { view.dispatch(transaction); }
        finally { dispatchingHistory.current = false; }
      },
      focusHistory() {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({ scrollIntoView: true });
        if (document.activeElement?.closest('.cm-editor') !== view.dom) focusView(view);
      },
      applyProjectChanges(changes) { const view = viewRef.current; if (view) view.dispatch({ changes, annotations: [Transaction.addToHistory.of(false), externalWritingUpdate.of(true)], effects: view.scrollSnapshot() }); },
      applyExtensionEdits(source, edits) {
        const view = viewRef.current;
        return view ? applyExternalEdits(view, source, edits) : false;
      },
      toggleReview() { setReviewing(current => !current); },
      getPosition() { const view = viewRef.current; return view ? writingPosition(view, props.path) : null; },
      restorePosition(point) { const view = viewRef.current; if (view && point.file === props.path) { propsRef.current.onFocus?.(); restoreWritingPosition(view, point); } },
      leaveNote() {
        const view = viewRef.current; if (!view || view.composing) return;
        leaveWritingBlock(view);
        const at = view.state.doc.lineAt(view.state.selection.main.head).to;
        if (!writingPositionAllowed(view.state.doc.toString(), Math.max(0, at - 1))) return;
        view.dispatch({ changes: { from: at, insert: '\n% MEMO: \n' }, selection: { anchor: at + 9 }, annotations: isolateHistory.of('full'), scrollIntoView: true });
        focusView(view);
      },
      selectRange(from, to) {
        const view = viewRef.current; if (!view || view.composing || from < 0 || to > view.state.doc.length) return;
        view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true }); focusView(view);
      },
      toggleNote(note) {
        const view = viewRef.current; if (!view || note.file !== props.path || note.line > view.state.doc.lines) return false;
        const line = view.state.doc.line(note.line), next = toggleWritingNote(line.text, note);
        if (next === null) return false;
        view.dispatch({ changes: { from: line.from, to: line.to, insert: next }, annotations: isolateHistory.of('full'), effects: view.scrollSnapshot() });
        focusView(view); return true;
      },
      moveContent(direction) { const view = viewRef.current; return view ? moveContent(view, direction) : false; },
      getPath: () => props.path,
      gotoLine(line: number, column = 1) {
        const view = viewRef.current;
        if (!view) return;
        const lineNumber = Math.max(1, Math.min(view.state.doc.lines, line));
        const info = view.state.doc.line(lineNumber);
        const pos = Math.min(info.to, info.from + Math.max(0, column - 1));
        view.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: 'center' }),
        });
        focusView(view);
      },
      getContent() { return viewRef.current?.state.doc.toString() || ''; },
      getSelectionRange() { const s = viewRef.current?.state.selection.main; return { from: s?.from || 0, to: s?.to || 0 }; },
      captureWriting(range) { const view = viewRef.current; return view ? rememberWriting(view, props.path, range) : null; },
      applyWriting(target, text, cursor) {
        const view = viewRef.current;
        if (!view || target.file !== props.path || !applyWriting(view, target, text, cursor)) return false;
        if (propsRef.current.settings.visual) enterWritingTable(view, view.state.selection.main.head);
        return true;
      },
      restoreWriting(target) { const view = viewRef.current; if (view && target.file === props.path) { propsRef.current.onFocus?.(); restoreWriting(view, target); } },
      ensurePackages(packages) {
        const view = viewRef.current;
        if (!view) return;
        const before = view.state.doc.toString(), next = ensureTexPackages(before, packages);
        if (before === next) return;
        let from = 0;
        while (from < before.length && before[from] === next[from]) from++;
        view.dispatch({ changes: { from, insert: next.slice(from, from + next.length - before.length) }, effects: view.scrollSnapshot() });
      },
      insertLiteral(text, range) {
        const view = viewRef.current;
        if (!view) return;
        const s = range || view.state.selection.main;
        view.dispatch({ changes: { from: s.from, to: s.to, insert: text }, selection: { anchor: s.from + text.length }, scrollIntoView: true });
        focusView(view);
      },
      insert(template: string) {
        const view = viewRef.current;
        if (view) insertText(view, template);
      },
      wrapSelection(before: string, after: string) {
        const view = viewRef.current;
        if (view) wrapText(view, before, after);
      },
      getSelection() {
        const view = viewRef.current;
        if (!view) return '';
        const selection = view.state.selection.main;
        return view.state.sliceDoc(selection.from, selection.to);
      },
      focus() {
        focusView(viewRef.current);
      },
      undo() {
        if (viewRef.current && !viewRef.current.composing) runWritingHistory(viewRef.current, false);
      },
      redo() {
        if (viewRef.current && !viewRef.current.composing) runWritingHistory(viewRef.current, true);
      },
      scrollToBottom() {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.length, { y: 'end' }) });
      },
      ensurePackage(name: string) {
        const view = viewRef.current;
        if (!view) return;
        const text = view.state.doc.toString();
        const packagePattern = new RegExp('\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\b' + name + '\\b');
        if (packagePattern.test(text)) return;
        const marker = text.indexOf('\\begin{document}');
        if (marker < 0) return;
        view.dispatch({
          changes: { from: marker, insert: `\\usepackage{${name}}\n` },
        });
      },
      applyModules(files: string[]) {
        const view = viewRef.current;
        if (!view) return;
        let text = view.state.doc.toString();
        text = text.replace(/\n?% TeXPro modules begin[\s\S]*?% TeXPro modules end\n?/g, '\n');
        if (files.length > 0) {
          const block = `% TeXPro modules begin\n${files.map((file) => `\\input{${file}}`).join('\n')}\n% TeXPro modules end\n`;
          const marker = text.indexOf('\\end{document}');
          const position = marker >= 0 ? marker : text.length;
          text = text.slice(0, position) + block + text.slice(position);
        }
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      },
      applyToc(options) {
        const view = viewRef.current;
        if (!view) return;
        let text = view.state.doc.toString();
        text = text.replace(/\n?% TeXPro toc begin[\s\S]*?% TeXPro toc end\n?/g, '\n');
        if (options.enabled) {
          const marker = text.indexOf('\\begin{document}');
          if (marker >= 0) {
            const titleMarker = text.indexOf('\\maketitle', marker);
            const anchor = titleMarker >= 0 ? titleMarker : marker;
            const lineEnd = text.indexOf('\n', anchor);
            const position = lineEnd >= 0 ? lineEnd + 1 : anchor;
            const block = `% TeXPro toc begin\n\\setcounter{tocdepth}{${options.depth}}\n\\setcounter{secnumdepth}{${options.numbered ? options.depth : 0}}\n\\tableofcontents\n% TeXPro toc end\n`;
            text = text.slice(0, position) + block + text.slice(position);
          }
        }
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      },
      applyBibliography(options) {
        const view = viewRef.current;
        if (!view) return;
        let text = view.state.doc.toString();
        text = text.replace(/\n?% TeXPro bibliography begin[\s\S]*?% TeXPro bibliography end\n?/g, '\n');
        const begin = text.indexOf('\\begin{document}');
        const preambleEnd = begin >= 0 ? begin : text.length;
        if (options.mode === 'biblatex') {
          const packageLine = `\\usepackage[style=${options.style},backend=biber]{biblatex}`;
          const resource = `\\addbibresource{${options.bibPath}}`;
          if (/\\usepackage(?:\[[^\]]*\])?\{biblatex\}/.test(text)) {
            text = text.replace(/\\usepackage(?:\[[^\]]*\])?\{biblatex\}/, packageLine);
          } else {
            text = text.slice(0, preambleEnd) + packageLine + '\n' + text.slice(preambleEnd);
          }
          const newBegin = text.indexOf('\\begin{document}');
          const resourceEnd = newBegin >= 0 ? newBegin : text.length;
          if (!text.includes('\\addbibresource')) {
            text = text.slice(0, resourceEnd) + resource + '\n' + text.slice(resourceEnd);
          }
          const endMarker = text.indexOf('\\end{document}');
          const position = endMarker >= 0 ? endMarker : text.length;
          text = text.slice(0, position) + '% TeXPro bibliography begin\n\\printbibliography\n% TeXPro bibliography end\n' + text.slice(position);
        } else {
          const endMarker = text.indexOf('\\end{document}');
          const position = endMarker >= 0 ? endMarker : text.length;
          const clean = options.bibPath.replace(/\.bib$/i, '');
          const block = `% TeXPro bibliography begin\n\\bibliographystyle{${options.style}}\n\\bibliography{${clean}}\n% TeXPro bibliography end\n`;
          text = text.slice(0, position) + block + text.slice(position);
        }
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      },
      replaceSelection(text: string) {
        const view = viewRef.current;
        if (!view) return;
        const selection = view.state.selection.main;
        view.dispatch({
          changes: { from: selection.from, to: selection.to, insert: text },
          selection: { anchor: selection.from + text.length },
          scrollIntoView: true,
        });
        focusView(view);
      },
      replaceRange(from: number, to: number, text: string) {
        const view = viewRef.current;
        if (!view) return;
        const start = Math.max(0, Math.min(view.state.doc.length, from));
        const end = Math.max(start, Math.min(view.state.doc.length, to));
        view.dispatch({
          changes: { from: start, to: end, insert: text },
          selection: { anchor: start + text.length },
          scrollIntoView: true,
        });
        focusView(view);
      },
      replaceAll(text: string) {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: text.length },
          scrollIntoView: true,
        });
        focusView(view);
      },
      insertBeforeEndDocument(text: string) {
        const view = viewRef.current;
        if (!view) return;
        const doc = view.state.doc.toString();
        const marker = doc.indexOf('\\end{document}');
        const position = marker >= 0 ? marker : view.state.doc.length;
        const prefix = marker >= 0 ? '\n' : '\n\n';
        view.dispatch({
          changes: { from: position, insert: `${prefix}${text}\n` },
          selection: { anchor: position + prefix.length + text.length },
          scrollIntoView: true,
        });
        focusView(view);
      },
      applyLayout({ documentClassOptions, preambleBlock }) {
        const view = viewRef.current;
        if (!view) return;
        const text = applyLayoutPreamble(view.state.doc.toString(), documentClassOptions, preambleBlock);
        view.dispatch({ changes: textChange(view.state.doc.toString(), text), effects: view.scrollSnapshot() });
      },
    }),
    [props.path],
  );

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const hide = () => setSelectionBubble(null);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('scroll', hide, true);
      if (bubbleFrame.current) cancelAnimationFrame(bubbleFrame.current);
    };
  }, [state]);

  const applyBubble = (before: string, after: string) => {
    const view = viewRef.current;
    if (!view) return;
    const selection = view.state.selection.main;
    const selected = view.state.doc.sliceString(selection.from, selection.to);
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: before + selected + after },
      selection: { anchor: selection.from + before.length + selected.length },
    });
    setSelectionBubble(null);
    focusView(view);
  };

  useEffect(() => {
    const rename = (event: Event) => { const detail = (event as CustomEvent).detail; if ((propsRef.current.isActive?.() ?? viewRef.current?.hasFocus) && typeof detail === 'string') startRename(detail); };
    window.addEventListener('texpro:rename-label', rename); return () => window.removeEventListener('texpro:rename-label', rename);
  }, []);
  return (
    <>
      {resumeMemo && !props.embedded && <div className={`revision-memo-reminder ${memoDismissed || !liveResumeMemo ? 'is-dismissed' : ''}`} data-testid="revision-memo-reminder" aria-hidden={memoDismissed || !liveResumeMemo}>
        <MessageSquare size={13} /><button className="memo-resume-text" onClick={() => { const view = viewRef.current; if (!view || !liveResumeMemo) return; const line = view.state.doc.line(Math.max(1, liveResumeMemo.line - 1)); view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true }); focusView(view); }} title={msg("app.continue.revising.this.passage")}><span>{msg("app.continue.revising")}</span> {liveResumeMemo?.text || resumeMemo.text}</button>
        <button className="mini-btn" title={msg("app.complete.memo")} aria-label={msg("app.complete.memo")} onClick={() => {
          const view = viewRef.current; if (!view || !liveResumeMemo) return;
          const line = view.state.doc.line(liveResumeMemo.line), next = toggleWritingNote(line.text, liveResumeMemo);
          if (next) view.dispatch({ changes: { from: line.from, to: line.to, insert: next }, annotations: isolateHistory.of('full'), effects: view.scrollSnapshot() }); focusView(view);
        }}><Check size={13} /></button>
        <button className="mini-btn" title={msg("app.dismiss.reminder")} aria-label={msg("app.dismiss.reminder")} onClick={() => { setMemoDismissed(true); focusView(viewRef.current); }}><X size={13} /></button>
      </div>}
      {renaming && <form className="writing-rename" onSubmit={async event => {
        event.preventDefault(); if (renaming.busy) return;
        setRenaming({ ...renaming, busy: true, error: '' });
        try { await propsRef.current.onRenameLabel(renaming.before, renaming.value.trim()); setRenaming(null); focusView(viewRef.current); }
        catch (error) { setRenaming(current => current && ({ ...current, busy: false, error: msg.text(error instanceof Error ? error.message : String(error)) })); }
      }}>
        <label>{msg("app.rename.label.and.references")}<input autoFocus onFocus={event => event.currentTarget.select()} aria-label={msg("app.new.label")} value={renaming.value} disabled={renaming.busy} onChange={event => setRenaming({ ...renaming, value: event.target.value, error: '' })} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } if (event.key === 'Escape' && !renaming.busy) { event.preventDefault(); setRenaming(null); focusView(viewRef.current); } }} /></label>
        <button className="primary-btn" disabled={renaming.busy || !renaming.value.trim()}>{msg(renaming.busy ? "app.updating" : "app.rename")}</button>
        <button type="button" className="secondary-btn" disabled={renaming.busy} onClick={() => { setRenaming(null); focusView(viewRef.current); }}>{msg("app.cancel")}</button>
        {renaming.error && <span role="alert">{renaming.error}</span>}
      </form>}
      {reviewing && <WritingReviewBar root={props.root} file={props.path} saved={props.savedContent} onCompare={(source, label) => viewRef.current?.dispatch({ effects: reviewWriting.of({ source, label }) })} onClose={() => { setReviewing(false); viewRef.current?.dispatch({ effects: reviewWriting.of(null) }); focusView(viewRef.current); }} />}
      <div className={`editor-host${props.embedded ? ' is-embedded' : ''}`} ref={hostRef} data-file={props.path} />
      {selectionBubble && createPortal(
        <div
          className="selection-bubble"
          style={{ left: selectionBubble.left, top: selectionBubble.top }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <button onClick={() => applyBubble('\\textbf{', '}')} title={msg("app.bold.variant2")}><Bold size={12} /></button>
          <button onClick={() => applyBubble('\\textit{', '}')} title={msg("app.italic.variant2")}><Italic size={12} /></button>
          <button onClick={() => applyBubble('\\texttt{', '}')} title={msg("app.code")}><Code2 size={12} /></button>
          <span />
          <button onClick={() => applyBubble('$', '$')} title={msg("app.inline.math")}><Sigma size={12} /></button>
          <button onClick={() => applyBubble('\\cite{', '}')} title={msg("app.citation")}><Quote size={12} /></button>
          <button onClick={() => applyBubble('\\ref{', '}')} title={msg("app.reference")}><Link2 size={12} /></button>
        </div>,
        document.body,
      )}
    </>
  );
});

function navigatePlaceholder(view: EditorView, direction: -1 | 1) {
  if (view.composing) return false;
  const items = parseWritingAids(view.state.doc.toString()).placeholders;
  if (!items.length) return false;
  const selection = view.state.selection.main;
  const next = direction === 1 ? items.find(item => item.from > selection.from) || items[0] : [...items].reverse().find(item => item.from < selection.from) || items.at(-1)!;
  view.dispatch({ selection: { anchor: next.from, head: next.to }, scrollIntoView: true }); return true;
}
