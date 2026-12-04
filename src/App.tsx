import { useWritingComposition } from './hooks/useWritingComposition';
import { useNativeWriting } from './hooks/useNativeWriting';
import { useEditorProviders } from './app/extensions/useEditorProviders';
import { useWorkspaces } from './app/workspaces';
import { commandRegistry } from './app/commands/types';
import { builtinCommands } from './app/commands/builtins';
import { useExtensions } from './app/extensions/useExtensions';
import { useExtensionRunner } from './app/extensions/useExtensionRunner';
import { localize } from './app/extensions/contracts';
import { ExtensionTool } from './components/ExtensionTool';
import { ChangeSet, Transaction } from '@codemirror/state';
import { detachedHistoryState, historyTransaction, projectEdit, ProjectWritingHistory } from './editor/projectWritingHistory';
import { renameLabels, textChange } from './lib/labelRename';
import { planPlaceholder } from './lib/writingAids';
import { parseWritingAids, applyCtexTypography, type PlaceholderKind, type WritingPlaceholder } from '../electron/services/writing-aids-core.mjs';
import { requestText, TextRequestHost } from './components/TextRequest';
import { rememberActiveFile, resumeFile } from './lib/writingResume';
import { diagramBlocks, ensureTexPackages, texEnvironments } from './lib/texDocument';
import { SaveQueue } from './app/saveQueue';
import { movedPath, reconcileFiles } from './app/fileOperations';
import type { ProjectFileOperation } from './types';
import { writingNotes, type WritingNote } from './lib/writingNotes';
import { figureWritingRange, writingFigure } from './lib/writingFigure';
import { writingPackages, writingSnippets } from './lib/writingSnippets';
import type { WritingTarget } from './editor/writingTargets';
import type { WritingPosition, WritingSessions } from './editor/writingSession';
import { findMusicBlocks, musicBlock, newScore } from './lib/music';
import { TemplateGallery, PgfplotsStudio, ExtensionsPanel, PaperStudio, PaperApiPanel, CrewPanel, CommandStudio, PackageManager, GitPanel, InkStudio, SchematicStudio, BackupPanel, VersionReview, FontCoverage, ProjectGraph, ArxivPanel, McpPanel, AIAssistant, CommentsPanel, ExportStudio, ProjectDoctor, TableStudio, ImportStudio, TemplateWorkshop, ProjectStudio, BibManager, FormulaStudio, LayoutStudio, TikzStudio } from './app/lazyTools';
import { SETTINGS_KEY, RECENT_KEY, loadSettings, loadRecent } from './app/settings';
import { findFirstTex, flattenFiles, isTextPath, normalizeFile, fileFromBuild, reanchorComments } from './app/project';
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookMarked,
  Bold,
  Bot,
  FolderTree,
  BookOpen,
  Columns3,
  CircuitBoard,
  Clapperboard,
  CloudUpload,
  Code2,
  Command,
  Download,
  Eye,
  EyeOff,
  FileText,
  FileImage,
  FileInput,
  FlaskConical,
  Gavel,
  GitBranch,
  FolderOpen,
  Focus,
  History,
  Image,
  Italic,
  LayoutTemplate,
  List,
  Link2,
  MessageSquare,
  Moon,
  Music2,
  Network,
  Paintbrush,
  Package,
  PanelLeft,
  Plug,
  Stethoscope,
  PanelRight,
  PenTool,
  Play,
  Save,
  Search,
  Settings2,
  ShoppingBag,
  Sigma,
  Sparkles,
  Sun,
  Table2,
  Terminal,
  Users,
  Type,
} from 'lucide-react';
import type { Extension } from '@codemirror/state';
import type {
  AssetItem,
  CompileResult,
  Diagnostic,
  OpenDoc,
  Project,
  ProjectSymbols,
  RecentProject,
  SearchResult,
  Settings,
  SyncTarget,
  SourceJump,
  ProjectConfig,
  ReviewComment,
  TemplateItem,
} from './types';
import { getLanguage, setLanguage, msg as tr, useI18n } from './i18n';
import { basename, collectLocalSymbols, computeStats, dirname, emptySymbols, formatDuration, parseOutline, relativePath, stem } from './lib/latex';
import type { EditorHandle } from './editor/EditorPane';
import { WritingSurface } from './editor/WritingSurface';
import { snippetLibrary } from './editor/completions';
import { escapeLatex, fillTemplate, slugify, type TemplateMeta } from './lib/templates';
import { defaultProjectConfig, moduleInputPath, normalizeProjectConfig } from './lib/projectConfig';
import type { ImportFormat } from './lib/importers';
import { TitleBar } from './components/TitleBar';
import type { MoreAction } from './components/MoreMenu';
import { Sidebar, type SidebarTab } from './components/Sidebar';
import { ProblemsPanel } from './components/ProblemsPanel';
import { StatusBar } from './components/StatusBar';
const PdfPane = lazy(() => import('./components/PdfPane').then(module => ({ default: module.PdfPane })));

import { useRealtimePreview } from './hooks/useRealtimePreview';
import { useProjectWriting } from './hooks/useProjectWriting';

import { Welcome } from './components/Welcome';
import { CommandPalette, type PaletteAction } from './components/CommandPalette';
import { SettingsPanel } from './components/SettingsPanel';
import { Toasts, type ToastItem } from './components/Toasts';
import { FilePreview } from './components/FilePreview';
import { parseActions, defaultActions, type ProjectAction } from './lib/actions';
import { parseCwl, parseMacros, type CwlCompletion } from './lib/cwl';
import { setCustomCompletions as applyCustomCompletions } from './editor/completions';
import { CollabPanel } from './components/CollabPanel';
import { McpElicitation, type ElicitationPayload } from './components/McpElicitation';
import type { SchematicMode } from './components/SchematicStudio';
import type { LayoutResult } from './components/LayoutStudio';

const PAGE_PARAMS = new URLSearchParams(window.location.search);
const SMOKE = PAGE_PARAMS.get('smoke') === '1';
const WELCOME_ONLY = PAGE_PARAMS.get('welcome') === '1';

export default function App() {
  const { msg, language } = useI18n();
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const extensions = useExtensions(settings);
  const [project, setProject] = useState<Project | null>(null);
  const [docs, setDocs] = useState<Record<string, OpenDoc>>({});
  const [activePath, setActivePath] = useState<string | null>(null);
  const [symbols, setSymbols] = useState<ProjectSymbols>(emptySymbols);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const projectRefreshId = useRef(0);
  const [userTemplates, setUserTemplates] = useState<TemplateItem[]>([]);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [tikzOpen, setTikzOpen] = useState(false);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [formulaSeed, setFormulaSeed] = useState('');
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [bibOpen, setBibOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const [projectConfig, setProjectConfig] = useState<ProjectConfig>(defaultProjectConfig);
  const projectConfigRef = useRef(projectConfig);
  const [projectStudioOpen, setProjectStudioOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const { workshopOpen, setWorkshopOpen, schematicMode, setSchematicMode, inkOpen, setInkOpen } = useWorkspaces(project?.root || null);
  const [tableRequest, setTableRequest] = useState<{ source: string; focusPos: number; insert: boolean } | null>(null);
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [aiOpen, setAiOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [spellWords, setSpellWords] = useState<Set<string>>(new Set());
  const [arxivOpen, setArxivOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [fontOpen, setFontOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);


  const [collabOpen, setCollabOpen] = useState(false);
  const [collabExtension, setCollabExtension] = useState<Extension | null>(null);
  const [collabFile, setCollabFile] = useState<string | null>(null);
  const [gitOpen, setGitOpen] = useState(false);
  const [gitManaged, setGitManaged] = useState(false);
  const [elicitation, setElicitation] = useState<ElicitationPayload | null>(null);
  const gitManagedRef = useRef(false);
  gitManagedRef.current = gitManaged;
  const [packageOpen, setPackageOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [logRequest, setLogRequest] = useState(0);
  const openBuildDetails = useCallback(() => { setProblemsOpen(true); setLogRequest(value => value + 1); }, []);
  const [paperApiOpen, setPaperApiOpen] = useState(false);
  const [zeroMode, setZeroMode] = useState(false);
  const [crewOpen, setCrewOpen] = useState(false);
  const [paperOpen, setPaperOpen] = useState(false);
  const [pluginOpen, setPluginOpen] = useState(false);
  useEffect(() => {
    const open = () => { setPluginOpen(true); };
    const unsubscribe = window.texpro.onExtensionPackage(open);
    void Promise.all([window.texpro.extensionsPending(), window.texpro.extensionsSyncPending()]).then(values => { if (values.some(Boolean)) open(); }).catch(() => {});
    return unsubscribe;
  }, []);

  const [actions, setActions] = useState<ProjectAction[]>(defaultActions);
  const [customCompletions, setCustomCompletions] = useState<CwlCompletion[]>([]);
  const [sourceStudioKind, setSourceStudioKind] = useState<'diagram' | 'music'>('diagram');
  const [schematicSource, setSchematicSource] = useState<string | null>(null);
  const [chartSource, setChartSource] = useState<string | null>(null);
  const [tikzSource, setTikzSource] = useState<string | null>(null);
  const [outline, setOutline] = useState<ReturnType<typeof parseOutline>>([]);
  const [cursor, setCursor] = useState({ line: 1, column: 1, selected: 0 });
  const [status, setStatus] = useState('Ready');

  const [compiling, setCompiling] = useState(false);
  const [compileResult, setCompileResult] = useState<CompileResult | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [boxHotspots, setBoxHotspots] = useState<import('./types').BoxHotspot[]>([]);
  const [compileLog, setCompileLog] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [previousPdfBytes, setPreviousPdfBytes] = useState<Uint8Array | null>(null);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const [pdfPath, setPdfPath] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [syncTarget, setSyncTarget] = useState<SyncTarget | null>(null);

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recent, setRecent] = useState<RecentProject[]>(loadRecent);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [gotoRequest, setGotoRequest] = useState<SourceJump | null>(null);
  const syncGeneration = useRef(0);
  const inverseGeneration = useRef(0);
  const navigationGeneration = useRef(0);
  const syncPauseUntil = useRef(0);
  const [openingFile, setOpeningFile] = useState<string | null>(null);

  const projectRef = useRef<Project | null>(null);
  const projectGeneration = useRef(0);
  const closingProject = useRef(false);
  const [closing, setClosing] = useState(false);
  const docsRef = useRef(docs);
  const saveQueue = useRef(new SaveQueue());
  const fileOperation = useRef<Promise<ProjectFileOperation | null> | null>(null);
  const activePathRef = useRef(activePath);
  const cursorRef = useRef(cursor);
  const pdfPathRef = useRef(pdfPath);
  const compilingRef = useRef(false);
  const compileRunId = useRef<string | null>(null);
  const settingsRef = useRef(settings);
  const editorRef = useRef<EditorHandle | null>(null);
  const writingSessions = useRef<WritingSessions>(new Map());
  const writingHistory = useRef(new ProjectWritingHistory());
  const writingTrail = useRef<WritingPosition[]>([]);
  const compiledSources = useRef<Record<string, string>>({});
  const currentSources = useRef<{ key: string; documents: Record<string, string> } | null>(null);
  const publishedSources = useRef<typeof currentSources.current>(null);
  const toastId = useRef(0);
  const openRequest = useRef(0);
  const autoCompileBase = useRef('');
  const autoCompilePath = useRef('');
  const demoCompileAttempted = useRef(false);
  const pendingCompile = useRef(false);
  const secretReady = useRef(false);
  const keychainErrorShown = useRef(false);
  const runCompileRef = useRef<(() => Promise<void>) | null>(null);
  const moreActionsRef = useRef<MoreAction[]>([]);

  projectRef.current = project;
  projectConfigRef.current = projectConfig;
  docsRef.current = docs;
  activePathRef.current = activePath;
  cursorRef.current = cursor;
  pdfPathRef.current = pdfPath;
  pdfBytesRef.current = pdfBytes;
  settingsRef.current = settings;

  useEffect(() => { if (project?.root && activePath) rememberActiveFile(project.root, activePath); }, [project?.root, activePath]);
  const activeDoc = activePath ? docs[activePath] : undefined;
  const [writingPath, setWritingPath] = useState<string | null>(null);
  useEffect(() => { setWritingPath(null); }, [activePath, project?.root]);
  const [composing, setComposing] = useState(false);
  const realtimeFiles = useMemo(() => project ? flattenFiles(project.tree).map(file => file.path).sort().join('\0') : '', [project?.tree]);
  const editableFiles = useMemo(() => new Set(realtimeFiles.split('\0')), [realtimeFiles]);
  const realtime = useRealtimePreview(pdfOpen && settings.autoCompile && settings.compileMode !== 'manual', project?.root || null, project?.rootFile || null, settings.engine, docs, composing, realtimeFiles);
  const writingContext = useProjectWriting(project, docs, composing);
  const writingComposition = useWritingComposition(project, activePath || '', docs, settings.visual, composing, writingContext);
  const writingFile = settings.visual && !collabExtension && writingPath && writingComposition?.sources[writingPath] !== undefined ? writingPath : activePath;
  const writingDoc = writingFile ? docs[writingFile] : activeDoc;
  const nativeWriting = useNativeWriting(project, docs, activePath || '', settings.engine, settings.visual && settings.autoCompile && settings.compileMode !== 'manual', composing, writingContext, writingComposition);
  const nativeSessionRef = useRef(nativeWriting.session); nativeSessionRef.current = nativeWriting.session;
  // Keep identity across save flags, but invalidate closed/reopened buffers and engine changes too.
  useMemo(() => {
    const key = [project?.root, project?.rootFile, settings.engine, realtimeFiles].join('\0');
    const documents = Object.fromEntries(Object.values(docs).map(doc => [doc.path, doc.content]));
    const previous = currentSources.current;
    if (!previous || previous.key !== key || Object.keys(previous.documents).length !== Object.keys(documents).length || Object.entries(documents).some(([path, text]) => previous.documents[path] !== text)) {
      currentSources.current = { key, documents };
    }
  }, [docs, project?.root, project?.rootFile, settings.engine, realtimeFiles]);
  const pdfCurrent = Boolean(pdfBytes && publishedSources.current === currentSources.current);
  useEffect(() => { setComposing(false); }, [activePath]);
  const deferredContent = useDeferredValue(writingDoc?.content || '');

  const pushToast = useCallback((message: string, kind: ToastItem['kind'] = 'info', detail?: string) => {
    const id = 'toast-' + ++toastId.current;
    setToasts((current) => [...current.slice(-3), { id, message, kind, detail }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, kind === 'error' ? 6000 : 3800);
  }, []);

  useEffect(() => {
    setLanguage(settings.language);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, aiApiKey: '' }));
  }, [settings]);

  useEffect(() => {
    void window.texpro.setMenuLanguage(language).catch(() => undefined);
  }, [language]);

  useEffect(() => {
    if (!settings.spellcheck) {
      setSpellWords(new Set());
      return;
    }
    let cancelled = false;
    void window.texpro.getSpellWords().then((words) => {
      if (!cancelled) setSpellWords(new Set(words));
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [settings.spellcheck]);

  useEffect(() => {
    void window.texpro.getSecret('aiApiKey').then((key) => {
      if (key) setSettings((current) => ({ ...current, aiApiKey: key }));
    }).finally(() => { secretReady.current = true; });
  }, []);

  useEffect(() => {
    if (!secretReady.current) return;
    const timer = window.setTimeout(() => {
      if (settings.aiApiKey.trim()) {
        void window.texpro.setSecret('aiApiKey', settings.aiApiKey.trim()).then((result) => {
          if (!result.ok && !keychainErrorShown.current) {
            keychainErrorShown.current = true;
            pushToast(tr("app.could.not.store.api.key.in.the.os.keychain"), 'error', result.error || '');
          }
        }).catch(() => undefined);
      } else {
        void window.texpro.deleteSecret('aiApiKey').catch(() => undefined);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [settings.aiApiKey, pushToast, tr]);

  useEffect(() => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, 8)));
  }, [recent]);

  useEffect(() => {
    document.title = writingDoc
      ? `${writingDoc.dirty ? '• ' : ''}${writingDoc.path.split('/').pop()} — TeXPro`
      : 'TeXPro';
  }, [writingDoc]);

  useEffect(() => {
    setOutline(writingDoc ? parseOutline(deferredContent, writingDoc.path) : []);
  }, [deferredContent, writingDoc?.path]);

  useEffect(() => {
    if (!writingFile || !comments.length) return;
    const timer = window.setTimeout(() => {
      let changed = false;
      const next = comments.map((comment) => {
        if (comment.file !== writingFile || !comment.snippet.trim()) return comment;
        const needle = comment.snippet.trim();
        const indices: number[] = [];
        let index = deferredContent.indexOf(needle);
        while (index >= 0 && indices.length < 40) {
          indices.push(index);
          index = deferredContent.indexOf(needle, index + 1);
        }
        if (!indices.length) return comment;
        const lineOf = (position: number) => deferredContent.slice(0, position).split('\n').length;
        const best = indices.map(lineOf).sort((a, b) => Math.abs(a - comment.line) - Math.abs(b - comment.line))[0];
        if (best && best !== comment.line) {
          changed = true;
          return { ...comment, line: best };
        }
        return comment;
      });
      if (changed) {
        setComments(next);
        const currentProject = projectRef.current;
        if (currentProject) void window.texpro.writeFile(`${currentProject.root}/.texpro/comments.json`, JSON.stringify(next, null, 2));
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [deferredContent, writingFile, comments]);

  const effectiveSymbols = useMemo(
    () => {
      const indexed = Object.values(docs).reduce((all, doc) => collectLocalSymbols(doc.content, all, doc.path), symbols);
      const images = new Map(indexed.images.map(image => [image.path, image]));
      for (const asset of assets) images.set(asset.path, { ...asset, label: asset.name });
      return { ...indexed, images: [...images.values()] };
    },
    [docs, symbols, assets],
  );

  const stats = useMemo(
    () => computeStats(deferredContent),
    [deferredContent],
  );

  const notes = useMemo(() => [
    ...(symbols.writingNotes || []).filter(note => !docs[note.file]),
    ...Object.values(docs).flatMap(doc => /\.(tex|ltx)$/i.test(doc.path) ? writingNotes(doc.content, doc.path) : []),
  ], [docs, symbols]);

  const placeholders = useMemo(() => [
    ...(symbols.placeholders || []).filter(item => !docs[item.file]),
    ...Object.values(docs).flatMap(doc => /\.(tex|ltx)$/i.test(doc.path) ? parseWritingAids(doc.content, doc.path).placeholders : []),
  ], [docs, symbols]);

  const bibFiles = useMemo(
    () => (project ? flattenFiles(project.tree).filter((node) => node.ext === '.bib').map((node) => node.path) : []),
    [project],
  );

  const resetBuildForMain = useCallback(() => {
    projectGeneration.current++; syncGeneration.current++; inverseGeneration.current++;
    pendingCompile.current = false;
    if (compileRunId.current) void window.texpro.cancelCompile(compileRunId.current).catch(() => undefined);
    compileRunId.current = null; compilingRef.current = false; setCompiling(false);
    setCompileResult(null); setCompileLog(''); setDiagnostics([]); setBoxHotspots([]);
    pdfPathRef.current = null; pdfBytesRef.current = null;
    setPdfPath(null); setPdfBytes(null); setPreviousPdfBytes(null); setSyncTarget(null); setPage(1);
  }, []);

  const refreshProjectData = useCallback(async () => {
    const currentProject = projectRef.current;
    if (!currentProject) return;
    const generation = projectGeneration.current;
    const request = ++projectRefreshId.current;
    try {
      const [refreshed, nextSymbols, nextAssets] = await Promise.all([
        window.texpro.openProject(currentProject.root),
        window.texpro.projectSymbols(currentProject.root),
        window.texpro.listAssets(currentProject.root),
      ]);
      if (projectRef.current?.root !== currentProject.root || projectGeneration.current !== generation || request !== projectRefreshId.current) return;
      if (projectRef.current.rootFile !== refreshed.rootFile) resetBuildForMain();
      projectRef.current = refreshed;
      setProject(refreshed);
      setSymbols(nextSymbols);
      assetsRef.current = nextAssets;
      setAssets(nextAssets);
      const files = new Set([...flattenFiles(refreshed.tree), ...nextAssets].map(file => file.path));
      setPreviewFile(current => current && !files.has(current) ? null : current);
    } catch {
      // keep the existing index
    }
  }, [resetBuildForMain]);

  const rememberProject = useCallback((next: Project) => {
    setRecent((current) => {
      const entry: RecentProject = { root: next.root, name: next.name, openedAt: Date.now() };
      return [entry, ...current.filter((item) => item.root !== next.root)].slice(0, 8);
    });
  }, []);

  const openFile = useCallback(
    async (path: string, line?: number) => {
      const currentProject = projectRef.current;
      if (!currentProject) return;
      if (!isTextPath(path)) {
        pushToast(tr("app.this.file.is.not.editable.text"), 'info', path.split('/').pop());
        return;
      }
      if (path !== activePathRef.current) setSyncTarget(null);
      const requestId = ++openRequest.current;
      setGotoRequest(null);
      setPreviewFile(null);
      setActivePath(path);
      rememberActiveFile(currentProject.root, path);
      if (!docsRef.current[path]) {
        setOpeningFile(path);
        try {
          const content = await window.texpro.readFile(path);
          if (requestId !== openRequest.current) return;
          setDocs((current) =>
            current[path]
              ? current
              : {
                  ...current,
                  [path]: { path, content, savedContent: content, dirty: false },
                },
          );
        } catch (error) {
          pushToast(tr("app.could.not.open.file"), 'error', String(error));
          setActivePath(null);
        } finally {
          if (requestId === openRequest.current) setOpeningFile(null);
        }
      }
      if (line) setGotoRequest({ file: path, line, key: Date.now() });
    },
    [pushToast],
  );

  const publishWritingHistory = useCallback((prepared: Array<{ file: string; transaction: Transaction; live: boolean }>) => {
    const next = { ...docsRef.current };
    for (const { file, transaction, live } of prepared) {
      const content = transaction.newDoc.toString();
      const savedContent = next[file]?.savedContent ?? transaction.startState.doc.toString();
      next[file] = { path: file, content, savedContent, dirty: content !== savedContent };
      if (live) {
        editorRef.current?.dispatchHistory(transaction, file);
        writingSessions.current.delete(file);
      } else {
        const cached = writingSessions.current.get(file);
        writingSessions.current.set(file, { top: cached?.top ?? 0, left: cached?.left ?? 0, state: transaction.state });
      }
    }
    docsRef.current = next;
    setDocs(next);
  }, []);

  const applyProjectTexts = useCallback((texts: Record<string, string>, edits: Record<string, ChangeSet>, original: Record<string, string>) => {
    const member = Symbol();
    const prepared = Object.entries(edits).filter(([, change]) => !change.empty).map(([file, changes]) => {
      const live = editorRef.current?.getSession(file);
      const source = docsRef.current[file]?.content ?? original[file];
      const cached = writingSessions.current.get(file)?.state;
      const state = live?.state ?? (cached?.doc.toString() === source ? cached : undefined) ?? detachedHistoryState(source);
      if (source !== original[file] || state.doc.toString() !== source) throw new Error(tr("app.document.changed.try.again"));
      const transaction = projectEdit(state, changes, member);
      if (transaction.newDoc.toString() !== texts[file]) throw new Error(tr("app.document.changed.try.again"));
      return { file, transaction, live: !!live };
    });
    publishWritingHistory(prepared);
    writingHistory.current.recordGroup(member, prepared.map(item => item.file));
  }, [publishWritingHistory]);

  const projectHistory = useCallback((redo: boolean) => {
    if (collabExtension) return false;
    if (composing || closingProject.current || fileOperation.current) return true;
    const history = writingHistory.current, step = history.getStep(redo);
    if (!step) return true;
    const prepared = [];
    for (const file of step.files) {
      const live = editorRef.current?.getSession(file);
      const state = live?.state ?? writingSessions.current.get(file)?.state;
      const source = docsRef.current[file]?.content;
      const transaction = state && source !== undefined && state.doc.toString() === source ? historyTransaction(state, step, redo) : undefined;
      if (!transaction) {
        history.clear();
        pushToast(tr("app.document.changed.try.again"), 'info');
        return true;
      }
      prepared.push({ file, transaction, live: !!live });
    }
    const target = prepared.find(item => item.file === editorRef.current?.getPath()) || prepared[0];
    publishWritingHistory(prepared);
    history.advance(redo);
    if (target.live) editorRef.current?.focusHistory(target.file);
    else {
      writingSessions.current.get(target.file)!.focusOnMount = true;
      void openFile(target.file);
    }
    return true;
  }, [collabExtension, composing, openFile, publishWritingHistory, pushToast]);
  const renameProjectLabel = useCallback(async (before: string, after: string) => {
    const current = projectRef.current, generation = projectGeneration.current;
    if (!current) throw new Error(tr("app.open.a.project.first"));
    const files = flattenFiles(current.tree).filter(file => /\.(tex|ltx)$/i.test(file.path));
    const entries = await Promise.all(files.map(async file => [file.path, docsRef.current[file.path]?.content ?? await window.texpro.readFile(file.path)] as const));
    if (generation !== projectGeneration.current) throw new Error(tr("app.project.changed.try.again"));
    // Any typing while reading invalidates the proposal, rather than overwriting that typing.
    const sources = Object.fromEntries(entries);
    if (entries.some(([file, text]) => docsRef.current[file] && docsRef.current[file].content !== text)) throw new Error(tr("app.document.changed.try.again"));
    const result = renameLabels(sources, before, after);
    const originals = Object.fromEntries(Object.keys(result.texts).map(file => [file, sources[file]]));
    const edits = Object.fromEntries(Object.entries(result.edits).map(([file, changes]) => [file, ChangeSet.of(changes, sources[file].length)]));
    applyProjectTexts(result.texts, edits, originals);
    pushToast(tr("app.label.and.references.updated"), 'success', tr("app.count.occurrences.in.files.files", { count: result.count, files: Object.keys(result.texts).length }));
    return result.count;
  }, [applyProjectTexts, pushToast]);

  const insertPlaceholder = useCallback(async (kind: PlaceholderKind = 'text') => {
    const current = projectRef.current, editor = editorRef.current, file = editorRef.current?.getPath() || activePathRef.current, generation = projectGeneration.current;
    if (!current?.rootFile || !editor || !file || !/\.(tex|ltx)$/i.test(file)) { pushToast(tr("app.choose.main.file"), 'info'); return; }
    const source = editor.getContent(), selection = editor.getSelectionRange(), main = current.rootFile;
    try {
      const mainSource = docsRef.current[main]?.content ?? await window.texpro.readFile(main);
      if (generation !== projectGeneration.current || editorRef.current !== editor || editor.getContent() !== source || JSON.stringify(editor.getSelectionRange()) !== JSON.stringify(selection) || docsRef.current[main] && docsRef.current[main].content !== mainSource) throw new Error(tr("app.document.changed.try.again"));
      const sources = { [main]: mainSource, [file]: source };
      const plan = planPlaceholder(sources, main, file, selection, kind, editor.getSelection() || 'TODO');
      applyProjectTexts(plan.after, plan.changes, plan.before);
      editor.selectRange(plan.from, plan.to);
    } catch (error) { pushToast(tr.text(error instanceof Error ? error.message : String(error)), 'error'); }
  }, [applyProjectTexts, pushToast]);

  const applyChineseTypography = useCallback(async () => {
    const current = projectRef.current, main = current?.rootFile, generation = projectGeneration.current;
    if (!current || !main) { pushToast(tr("app.choose.main.file"), 'info'); return; }
    try {
      const before = docsRef.current[main]?.content ?? await window.texpro.readFile(main);
      if (generation !== projectGeneration.current || docsRef.current[main] && docsRef.current[main].content !== before) throw new Error(tr("app.document.changed.try.again"));
      const after = applyCtexTypography(before);
      if (after !== before) {
        const edits = { [main]: ChangeSet.of(textChange(before, after), before.length) };
        applyProjectTexts({ [main]: after }, edits, { [main]: before });
      }
      setSettings(value => ({ ...value, engine: value.engine === 'lualatex' ? 'lualatex' : 'xelatex' }));
      editorRef.current?.focus(); pushToast(tr("app.chinese.writing.typography.applied.to.the.main.file"), 'success');
    } catch (error) { pushToast(tr.text(error instanceof Error ? error.message : String(error)), 'error'); }
  }, [applyProjectTexts, pushToast]);

  const saveDoc = useCallback(
    async (path: string, notify: boolean) => {
      const pending = fileOperation.current;
      if (pending) { const operation = await pending; if (operation) path = movedPath(path, operation); }
      return saveQueue.current.run(async () => {
        const doc = docsRef.current[path];
        if (!doc || !doc.dirty) {
          if (notify) pushToast(tr("app.no.changes.to.save"), 'info');
          return true;
        }
        const snapshot = doc.content;
        try {
          await window.texpro.writeFile(path, snapshot);
          const current = docsRef.current;
          const latest = current[path];
          if (latest) {
            const next = {
              ...current,
              [path]: {
                ...latest,
                savedContent: snapshot,
                dirty: latest.content !== snapshot,
              },
            };
            docsRef.current = next; setDocs(next);
          }
          if (notify) {
            pushToast(tr("app.saved"), 'success', path.split('/').pop());
            const currentProject = projectRef.current;
            if (currentProject && !gitManagedRef.current) void window.texpro.historyCommit(currentProject.root, 'save');
          }
          return true;
        } catch (error) {
          pushToast(tr("app.save.failed"), 'error', String(error));
          return false;
        }
      });
    },
    [pushToast],
  );

  const saveAll = useCallback(async () => {
    if (fileOperation.current) await fileOperation.current;
    for (let pass = 0; pass < 5; pass++) {
      const dirty = Object.values(docsRef.current).filter((doc) => doc.dirty);
      if (!dirty.length) { await saveQueue.current.idle(); return !Object.values(docsRef.current).some(doc => doc.dirty); }
      for (const doc of dirty) if (!(await saveDoc(doc.path, false))) return false;
    }
    return !Object.values(docsRef.current).some(doc => doc.dirty);
  }, [saveDoc]);

  useEffect(() => window.texpro.onPrepareClose(({ id }) => {
    void (async () => {
      if (closingProject.current) { window.texpro.finishClose(id, false); return; }
      closingProject.current = true; setClosing(true);
      let saved = false;
      try {
        saved = await saveAll();
        if (saved) {
          if (compileRunId.current) await window.texpro.cancelCompile(compileRunId.current);
          await window.texpro.stopNativeWriting(nativeSessionRef.current);
          await window.texpro.stopCollab();
        }
      } catch { saved = false; }
      finally {
        window.texpro.finishClose(id, saved);
        closingProject.current = false; setClosing(false);
      }
    })();
  }), [saveAll]);

  const saveActive = useCallback(async () => {
    const path = editorRef.current?.getPath() || activePathRef.current;
    const dirty = Object.values(docsRef.current).some(doc => doc.dirty);
    if (!(await saveAll())) return;
    pushToast(tr(dirty ? "app.saved" : "app.no.changes.to.save"), dirty ? 'success' : 'info', path?.split('/').pop());
    const current = projectRef.current;
    if (dirty && current && !gitManagedRef.current) void window.texpro.historyCommit(current.root, 'save');
  }, [saveAll, pushToast]);


  const loadProject = useCallback(
    async (next: Project) => {
      if (projectRef.current && !(await saveAll())) return;
      await window.texpro.stopNativeWriting(nativeSessionRef.current);
      const generation = ++projectGeneration.current;
      pendingCompile.current = false;
      if (compileRunId.current) await window.texpro.cancelCompile(compileRunId.current);
      compileRunId.current = null;
      compilingRef.current = false;
      setCompiling(false);
      syncGeneration.current++;
      inverseGeneration.current++;
      navigationGeneration.current++;
      openRequest.current++;
      activePathRef.current = null;
      projectRef.current = next;
      writingHistory.current.clear();
      writingSessions.current = new Map(); writingTrail.current = []; compiledSources.current = {};
      setProject(next);
      setDocs({});
      docsRef.current = {};
      setActivePath(null);
      setPreviewFile(null);
      setOutline([]);
      setCompileResult(null);
      setCompileLog('');
      setDiagnostics([]);
      setBoxHotspots([]);
      setPdfBytes(null);
      setPreviousPdfBytes(null);
      setPdfPath(null);
      pdfPathRef.current = null;
      setSyncTarget(null);
      setProblemsOpen(false);
      setPage(1);
      setGotoRequest(null);
      setSymbols(emptySymbols);
      setAssets([]);
      autoCompileBase.current = '';
      autoCompilePath.current = '';
      demoCompileAttempted.current = false;
      rememberProject(next);

      let loadedConfig = defaultProjectConfig;
      try {
        const configPath = `${next.root}/.texpro/project.json`;
        if (await window.texpro.fileExists(configPath)) {
          const rawConfig = await window.texpro.readFile(configPath);
          loadedConfig = normalizeProjectConfig(JSON.parse(rawConfig));
        }
      } catch {
        // use defaults for projects without a config
      }
      if (generation !== projectGeneration.current) return;
      projectConfigRef.current = loadedConfig;
      setProjectConfig(loadedConfig);

      window.texpro
        .projectSymbols(next.root)
        .then((found) => { if (generation === projectGeneration.current) setSymbols(found); })
        .catch(() => undefined);
      window.texpro
        .listAssets(next.root)
        .then((found) => { if (generation === projectGeneration.current) setAssets(found); })
        .catch(() => { if (generation === projectGeneration.current) setAssets([]); });
      setComments([]);
      const commentsPath = `${next.root}/.texpro/comments.json`;
      if (await window.texpro.fileExists(commentsPath)) {
        void window.texpro
          .readFile(commentsPath)
          .then(async (raw) => {
            const parsed = JSON.parse(raw) as ReviewComment[];
            const anchored = await reanchorComments(next.root, next.tree, parsed);
            if (generation !== projectGeneration.current) return;
            setComments(anchored);
            if (JSON.stringify(anchored) !== JSON.stringify(parsed)) {
              await window.texpro.writeFile(commentsPath, JSON.stringify(anchored, null, 2));
            }
          })
          .catch(() => undefined);
      }

      if (generation !== projectGeneration.current) return;
      const remembered = resumeFile(next.root);
      const target = remembered && flattenFiles(next.tree).some(file => file.path === remembered && isTextPath(file.path)) ? remembered : next.rootFile || findFirstTex(next.tree);
      if (!target) {
        pushToast(tr("app.no.tex.file.found"), 'info', tr("app.create.a.file.with.documentclass.to.begin"));
        return;
      }
      await openFile(target);

      if (!next.rootFile || generation !== projectGeneration.current) return;
      const cached = fileFromBuild(next.root, next.rootFile, loadedConfig.directories.build);
      try {
        if (await window.texpro.fileExists(cached)) {
          const bytes = await window.texpro.readPdf(cached);
          if (generation !== projectGeneration.current) return;
          setPdfBytes(bytes);
          setPreviousPdfBytes(null);
          setPdfPath(cached);
          pdfPathRef.current = cached;
        }
      } catch {
        // a stale or unreadable build is not an error worth interrupting the user
      }
    },
    [openFile, pushToast, rememberProject, saveAll],
  );

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      window.texpro
        .listUserTemplates()
        .then((templates) => {
          if (!cancelled) setUserTemplates(templates);
        })
        .catch(() => undefined);
      if (WELCOME_ONLY) return;
      if (SMOKE) {
        try {
          const demo = await window.texpro.createDemoProject();
          if (!cancelled) await loadProject(demo);
        } catch (error) {
          pushToast(tr("app.demo.project.failed.to.open"), 'error', String(error));
        }
        return;
      }
      const latest = loadRecent()[0];
      if (latest) {
        try {
          const next = await window.texpro.openProject(latest.root);
          if (!cancelled) await loadProject(next);
        } catch {
          setRecent((current) => current.filter((item) => item.root !== latest.root));
        }
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, [loadProject, pushToast]);



  useEffect(() => {
    if (!collabExtension || !collabFile || !activePath) return;
    if (collabFile !== activePath) {
      setCollabExtension(null);
      setCollabFile(null);
    }
  }, [activePath, collabExtension, collabFile]);

  useEffect(() => {
    if (!zeroMode) return;
    const handler = (event: KeyboardEvent) => { if (event.key === 'Escape') setZeroMode(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [zeroMode]);

  useEffect(() => {
    if (!project) {
      setGitManaged(false);
      return;
    }
    let cancelled = false;
    const check = () => { void window.texpro.gitStatus(project.root).then((status) => {
      if (!cancelled) setGitManaged(Boolean(status.initialized));
    }).catch(() => { if (!cancelled) setGitManaged(false); }); };
    check();
    window.addEventListener('focus', check);
    return () => { cancelled = true; window.removeEventListener('focus', check); };
  }, [project?.root]);

  useEffect(() => {
    if (!project) {

      setCustomCompletions([]);
      setActions(defaultActions);
      return;
    }
    let cancelled = false;
    const root = project.root;
    const readOptional = async (file: string) => {
      try { return (await window.texpro.fileExists(file)) ? await window.texpro.readFile(file) : ''; }
      catch { return ''; }
    };
    Promise.all([
      readOptional(`${root}/.texpro/completions.cwl`),
      readOptional(`${root}/.texpro/macros.json`),
      readOptional(`${root}/.texpro/actions.json`),
      window.texpro.scanCwlSources(root).catch(() => []),
    ]).then(([cwl, macros, actionText, scanned]) => {
      if (cancelled) return;
      const cwlItems = [parseCwl(cwl), ...scanned.map((file) => parseCwl(file.content))].flat();
      const seen = new Set<string>();
      const uniqueCwl = cwlItems.filter((item) => {
        const key = `${item.label}:${item.template}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const items = [...uniqueCwl, ...parseMacros(macros)];
      setCustomCompletions(items);

      setActions(parseActions(actionText) || defaultActions);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [project?.root]);

  useEffect(() => {
    if (!settings.autoSave || !Object.values(docs).some(doc => doc.dirty)) return;
    const timer = window.setTimeout(() => {
      for (const doc of Object.values(docsRef.current)) if (doc.dirty) void saveDoc(doc.path, false);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [docs, saveDoc, settings.autoSave]);

  useEffect(() => {
    const unsubscribe = window.texpro.onMcpElicitation((payload) => setElicitation(payload));
    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = window.texpro.onCompileOutput((output) => {
      if (!compileRunId.current || output.runId !== compileRunId.current) return;
      if (output.stream === 'meta') {
        setCompileLog((current) => (current + '\n' + output.text).slice(-90000));
      } else {
        setCompileLog((current) => (current + output.text).slice(-90000));
      }
    });
    return unsubscribe;
  }, []);

  const runCompile = useCallback(async () => {
    if (compilingRef.current) {
      pendingCompile.current = true;
      return;
    }
    const currentProject = projectRef.current;
    const currentFile = activePathRef.current;
    if (!currentProject || compilingRef.current || closingProject.current) return;
    const generation = projectGeneration.current;
    compilingRef.current = true;
    setCompiling(true);
    setStatus('Typesetting');
    setCompileLog('');
    const runId = 'run-' + Date.now();
    compileRunId.current = runId;
    try {
      const saved = await saveAll();
      if (!saved || generation !== projectGeneration.current) return;
      const compileProject = await window.texpro.openProject(currentProject.root);
      if (generation !== projectGeneration.current) return;
      if (currentProject.rootFile !== compileProject.rootFile) {
        pdfPathRef.current = null; pdfBytesRef.current = null; setPdfPath(null); setPdfBytes(null); setPreviousPdfBytes(null);
        setSyncTarget(null); setCompileResult(null); setDiagnostics([]); setBoxHotspots([]);
        syncGeneration.current++; inverseGeneration.current++;
      }
      projectRef.current = compileProject; setProject(compileProject);
      if (!compileProject.rootFile) {
        setSidebarOpen(true); setSidebarTab('files'); setStatus('Ready');
        pushToast(tr("app.choose.main.file"), 'error', compileProject.rootError || undefined);
        return;
      }
      const publication = currentSources.current;
      const sourceSnapshot = Object.fromEntries(Object.values(docsRef.current).map(doc => [doc.path, doc.content]));
      const result = await window.texpro.compile({
        projectRoot: currentProject.root,
        activeFile: currentFile,
        rootFile: compileProject.rootFile,
        engine: settingsRef.current.engine,
        runId,
        buildDir: projectConfigRef.current.directories.build,
      });
      if (generation !== projectGeneration.current || compileRunId.current !== runId) return;
      setCompileResult(result);
      compiledSources.current = sourceSnapshot;
      setDiagnostics(result.diagnostics || []);
      if (result.cancelled) {
        setStatus(tr("app.compilation.cancelled"));
        pushToast(tr("app.compilation.cancelled"), 'info');
      } else if (result.ok && result.pdfPath) {
        const bytes = await window.texpro.readPdf(result.pdfPath);
        if (generation !== projectGeneration.current || compileRunId.current !== runId) return;
        if (pdfBytesRef.current?.length) setPreviousPdfBytes(pdfBytesRef.current);
        publishedSources.current = publication;
        pdfBytesRef.current = bytes;
        setPdfBytes(bytes);
        setPdfPath(result.pdfPath);
        pdfPathRef.current = result.pdfPath;
        setStatus(msg("app.compiled.in.duration", { duration: formatDuration(result.duration) }));
        pushToast(msg("app.compiled"), 'success', `${result.engine} · ${formatDuration(result.duration)}`);
      } else {
        setProblemsOpen(true);
        setStatus(msg("app.compile.failed"));
        pushToast(
          msg("app.compile.failed"),
          'error',
          result.error || tr("app.errors.errors.warnings.warnings", { errors: result.errorCount || 0, warnings: result.warningCount || 0 }),
        );
      }
    } catch (error) {
      if (generation !== projectGeneration.current) return;
      setStatus('Compile failed');
      pushToast(tr("app.compiler.error"), 'error', String(error));
    } finally {
      if (compileRunId.current === runId) {
        compilingRef.current = false;
        compileRunId.current = null;
        setCompiling(false);
      }
    }
  }, [pushToast, saveAll]);

  const ensureCompiled = useCallback(async () => {
    if (compilingRef.current || closingProject.current) return false;
    const generation = projectGeneration.current;
    const current = () => Boolean(pdfBytesRef.current && publishedSources.current && publishedSources.current === currentSources.current);
    if (current()) return true;
    await runCompile();
    return generation === projectGeneration.current && current();
  }, [runCompile]);

  const handleCloseProject = useCallback(async () => {
    if (!projectRef.current || closingProject.current) return;
    closingProject.current = true; setClosing(true);
    pendingCompile.current = false;
    try {
      if (!(await saveAll())) return;
      await window.texpro.stopNativeWriting(nativeSessionRef.current);
      if (compileRunId.current) await window.texpro.cancelCompile(compileRunId.current);
      await window.texpro.stopCollab();
      projectGeneration.current++; syncGeneration.current++; inverseGeneration.current++; navigationGeneration.current++; openRequest.current++;
      compileRunId.current = null; compilingRef.current = false; setCompiling(false);
      projectRef.current = null; setProject(null);
      writingHistory.current.clear();
      writingSessions.current = new Map(); writingTrail.current = []; compiledSources.current = {};
      docsRef.current = {}; setDocs({}); activePathRef.current = null; setActivePath(null); setOpeningFile(null);
      pdfPathRef.current = null; pdfBytesRef.current = null; setPdfPath(null); setPdfBytes(null); setPreviousPdfBytes(null);
      setPreviewFile(null); setOutline([]); setSymbols(emptySymbols); setAssets([]); setComments([]); setGotoRequest(null);
      setSyncTarget(null); setCompileResult(null); setCompileLog(''); setDiagnostics([]); setBoxHotspots([]); setPage(1);
      setProblemsOpen(false); setPdfOpen(false); setStatus('Ready'); setCursor({line:1,column:1,selected:0});
      projectConfigRef.current = defaultProjectConfig; setProjectConfig(defaultProjectConfig);
      setCollabExtension(null); setCollabFile(null); setCollabOpen(false); setSchematicMode(null);
      setTemplatesOpen(false); setWorkshopOpen(false); setImportOpen(false); setMcpOpen(false); setElicitation(null);
      setProjectStudioOpen(false); setLayoutOpen(false); setTableRequest(null); setTikzOpen(false); setChartOpen(false);
      setBibOpen(false); setDoctorOpen(false); setExportOpen(false); setCommentsOpen(false); setAiOpen(false);
      setArxivOpen(false); setGraphOpen(false); setFontOpen(false); setVersionOpen(false); setBackupOpen(false);
      setInkOpen(false); setGitOpen(false); setPackageOpen(false); setCommandOpen(false); setPaperApiOpen(false);
      setCrewOpen(false); setPaperOpen(false); setPluginOpen(false); setPaletteOpen(false); setZeroMode(false);
    } catch (error) { pushToast(tr("app.could.not.close.project"), 'error', String(error)); }
    finally { closingProject.current = false; setClosing(false); }
  }, [saveAll, pushToast]);

  runCompileRef.current = runCompile;

  const cancelCompile = useCallback(async () => {
    pendingCompile.current = false;
    const runId = compileRunId.current;
    if (!runId) return;
    try {
      const result = await window.texpro.cancelCompile(runId);
      if (result.ok) {
        setStatus(tr("app.cancelling"));
        pushToast(tr("app.cancelling"), 'info');
      } else {
        pushToast(tr("app.could.not.cancel.compilation"), 'error', result.error);
      }
    } catch (error) {
      pushToast(tr("app.could.not.cancel.compilation"), 'error', String(error));
    }
  }, [pushToast]);

  useEffect(() => {
    syncGeneration.current++;
    inverseGeneration.current++;
    setSyncTarget(null);
  }, [project?.root, activePath, pdfBytes]);

  const forwardSync = useCallback(
    async (line = cursorRef.current.line, column = cursorRef.current.column, quiet = true) => {
      const currentProject = projectRef.current;
      const texFile = editorRef.current?.getPath() || activePathRef.current;
      const currentPdf = pdfPathRef.current;
      if (!currentProject || !texFile || !currentPdf) {
        if (!quiet) pushToast(tr("app.compile.first.to.enable.synctex"), 'info');
        return;
      }
      if (quiet && Date.now() < syncPauseUntil.current) return;
      const request = ++syncGeneration.current;
      try {
        const result = await window.texpro.syncForward({
          projectRoot: currentProject.root,
          texFile,
          pdfFile: currentPdf,
          line,
          column: Math.max(0, column - 1),
        });
        if (request !== syncGeneration.current || currentPdf !== pdfPathRef.current || texFile !== (editorRef.current?.getPath() || activePathRef.current)) return;
        if (result.ok && result.page) {
          setSyncTarget((previous) => quiet && previous?.sourceLine === line && previous.page === result.page ? previous : ({
            page: result.page!,
            x: result.x || 0,
            y: result.y || 0,
            width: result.width,
            height: result.height,
            bounds: result.bounds,
            manual: !quiet,
            sourceLine: line,
            key: Date.now(),
          }));
          if (!quiet) setPdfOpen(true);
        } else if (!quiet) {
          pushToast(tr("app.no.synctex.result"), 'error', result.error);
        }
      } catch (error) {
        if (!quiet && request === syncGeneration.current) pushToast(tr("app.forward.search.failed"), 'error', String(error));
      }
    },
    [pushToast],
  );

  const manualForwardSync = useCallback(() => {
    void ensureCompiled().then(ready => { if (ready) void forwardSync(cursorRef.current.line, cursorRef.current.column, false); });
  }, [forwardSync, ensureCompiled]);

  useEffect(() => {
    if (!pdfCurrent || !settings.followCursor || !pdfOpen || !pdfPath || !activePath || compiling) return;
    const timer = window.setTimeout(() => {
      if (document.activeElement?.closest('.cm-editor')) void forwardSync(cursor.line, cursor.column, true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [cursor.line, cursor.column, settings.followCursor, pdfOpen, pdfPath, activePath, compiling, forwardSync, pdfCurrent]);

  useEffect(() => {
    if (realtime.running || !settings.autoCompile || settings.compileMode === 'manual' || !writingDoc) return;
    if (settings.compileMode === 'pdfOpen' && !pdfOpen) return;
    const key = `${writingDoc.path}:${writingDoc.content}`;
    if (autoCompilePath.current !== writingDoc.path) {
      autoCompilePath.current = writingDoc.path;
      autoCompileBase.current = key;
      return;
    }
    if (autoCompileBase.current === key) return;
    autoCompileBase.current = key;
    const timer = window.setTimeout(() => {
      if (!compilingRef.current) void runCompile();
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [writingDoc?.content, writingDoc?.path, settings.autoCompile, settings.compileMode, pdfOpen, realtime.running, runCompile]);

  useEffect(() => {
    if (!pdfPath) {
      setBoxHotspots([]);
      return;
    }
    const boxes = diagnostics.filter((item) => item.source === 'typeset' && item.line).slice(0, 80);
    if (!boxes.length) {
      setBoxHotspots([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const spots = [];
      for (const box of boxes) {
        if (cancelled) return;
        const file = box.file || activePathRef.current;
        if (!file) continue;
        try {
          const result = await window.texpro.syncForward({
            projectRoot: projectRef.current?.root || '',
            texFile: file,
            pdfFile: pdfPath,
            line: box.line || 1,
            column: 1,
          });
          if (result.ok && result.page) {
            spots.push({
              page: result.page,
              x: result.x || 0,
              y: result.y || 0,
              width: result.width || 120,
              height: result.height || 12,
              ...(result.bounds || {}),
              message: box.message,
              severity: box.box || (/^Underfull/.test(box.message) ? 'underfull' : 'overfull'),
            });
          }
        } catch {
          // ignore unavailable SyncTeX for a box
        }
      }
      if (!cancelled) setBoxHotspots(spots as import('./types').BoxHotspot[]);
    })();
    return () => { cancelled = true; };
  }, [diagnostics, pdfPath]);

  useEffect(() => {
    if (!project || pdfBytes || compiling || demoCompileAttempted.current) return;
    if (project.name !== 'demo-project' || realtime.running || !settings.autoCompile || settings.compileMode === 'manual' || (settings.compileMode === 'pdfOpen' && !pdfOpen)) return;
    demoCompileAttempted.current = true;
    const timer = window.setTimeout(() => void runCompile(), 1100);
    return () => window.clearTimeout(timer);
  }, [project, pdfBytes, compiling, runCompile, realtime.running, settings.autoCompile, settings.compileMode, pdfOpen]);

  const gotoLocation = useCallback(
    async (file: string | undefined, line: number, column?: number, flash = false, endLine?: number, select = false) => {
      const origin = editorRef.current?.getPosition();
      if (origin) { writingTrail.current.push(origin); writingTrail.current = writingTrail.current.slice(-80); }
      const navigation = ++navigationGeneration.current;
      if (file && !editorRef.current?.getSession(normalizeFile(file)) && normalizeFile(file) !== normalizeFile(activePathRef.current || '')) {
        await openFile(normalizeFile(file));
      }
      if (navigation === navigationGeneration.current) setGotoRequest({ file: file ? normalizeFile(file) : undefined, line, column, endLine, select, key: navigation, flash });
    },
    [openFile],
  );

  const returnToWriting = useCallback(async () => {
    const point = writingTrail.current.pop(); if (!point) return;
    const generation = projectGeneration.current;
    if (!editorRef.current?.getSession(point.file)) await openFile(point.file);
    else { editorRef.current.restorePosition(point); return; }
    for (let frame = 0; frame < 30 && editorRef.current?.getPath() !== point.file; frame++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (generation === projectGeneration.current && editorRef.current?.getPath() === point.file) editorRef.current.restorePosition(point);
  }, [openFile]);

  useEffect(() => {
    const back = (event: KeyboardEvent) => { if ((event.metaKey || event.ctrlKey) && event.altKey && event.key === 'ArrowLeft') { event.preventDefault(); void returnToWriting(); } };
    window.addEventListener('keydown', back);
    return () => window.removeEventListener('keydown', back);
  }, [returnToWriting]);

  useEffect(() => {
    const jump = (event: Event) => {
      const target = (event as CustomEvent<{ file: string; line: number }>).detail;
      const root = projectRef.current?.root;
      if (root && target?.file.startsWith(root + '/')) void gotoLocation(target.file, target.line, 1, true);
    };
    const nativeJump = async (event: Event) => {
      const target = (event as CustomEvent<{ file: string; line: number; source: string }>).detail;
      const owner = projectRef.current;
      if (!owner || !target?.file.startsWith(owner.root + '/')) return;
      const current = docsRef.current[target.file]?.content ?? await window.texpro.readFile(target.file).catch(() => null);
      if (projectRef.current === owner && current === target.source) void gotoLocation(target.file, target.line, 1, true);
    };
    window.addEventListener('texpro:native-writing-jump', nativeJump);
    window.addEventListener('texpro:writing-jump', jump);
    return () => { window.removeEventListener('texpro:writing-jump', jump); window.removeEventListener('texpro:native-writing-jump', nativeJump); };
  }, [gotoLocation]);

  const toggleNote = useCallback(async (note: WritingNote) => {
    const generation = projectGeneration.current;
    await gotoLocation(note.file, note.line);
    for (let frame = 0; frame < 30 && editorRef.current?.getPath() !== note.file; frame++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (generation !== projectGeneration.current || editorRef.current?.getPath() !== note.file) return;
    if (!editorRef.current.toggleNote(note)) { pushToast(tr("app.note.moved.refreshing.its.location"), 'info'); void refreshProjectData(); }
  }, [gotoLocation, pushToast, refreshProjectData]);

  const openPlaceholder = useCallback(async (item: WritingPlaceholder) => {
    const generation = projectGeneration.current;
    await gotoLocation(item.file, item.line);
    for (let n = 0; n < 30 && editorRef.current?.getPath() !== item.file; n++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const editor = editorRef.current;
    if (generation !== projectGeneration.current || editor?.getPath() !== item.file) return;
    const found = parseWritingAids(editor.getContent(), item.file).placeholders.find(value => value.from === item.from && value.source === item.source);
    if (found) editor.selectRange(found.from, found.to);
    else { pushToast(tr("app.placeholder.moved.select.it.again"), 'info'); void refreshProjectData(); }
  }, [gotoLocation, pushToast, refreshProjectData]);

  const handleDiagnosticClick = useCallback(
    (diagnostic: Diagnostic) => {
      if (!diagnostic.line) {
        pushToast(diagnostic.message, 'info');
        return;
      }
      void gotoLocation(diagnostic.file, diagnostic.line, diagnostic.column);
    },
    [gotoLocation, pushToast],
  );

  const handleInverse = useCallback(
    async (pageNumber: number, x: number, y: number, points?: { x: number; y: number }[]) => {
      const currentProject = projectRef.current;
      const currentPdf = pdfPathRef.current;
      if (!currentProject || !currentPdf) return;
      const request = ++inverseGeneration.current;
      syncGeneration.current++;
      syncPauseUntil.current = Date.now() + 1800;
      try {
        const results = await Promise.all((points?.length ? points.slice(0, 7) : [{ x, y }]).map((point) => window.texpro.syncInverse({
          projectRoot: currentProject.root,
          pdfFile: currentPdf,
          page: pageNumber,
          x: point.x,
          y: point.y,
        })));
        if (request !== inverseGeneration.current || currentPdf !== pdfPathRef.current || currentProject.root !== projectRef.current?.root) return;
        const valid = results.filter((result) => result.ok && result.file && result.line);
        const groups = new Map<string, typeof valid>();
        for (const result of valid) {
          const file = normalizeFile(result.file!);
          groups.set(file, [...(groups.get(file) || []), result]);
        }
        const match = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0];
        if (match) {
          const [file, locations] = match;
          const lines = locations.map((result) => result.line!);
          syncPauseUntil.current = Date.now() + 1800;
          await gotoLocation(file, Math.min(...lines), locations[0].column, true, Math.max(...lines), true);
          if (groups.size > 1) pushToast(tr("app.region.crosses.source.files.showing.the.largest.matching.range"), 'info');
        } else {
          pushToast(tr("app.no.source.location.at.this.point"), 'info', results[0]?.error);
        }
      } catch (error) {
        if (request === inverseGeneration.current) pushToast(tr("app.inverse.search.failed"), 'error', String(error));
      }
    },
    [gotoLocation, pushToast],
  );

  const handleOpenFolder = useCallback(async () => {
    try {
      const next = await window.texpro.openProjectDialog();
      if (next) await loadProject(next);
    } catch (error) {
      pushToast(tr("app.could.not.open.project"), 'error', String(error));
    }
  }, [loadProject, pushToast]);

  const handleDemo = useCallback(async () => {
    try {
      const next = await window.texpro.createDemoProject();
      await loadProject(next);
    } catch (error) {
      pushToast(tr("app.could.not.create.demo.project"), 'error', String(error));
    }
  }, [loadProject, pushToast]);

  useEffect(() => {
    if (!project) return;
    const root = project.root;
    let cancelled = false, checking = false;
    const check = async () => {
      if (cancelled || checking || document.hidden) return;
      checking = true;
      const generation = projectGeneration.current;
      try {
        const found = await window.texpro.listAssets(root);
        if (cancelled || projectRef.current?.root !== root || generation !== projectGeneration.current) return;
        const previous = assetsRef.current;
        if (found.length !== previous.length || found.some((asset, i) => asset.path !== previous[i]?.path || asset.modified !== previous[i]?.modified || asset.size !== previous[i]?.size)) {
          await refreshProjectData();
        }
      } catch {
        // A temporarily unavailable project must not erase the current index.
      } finally { checking = false; }
    };
    const timer = window.setInterval(() => void check(), 2500);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [project?.root, refreshProjectData]);

  const handleImportAssets = useCallback(async () => {
    const currentProject = projectRef.current;
    if (!currentProject) return;
    try {
      await window.texpro.importAssets(currentProject.root, projectConfigRef.current.directories.assets);
      if (projectRef.current?.root !== currentProject.root) return;
      await refreshProjectData();
      pushToast(msg("app.asset.imported"), 'success', msg("app.asset.library"));
    } catch (error) {
      pushToast(msg("app.could.not.import.assets"), 'error', String(error));
    }
  }, [pushToast, refreshProjectData, msg]);

  const handleDeleteAsset = useCallback(
    async (asset: AssetItem) => {
      const currentProject = projectRef.current;
      if (!currentProject) return;
      try {
        await window.texpro.deleteAsset(currentProject.root, asset.path);
        if (projectRef.current?.root !== currentProject.root) return;
        await refreshProjectData();
        pushToast(msg("app.asset.deleted"), 'success', asset.name);
      } catch (error) {
        pushToast(msg("app.could.not.delete.asset"), 'error', String(error));
      }
    },
    [pushToast, refreshProjectData, msg],
  );


  const handleCreateFromTemplate = useCallback(
    async (template: TemplateItem, meta: TemplateMeta) => {
      try {
        const content = fillTemplate(template.content, meta);
        const next = await window.texpro.createProject({
          name: slugify(meta.projectName || template.name),
          engine: template.engine,
          files: [{ path: 'main.tex', content }],
        });
        if (!next) return false;
        setSettings((current) => ({ ...current, engine: template.engine }));
        await loadProject(next);
        pushToast(msg("app.project.created"), 'success', next.name);
        return true;
      } catch (error) {
        pushToast(msg("app.could.not.create.project"), 'error', String(error));
        return false;
      }
    },
    [loadProject, pushToast, msg],
  );

  const handleSaveTemplate = useCallback(
    async (name: string, description: string, content: string, engine: TemplateItem['engine']) => {
      try {
        const item = await window.texpro.saveUserTemplate({ name, description, engine, content });
        setUserTemplates((current) => [...current, item].sort((a, b) => a.name.localeCompare(b.name)));
        pushToast(msg("app.template.saved"), 'success', item.name);
      } catch (error) {
        pushToast(msg("app.could.not.save.template"), 'error', String(error));
      }
    },
    [pushToast, msg],
  );

  const handleDeleteTemplate = useCallback(
    async (id: string) => {
      try {
        const next = await window.texpro.deleteUserTemplate(id);
        setUserTemplates(next);
        pushToast(msg("app.template.deleted"), 'success');
      } catch (error) {
        pushToast(msg("app.could.not.delete.template"), 'error', String(error));
      }
    },
    [pushToast, msg],
  );


  const handleRecent = useCallback(
    async (entry: RecentProject) => {
      try {
        const next = await window.texpro.openProject(entry.root);
        await loadProject(next);
      } catch (error) {
        setRecent((current) => current.filter((item) => item.root !== entry.root));
        pushToast(tr("app.project.is.no.longer.available"), 'error', String(error));
      }
    },
    [loadProject, pushToast],
  );

  const saveComments = useCallback(async (next: ReviewComment[]) => {
    setComments(next);
    const currentProject = projectRef.current;
    if (!currentProject) return;
    await window.texpro.writeFile(`${currentProject.root}/.texpro/comments.json`, JSON.stringify(next, null, 2));
  }, []);

  const handleAddComment = useCallback((text: string, line: number, snippet: string) => {
    const file = editorRef.current?.getPath() || activePathRef.current;
    if (!file) return;
    const comment: ReviewComment = {
      id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      line,
      snippet: snippet.slice(0, 160),
      text,
      author: 'You',
      createdAt: Date.now(),
      resolved: false,
    };
    void saveComments([comment, ...comments]);
  }, [comments, saveComments]);

  const performFileOperation = useCallback(async (run: () => Promise<ProjectFileOperation>) => {
    if (fileOperation.current) throw new Error(tr("app.a.file.operation.is.already.in.progress"));
    if (!(await saveAll())) return null;
    if (fileOperation.current) throw new Error(tr("app.a.file.operation.is.already.in.progress"));
    // Install the gate before IPC: saves requested while disk references change wait for rebasing.
    let release!: (result: ProjectFileOperation | null) => void;
    const gate = new Promise<ProjectFileOperation | null>(resolve => { release = resolve; });
    fileOperation.current = gate;
    let result: ProjectFileOperation | null = null;
    try {
      const operation = await run();
      result = operation;
      const previous = docsRef.current, reconciled = reconcileFiles(previous, result);
      const active = activePathRef.current;
      for (const [file, change] of Object.entries(reconciled.edits)) editorRef.current?.applyProjectChanges(change, file);
      for (const file of Object.keys(previous)) {
        const live = editorRef.current?.getSession(file);
        if (live) writingSessions.current.set(file, live);
      }
      const sessions: WritingSessions = new Map();
      for (const [file, session] of writingSessions.current) {
        const change = reconciled.edits[file], before = previous[file]?.content;
        if (change && session.state.doc.toString() === before) session.state = session.state.update({ changes: change, annotations: Transaction.addToHistory.of(false) }).state;
        const expected = reconciled.docs[movedPath(file, result)]?.content;
        if (!expected || session.state.doc.toString() === expected) sessions.set(movedPath(file, result), session);
      }
      writingSessions.current.clear();
      for (const [file, session] of sessions) writingSessions.current.set(file, session);
      for (const point of writingTrail.current) point.file = movedPath(point.file, result);
      writingHistory.current.renameFiles(file => movedPath(file, operation));
      docsRef.current = reconciled.docs; setDocs(reconciled.docs);
      if (active) {
        const next = movedPath(active, result);
        activePathRef.current = next; setActivePath(next);
        if (projectRef.current) rememberActiveFile(projectRef.current.root, next);
      }
      // The old editor's unmount may cache its old key once more.
      const oldPath = result.oldPath;
      setTimeout(() => { for (const file of writingSessions.current.keys()) if (movedPath(file, { oldPath, path: '' }) !== file) writingSessions.current.delete(file); }, 0);
      if (reconciled.conflicts) pushToast(tr("app.references.updated.overlapping.edits.kept.for.review"), 'info');
      return result;
    } finally {
      fileOperation.current = null; release(result);
    }
  }, [saveAll, pushToast]);

  const handleRenameFile = useCallback(
    async (path: string) => {
      const currentProject = projectRef.current;
      if (!currentProject) return;
      const nextName = await requestText(tr("app.rename.file"), basename(path));
      if (!nextName || nextName === basename(path)) return;
      try {
        const result = await performFileOperation(() => window.texpro.renameProjectFile(currentProject.root, path, nextName));
        if (!result) return;
        await refreshProjectData();
        pushToast(tr("app.file.renamed"), 'success', tr("app.count.references.updated", { count: result.updated }));
      } catch (failure) {
        pushToast(tr("app.could.not.rename.file"), 'error', String(failure));
      }
    },
    [pushToast, refreshProjectData, performFileOperation],
  );

  const handleMoveDirectory = useCallback(
    async (dir: string) => {
      const currentProject = projectRef.current;
      if (!currentProject) return;
      const nextName = await requestText(tr("app.rename.folder"), basename(dir));
      if (!nextName || nextName === basename(dir)) return;
      try {
        const impact = await window.texpro.projectImpact(currentProject.root, dir);
        if (impact.references > 0 || impact.assets > 0) {
          if (!window.confirm(`${msg("app.rename.this.folder")}\n${basename(dir)} → ${nextName}\n\n${impact.files} ${msg("app.files")} · ${impact.assets} ${msg("app.assets.variant2")} · ${impact.references} ${msg("app.references.will.be.updated")}.`)) return;
        }
        const result = await performFileOperation(() => window.texpro.moveProjectDirectory(currentProject.root, dir, nextName));
        if (!result) return;
        await refreshProjectData();
        pushToast(tr("app.directory.moved"), 'success', tr("app.count.references.updated", { count: result.updated }));
      } catch (failure) {
        pushToast(tr("app.could.not.move.directory"), 'error', String(failure));
      }
    },
    [pushToast, refreshProjectData, performFileOperation],
  );

  const handleCreateFile = useCallback(async (parent: string, name: string) => {
    const currentProject = projectRef.current, generation = projectGeneration.current;
    if (!currentProject) throw new Error('Project is not open');
    const created = await window.texpro.createProjectFile(currentProject.root, parent, name, '');
    if (generation !== projectGeneration.current) return;
    await refreshProjectData();
    if (generation !== projectGeneration.current) return;
    await openFile(created.path);
    if (generation !== projectGeneration.current) return;
    setGotoRequest({ file: created.path, line: 1, column: 1, key: ++navigationGeneration.current });
    pushToast(tr("app.file.created"), 'success', created.relative);
  }, [openFile, pushToast, refreshProjectData]);

  const handleCreateFolder = useCallback(async (parent: string, name: string) => {
    const currentProject = projectRef.current, generation = projectGeneration.current;
    if (!currentProject) throw new Error('Project is not open');
    const created = await window.texpro.createProjectFolder(currentProject.root, parent, name);
    if (generation !== projectGeneration.current) return;
    await refreshProjectData();
    pushToast(tr("app.folder.created"), 'success', created.relative);
  }, [pushToast, refreshProjectData]);

  const handleMoveFile = useCallback(async (file: string) => {
    const currentProject = projectRef.current;
    if (!currentProject) return;
    const currentDir = relativePath(currentProject.root, dirname(file));
    const target = await requestText(tr("app.target.folder.relative.to.project"), currentDir, true);
    if (target === null) return;
    const targetDir = `${currentProject.root}/${target}`.replace(/\/+$/, '');
    try {
      const impact = await window.texpro.projectImpact(currentProject.root, file);
      if (!window.confirm(`${msg("app.move.this.file")}\n${basename(file)} → ${target || '/'}\n\n${impact.references} ${msg("app.references.will.be.updated")}.`)) return;
      const result = await performFileOperation(() => window.texpro.moveProjectFile(currentProject.root, file, targetDir));
      if (!result) return;
      await refreshProjectData();
      pushToast(tr("app.file.moved"), 'success', `${result.updated} ${msg("app.references.updated")}`);
    } catch (failure) {
      pushToast(tr("app.could.not.move.file"), 'error', String(failure));
    }
  }, [pushToast, refreshProjectData, performFileOperation, msg]);

  const handleDeleteFile = useCallback(async (file: string) => {
    const currentProject = projectRef.current;
    if (!currentProject) return;
    try {
      const impact = await window.texpro.projectImpact(currentProject.root, file);
      if (!window.confirm(`${msg("app.delete.this.file")}\n${basename(file)}\n\n${impact.assets} ${msg("app.assets.variant2")} · ${impact.references} ${msg("app.references.will.break")}.\n${msg("app.the.file.is.moved.to.texpro.trash")}`)) return;
      if (!(await saveAll())) return;
      await window.texpro.deleteProjectFile(currentProject.root, file);
      writingHistory.current.clear();
      setDocs((current) => {
        if (!current[file]) return current;
        const next = { ...current };
        delete next[file];
        return next;
      });
      if (activePathRef.current === file) {
        activePathRef.current = null;
        setActivePath(null);
        const fallback = flattenFiles(currentProject.tree).find(node => /\.(tex|ltx)$/i.test(node.path) && node.path !== file)?.path;
        if (fallback) await openFile(fallback);
      }
      await refreshProjectData();
      pushToast(tr("app.file.moved.to.trash"), 'success', basename(file));
    } catch (failure) {
      pushToast(tr("app.could.not.delete.file"), 'error', String(failure));
    }
  }, [openFile, pushToast, refreshProjectData, saveAll]);

  const handleDeleteFolder = useCallback(async (dir: string) => {
    const currentProject = projectRef.current;
    if (!currentProject) return;
    try {
      const impact = await window.texpro.projectImpact(currentProject.root, dir);
      if (!window.confirm(`${msg("app.delete.this.folder")}\n${basename(dir)}\n\n${impact.files} ${msg("app.files")} · ${impact.assets} ${msg("app.assets.variant2")} · ${impact.references} ${msg("app.references.will.break")}.\n${msg("app.the.folder.is.moved.to.texpro.trash")}`)) return;
      if (!(await saveAll())) return;
      await window.texpro.deleteProjectFolder(currentProject.root, dir);
      writingHistory.current.clear();
      setDocs((current) => {
        const next: Record<string, OpenDoc> = {};
        for (const [key, doc] of Object.entries(current)) {
          if (key === dir || key.startsWith(dir + '/')) continue;
          next[key] = doc;
        }
        return next;
      });
      if (activePathRef.current && (activePathRef.current === dir || activePathRef.current.startsWith(dir + '/'))) {
        activePathRef.current = null;
        setActivePath(null);
        const fallback = flattenFiles(currentProject.tree).find(node => /\.(tex|ltx)$/i.test(node.path) && node.path !== dir && !node.path.startsWith(dir + '/'))?.path;
        if (fallback) await openFile(fallback);
      }
      await refreshProjectData();
      pushToast(tr("app.folder.moved.to.trash"), 'success', basename(dir));
    } catch (failure) {
      pushToast(tr("app.could.not.delete.folder"), 'error', String(failure));
    }
  }, [openFile, pushToast, refreshProjectData, saveAll]);

  const handleOpenFile = useCallback(
    (path: string) => {
      if (!isTextPath(path)) {
        setPreviewFile(path);
        setSidebarTab('files');
        return;
      }
      setPreviewFile(null);
      void openFile(path);
      setSidebarTab('files');
    },
    [openFile],
  );



  const handleSearchResult = useCallback(
    (result: SearchResult) => {
      void openFile(result.file, result.line);
    },
    [openFile],
  );


  const ensureWritingPackages = useCallback(async (packages: string[]) => {
    if (!packages.length) return true;
    const current = projectRef.current, generation = projectGeneration.current;
    if (!current?.rootFile) { pushToast(tr("app.choose.main.file"), 'error'); return false; }
    if (editorRef.current?.getPath() === current.rootFile) { editorRef.current.ensurePackages(packages); return true; }
    try {
      const saved = docsRef.current[current.rootFile]?.savedContent ?? await window.texpro.readFile(current.rootFile);
      if (generation !== projectGeneration.current || projectRef.current?.rootFile !== current.rootFile) return false;
      // Publish the dependency buffer before the caller edits the chapter. A
      // deferred state updater can otherwise be replaced by that editor event.
      const latest = docsRef.current;
      const doc = latest[current.rootFile] || { path: current.rootFile, content: saved, savedContent: saved, dirty: false };
      const content = ensureTexPackages(doc.content, packages);
      const next = { ...latest, [current.rootFile]: { ...doc, content, dirty: content !== doc.savedContent } };
      docsRef.current = next;
      setDocs(next);
      return true;
    } catch (error) { pushToast(tr("app.could.not.open.file"), 'error', String(error)); return false; }
  }, [pushToast]);

  const writeAtCaret = useCallback(async (text: string, packages: string[] = writingPackages(text), cursor = text.length) => {
    const editor = editorRef.current;
    if (!editor) { pushToast(tr("app.open.a.document.first"), 'info'); return; }
    const generation = projectGeneration.current;
    let range = editor.getSelectionRange();
    if (editor.getPath() === projectRef.current?.rootFile) {
      const body = /\\begin\s*\{document\}/.exec(editor.getContent());
      if (body && range.from < body.index + body[0].length) range = { from: body.index + body[0].length, to: body.index + body[0].length };
    }
    const target = editor.captureWriting(range);
    if (!target || !(await ensureWritingPackages(packages))) return;
    if (generation !== projectGeneration.current || editorRef.current !== editor) return;
    if (!editor.applyWriting(target, text, cursor)) pushToast(tr("app.writing.target.changed.reopen.the.helper.at.the.intended"), 'info');
  }, [ensureWritingPackages, pushToast]);

  const insertImageFiles = useCallback(async (input: Array<File | AssetItem>) => {
    const editor = editorRef.current, current = projectRef.current;
    if (!editor || !current) { pushToast(tr("app.open.a.document.first"), 'info'); return; }
    const generation = projectGeneration.current;
    const range = figureWritingRange(editor.getContent(), editor.getSelectionRange(), editor.getPath() === current.rootFile);
    const target = editor.captureWriting(range);
    if (!target || !(await ensureWritingPackages(['graphicx']))) return;
    const labels = new Set(effectiveSymbols.labels);
    const figures: Array<ReturnType<typeof writingFigure>> = [];
    for (const item of input) {
      try {
        let asset: AssetItem;
        if (item instanceof File) {
          const ext = (item.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
          asset = await window.texpro.saveImageBuffer(current.root, projectConfigRef.current.directories.assets, { name: item.name || 'pasted-image', ext, data: new Uint8Array(await item.arrayBuffer()) });
        } else asset = item;
        if (asset.ext === '.svg') asset = await window.texpro.rasterizeSvg(current.root, asset.path);
        const figure = writingFigure(relativePath(current.root, asset.path), asset.name, labels);
        labels.add(figure.label); figures.push(figure);
      } catch (error) { pushToast(tr("app.could.not.save.image"), 'error', String(error)); }
    }
    if (generation !== projectGeneration.current || editorRef.current !== editor) return;
    await refreshProjectData();
    if (!figures.length || generation !== projectGeneration.current || editorRef.current !== editor) return;
    if (!editor.applyWriting(target, figures.map(figure => figure.source).join(''), figures[0].cursor)) {
      pushToast(tr("app.image.saved.to.the.asset.library.choose.a.new"), 'info'); return;
    }
    pushToast(tr("app.image.added.to.assets"), 'success');
  }, [effectiveSymbols.labels, ensureWritingPackages, pushToast, refreshProjectData]);

  const handleInsertAsset = useCallback(async (asset: AssetItem) => { await insertImageFiles([asset]); }, [insertImageFiles]);
  const handleImageFiles = useCallback(async (files: File[]) => {
    const images = files.filter(file => file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(file.name));
    if (!images.length) { pushToast(tr("app.only.image.files.can.be.dropped.here"), 'info'); return; }
    await insertImageFiles(images);
  }, [insertImageFiles, pushToast]);
  const handleInsertImagePath = useCallback((path: string) => {
    const asset = assetsRef.current.find(item => item.path === path);
    if (asset) void insertImageFiles([asset]);
  }, [insertImageFiles]);

  const insert = useCallback((template: string) => {
    const marker = template.indexOf('|');
    const text = marker < 0 ? template : template.slice(0, marker) + template.slice(marker + 1);
    void writeAtCaret(text, writingPackages(text), marker < 0 ? text.length : marker);
  }, [writeAtCaret]);


  const helperTargets = useRef<Record<string, { editor: EditorHandle; target: WritingTarget; generation: number }>>({});
  const beginWritingHelper = useCallback((kind: string, range?: { from: number; to: number }) => {
    const editor = editorRef.current, target = editor?.captureWriting(range);
    if (!editor || !target) { pushToast(tr("app.open.a.document.first"), 'info'); return false; }
    helperTargets.current[kind] = { editor, target, generation: projectGeneration.current };
    return true;
  }, [pushToast]);
  const closeWritingHelper = useCallback((kind: string) => {
    const session = helperTargets.current[kind]; delete helperTargets.current[kind];
    if (session && session.generation === projectGeneration.current && editorRef.current === session.editor) session.editor.restoreWriting(session.target);
  }, []);
  const applyWritingHelper = useCallback(async (kind: string, code: string, packages = writingPackages(code)) => {
    const session = helperTargets.current[kind]; delete helperTargets.current[kind];
    if (!session || session.generation !== projectGeneration.current || editorRef.current !== session.editor) {
      pushToast(tr("app.writing.target.changed.reopen.the.helper.at.the.intended"), 'info'); return;
    }
    if (!(await ensureWritingPackages(packages))) return;
    if (session.generation !== projectGeneration.current || editorRef.current !== session.editor || !session.editor.applyWriting(session.target, code)) {
      pushToast(tr("app.writing.target.changed.reopen.the.helper.at.the.intended"), 'info');
    }
  }, [ensureWritingPackages, pushToast]);
  const openExistingStudio = useCallback(() => {
    const editor = editorRef.current; if (!editor) return false;
    const source = editor.getContent(), selection = editor.getSelectionRange();
    const music = findMusicBlocks(source).find(block => selection.from >= block.from && selection.to <= block.to);
    const block = music || diagramBlocks(source).find(block => selection.from >= block.from && selection.to <= block.to);
    if (!block) return false;
    if (!music && texEnvironments(block.source, ['axis', 'semilogxaxis', 'semilogyaxis', 'loglogaxis', 'groupplot', 'polaraxis']).length) {
      if (beginWritingHelper('chart', block)) { setChartSource(block.source); setChartOpen(true); }
    } else if (!music && 'kind' in block && ['circuit', 'chemistry'].includes(block.kind)) {
      if (beginWritingHelper('schematic', block)) { setSchematicSource(block.source); setSchematicMode(block.kind === 'chemistry' ? 'structure' : 'circuit'); }
    } else if (beginWritingHelper('tikz', block)) {
      setSourceStudioKind(music ? 'music' : 'diagram'); setTikzSource(block.source); setTikzOpen(true);
    }
    return true;
  }, [beginWritingHelper]);
  const openFormula = useCallback(() => {
    if (!beginWritingHelper('formula')) return;
    const selected = editorRef.current?.getSelection() || '';
    setFormulaSeed(selected.replace(/^\$+|\$+$/g, '').replace(/^\\\[|\\\]$/g, '').trim());
    setFormulaOpen(true);
  }, [beginWritingHelper]);

  const handleInsertCite = useCallback(
    (key: string) => {
      if (!activePathRef.current) {
        pushToast(tr("app.open.a.document.first"), 'info');
        return;
      }
      editorRef.current?.insert(`\\cite{${key}}`);
      pushToast(tr("app.citation.inserted"), 'success', key);
    },
    [pushToast],
  );

  const handleAddBibliography = useCallback(
    (bibPath: string, mode: 'bibtex' | 'biblatex', style: string) => {
      const file = activePathRef.current;
      if (!file) {
        pushToast(tr("app.open.a.document.first"), 'info');
        return;
      }
      const relative = relativePath(dirname(file), bibPath);
      editorRef.current?.applyBibliography({
        mode,
        bibPath: mode === 'biblatex' ? relative : relative.replace(/\.bib$/i, ''),
        style,
      });
      pushToast(tr("app.bibliography.block.inserted"), 'success', mode);
    },
    [pushToast],
  );

  const handleInsertImport = useCallback(
    (body: string, format: ImportFormat) => {
      if (!body.trim()) return;
      if (!activePathRef.current) {
        pushToast(tr("app.open.a.document.first"), 'info');
        return;
      }
      if (/\\includegraphics/.test(body)) editorRef.current?.ensurePackage('graphicx');
      if (/\\begin\{(?:equation|align|gather|multline|eqnarray)\*?\}/.test(body)) editorRef.current?.ensurePackage('amsmath');
      editorRef.current?.insert(body);
      setImportOpen(false);
      pushToast(tr("app.imported.into.document"), 'success', format.toUpperCase());
    },
    [pushToast],
  );

  const handleCreateImport = useCallback(
    async (document: string, name: string, engine: 'pdflatex' | 'xelatex') => {
      const currentProject = projectRef.current;
      if (!currentProject) {
        pushToast(tr("app.open.a.project.first"), 'info');
        return false;
      }
      const base = slugify(name) || 'imported-document';
      let file = `${currentProject.root}/${base}.tex`;
      let index = 2;
      while (await window.texpro.fileExists(file)) {
        file = `${currentProject.root}/${base}-${index++}.tex`;
      }
      await window.texpro.writeFile(file, document);
      setSettings((current) => ({ ...current, engine }));
      await refreshProjectData();
      setPreviewFile(null);
      await openFile(file);
      setImportOpen(false);
      pushToast(tr("app.imported.document.created"), 'success', file.split('/').pop());
      return true;
    },
    [openFile, pushToast, refreshProjectData],
  );

  const handleSaveProjectConfig = useCallback(async (config: ProjectConfig) => {
    const currentProject = projectRef.current;
    if (!currentProject) return;
    const configPath = `${currentProject.root}/.texpro/project.json`;
    const raw = await window.texpro.fileExists(configPath) ? JSON.parse(await window.texpro.readFile(configPath)) : {};
    const next = { ...raw, ...config, ...(raw.rootFile ? { rootFile: raw.rootFile } : {}) };
    await window.texpro.writeFile(configPath, JSON.stringify(next, null, 2));
    if (projectRef.current?.root !== currentProject.root) return;
    projectConfigRef.current = next;
    setProjectConfig(next);
  }, []);

  const handleSelectRoot = useCallback(async (file: string) => {
    const current = projectRef.current;
    if (!current || compilingRef.current || !file || !(current.rootCandidates || []).includes(file)) return;
    if (!(await saveAll())) return;
    try {
      const configPath = `${current.root}/.texpro/project.json`;
      const raw = await window.texpro.fileExists(configPath) ? JSON.parse(await window.texpro.readFile(configPath)) : {};
      const config = { ...raw, rootFile: relativePath(current.root, file) };
      await window.texpro.writeFile(configPath, JSON.stringify(config, null, 2));
      const next = await window.texpro.openProject(current.root);
      if (projectRef.current?.root !== current.root) return;
      projectRef.current = next; setProject(next);
      const normalized = normalizeProjectConfig(config);
      projectConfigRef.current = normalized; setProjectConfig(normalized);
      syncGeneration.current++; inverseGeneration.current++;
      setSyncTarget(null); setPdfBytes(null); setPreviousPdfBytes(null);
      pdfPathRef.current = null; setPdfPath(null); setCompileResult(null); setDiagnostics([]); setCompileLog('');
      setBoxHotspots([]); setPage(1);
      pushToast(tr("app.main.file.saved"), 'success', config.rootFile);
    } catch (error) { pushToast(tr("app.could.not.set.main.file"), 'error', String(error)); }
  }, [saveAll, pushToast]);

  const openMainFile = useCallback(() => {
    const main = projectRef.current?.rootFile;
    if (main) void openFile(main);
    else { setSidebarOpen(true); setSidebarTab('files'); }
  }, [openFile]);

  const editMainFile = useCallback(async (edit: (editor: EditorHandle) => void) => {
    const current = projectRef.current;
    if (!current?.rootFile) { pushToast(tr("app.choose.main.file"), 'error'); return false; }
    const generation = projectGeneration.current;
    await openFile(current.rootFile);
    for (let frame = 0; frame < 30; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (generation !== projectGeneration.current) return false;
      if (editorRef.current?.getPath() === current.rootFile) { edit(editorRef.current); return true; }
    }
    pushToast(tr("app.could.not.open.file"), 'error', current.rootFile);
    return false;
  }, [openFile, pushToast]);

  const handleCreateModule = useCallback(
    async (title: string, file: string) => {
      const currentProject = projectRef.current;
      if (!currentProject) return null;
      const safeFile = file.endsWith('.tex') ? file : `${file}.tex`;
      const fullPath = `${currentProject.root}/${safeFile.replace(/^\/+/, '')}`;
      if (!fullPath.startsWith(currentProject.root + '/')) return null;
      try {
        await window.texpro.writeFile(fullPath, `\\section{${escapeLatex(title)}}\n\n`);
        const refreshed = await window.texpro.openProject(currentProject.root);
        if (projectRef.current?.root !== currentProject.root) return null;
        projectRef.current = refreshed;
        setProject(refreshed);
        pushToast(tr("app.module.created"), 'success', safeFile);
        return safeFile;
      } catch (error) {
        pushToast(tr("app.could.not.create.module"), 'error', String(error));
        return null;
      }
    },
    [pushToast],
  );

  const handleApplyProjectConfig = useCallback(async (config: ProjectConfig) => {
    const modules = config.modules.filter(module => module.included).map(module => moduleInputPath(module.file));
    if (await editMainFile(editor => { editor.applyModules(modules); editor.applyToc(config.toc); })) {
      pushToast(tr("app.project.structure.applied"), 'success', `${modules.length} modules`);
    }
  }, [editMainFile, pushToast]);

  const handleInsertMusic = useCallback(() => {
    const source = '\n' + musicBlock(newScore()) + '\n\n';
    void writeAtCaret(source, ['musixtex', 'tikz'], source.indexOf('\\Notes'));
  }, [writeAtCaret]);

  const handleApplyLayout = useCallback(async (layout: LayoutResult) => {
    if (await editMainFile(editor => editor.applyLayout(layout))) {
      setSettings(current => ({ ...current, engine: layout.engine }));
      pushToast(msg("app.layout.applied"), 'success', `geometry · ${layout.engine}`);
    }
  }, [editMainFile, pushToast, msg]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...('theme' in patch ? { themePackage: undefined } : {}), ...patch }));
  }, []);

  const toggleVisual = useCallback(() => {
    setSettings((current) => ({ ...current, visual: !current.visual }));
    editorRef.current?.focus();
  }, []);

  const toggleFocus = useCallback(() => {
    setSettings((current) => ({ ...current, focus: !current.focus }));
    editorRef.current?.focus();
  }, []);

  const toggleTypewriter = useCallback(() => {
    setSettings((current) => ({ ...current, typewriter: !current.typewriter }));
    editorRef.current?.focus();
  }, []);

  const toggleDayNight = useCallback(() => {
    setSettings((current) => ({
      ...current,
      theme: current.theme === 'paper' ? 'night' : 'paper', themePackage: undefined,
    }));
  }, []);

  const openPdf = useCallback(() => {
    const current = pdfPathRef.current;
    if (!current) return;
    void window.texpro.openPath(current);
  }, []);

  const revealPdf = useCallback(() => {
    const current = pdfPathRef.current;
    if (current) void window.texpro.reveal(current);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string; from?: number; to?: number; file?: string; kind?: 'diagram' | 'music' }>).detail;
      if (!detail?.source || detail.file !== editorRef.current?.getPath() || detail.from === undefined || detail.to === undefined) return;
      if (editorRef.current?.getContent().slice(detail.from, detail.to) !== detail.source) return;
      const diagram = detail.kind === 'music' ? undefined : diagramBlocks(detail.source)[0];
      if (diagram && texEnvironments(detail.source, ['axis', 'semilogxaxis', 'semilogyaxis', 'loglogaxis', 'groupplot', 'polaraxis']).length) {
        if (beginWritingHelper('chart', { from: detail.from, to: detail.to })) { setChartSource(detail.source); setChartOpen(true); }
      } else if (diagram && ['circuit', 'chemistry'].includes(diagram.kind)) {
        if (beginWritingHelper('schematic', { from: detail.from, to: detail.to })) { setSchematicSource(detail.source); setSchematicMode(diagram.kind === 'chemistry' ? 'structure' : 'circuit'); }
      } else if (beginWritingHelper('tikz', { from: detail.from, to: detail.to })) {
        setSourceStudioKind(detail.kind === 'music' ? 'music' : 'diagram'); setTikzSource(detail.source); setTikzOpen(true);
      }
    };
    window.addEventListener('texpro:open-tikz', handler);
    return () => window.removeEventListener('texpro:open-tikz', handler);
  }, [beginWritingHelper]);


  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) {
        if (event.key === 'Escape') {
          setPaletteOpen(false);
          setSettingsOpen(false);
        }
        return;
      }
      const key = event.key.toLowerCase();
      const editing = document.activeElement?.closest('.cm-editor');
      if (editing && event.shiftKey && key === 'h') { event.preventDefault(); void insertPlaceholder(); }
      else if (editing && event.shiftKey && key === 'n') { event.preventDefault(); editorRef.current?.leaveNote(); }
      else if (event.shiftKey && key === 'u') { event.preventDefault(); setSidebarOpen(true); setSidebarTab('notes'); }
      else if (editing && event.altKey && event.shiftKey && (event.code === 'KeyC' || key === 'c')) { event.preventDefault(); void applyChineseTypography(); }
      else if (key === 'k' && !event.shiftKey) {
        event.preventDefault();
        setPaletteOpen((value) => !value);
      } else if (key === 'enter') {
        event.preventDefault();
        void runCompile();
      } else if (key === 's') {
        event.preventDefault();
        void saveActive();
      } else if (key === 'o') {
        event.preventDefault();
        void handleOpenFolder();
      } else if (key === 'm' && event.shiftKey) {
        event.preventDefault();
        toggleVisual();
      } else if (key === 'f' && event.shiftKey) {
        event.preventDefault();
        toggleFocus();
      } else if (key === 'msg' && event.shiftKey) {
        event.preventDefault();
        toggleTypewriter();
      } else if (key === 'j' && event.shiftKey) {
        event.preventDefault();
        manualForwardSync();
      } else if (key === 'l' && event.shiftKey) {
        event.preventDefault();
        toggleDayNight();
      } else if (key === '0' && event.shiftKey) {
        event.preventDefault();
        setZeroMode((value) => !value);
      } else if (key === 'p' && event.altKey) {
        event.preventDefault();
        setPdfOpen((value) => !value);
      } else if (event.code === 'Backslash') {
        event.preventDefault();
        setSidebarOpen((value) => !value);
      }
    };
    const showMemos = () => { setSidebarOpen(true); setSidebarTab('notes'); };
    window.addEventListener('texpro:revision-memos', showMemos);
    window.addEventListener('keydown', handler);
    return () => { window.removeEventListener('keydown', handler); window.removeEventListener('texpro:revision-memos', showMemos); };
  }, [handleOpenFolder, manualForwardSync, runCompile, saveActive, toggleDayNight, toggleFocus, toggleTypewriter, toggleVisual, insertPlaceholder, applyChineseTypography]);

  useEffect(() => {
    return window.texpro.onMenuAction((action) => {
      if (action === 'reset-appearance') { extensions.preview(undefined); updateSettings({ theme: 'paper', themePackage: undefined }); }
      if (action === 'open-folder') void handleOpenFolder();
      if (action === 'close-project') void handleCloseProject();
      if (action === 'save') void saveActive();
      if (action === 'compile') void runCompile();
      if (action === 'cancel-compile') void cancelCompile();
      if (action === 'forward-sync') manualForwardSync();
      if (action === 'toggle-visual') toggleVisual();
      if (action === 'toggle-focus') toggleFocus();
      if (action === 'toggle-typewriter') toggleTypewriter();
      if (action === 'command-palette') setPaletteOpen(true);
      if (action === 'toggle-pdf') setPdfOpen((value) => !value);
      if (action === 'toggle-sidebar') setSidebarOpen((value) => !value);
      if (action.startsWith('tool:')) {
        const tool = moreActionsRef.current.find((item) => item.id === action.slice(5));
        tool?.run();
      }
    });
  }, [
    handleOpenFolder,
    handleCloseProject,
    manualForwardSync,
    runCompile,
    saveActive,
    toggleFocus,
    toggleTypewriter,
    toggleVisual,
  ]);

  useEditorProviders(extensions.items, () => ({ editor: editorRef.current, project: projectRef.current, generation: projectGeneration.current }), language);
  const extensionRunner = useExtensionRunner({ items: extensions.items, language, source: writingDoc?.content || '', file: writingFile,
    current: () => ({ editor: editorRef.current, project: projectRef.current, generation: projectGeneration.current }),
    compile: runCompile,
    create: async payload => { const next = await window.texpro.createProject(payload); if (next) await loadProject(next); },
  });
  useEffect(() => { applyCustomCompletions([...customCompletions, ...extensions.completions, ...extensionRunner.completions]); }, [customCompletions, JSON.stringify(extensions.completions), extensionRunner.completions]);
  useEffect(() => { void window.texpro.extensionsEvent('projectChanged', project ? { root: project.root, rootFile: project.rootFile } : null).catch(() => {}); }, [project?.root, project?.rootFile]);
  useEffect(() => { if (compileResult) void window.texpro.extensionsEvent('buildFinished', { ok: compileResult.ok, engine: compileResult.engine }).catch(() => {}); }, [compileResult]);
  const commandHandlers: Record<string, (id?: string) => void> = {
    "placeholder": () => void insertPlaceholder(),
    "placeholders": () => { setSidebarOpen(true); setSidebarTab('placeholders'); },
    "ctex-typography": () => void applyChineseTypography(),
    "rename-label": () => editorRef.current?.renameLabel(),
    "close-project": () => void handleCloseProject(),
    "review-writing": () => editorRef.current?.toggleReview(),
    "return-writing": () => void returnToWriting(),
    "writing-note": () => { editorRef.current?.leaveNote(); },
    "writing-notes": () => { setSidebarOpen(true); setSidebarTab('notes'); },
    "move-content-up": () => { if (!editorRef.current?.moveContent(-1)) pushToast(tr("app.no.complete.neighboring.content.to.move"), 'info'); },
    "move-content-down": () => { if (!editorRef.current?.moveContent(1)) pushToast(tr("app.no.complete.neighboring.content.to.move"), 'info'); },
    "music": () => void handleInsertMusic(),
    "formula": openFormula,
    "import": () => setImportOpen(true),
    "equation": () => insert(snippetLibrary.find((item) => item.id === 'equation')?.template || ''),
    "table": () => insert(snippetLibrary.find((item) => item.id === 'table')?.template || ''),
    "table-editor": () => beginWritingHelper('table') && setTableRequest({ source: editorRef.current?.getSelection() || '', focusPos: 0, insert: true }),
    "figure": () => insert(snippetLibrary.find((item) => item.id === 'figure')?.template || ''),
    "code": () => insert(snippetLibrary.find((item) => item.id === 'code')?.template || ''),
    "chart": () => { if (openExistingStudio()) return; if (beginWritingHelper('chart')) { setChartSource(null); setChartOpen(true); } },
    "circuit-studio": () => { if (!openExistingStudio() && beginWritingHelper('schematic')) { setSchematicSource(null); setSchematicMode('circuit'); } },
    "logic-studio": () => { if (!openExistingStudio() && beginWritingHelper('schematic')) { setSchematicSource(null); setSchematicMode('logic'); } },
    "structure-studio": () => { if (!openExistingStudio() && beginWritingHelper('schematic')) { setSchematicSource(null); setSchematicMode('structure'); } },
    "ink": () => beginWritingHelper('ink') && setInkOpen(true),
    "collab": () => setCollabOpen(true),
    "git": () => setGitOpen(true),
    "tikz": () => { if (openExistingStudio()) return; setSourceStudioKind('diagram'); setTikzSource(null); if (beginWritingHelper('tikz')) setTikzOpen(true); },
    "layout": () => void editMainFile(() => setLayoutOpen(true)),
    "packages": () => void editMainFile(() => setPackageOpen(true)),
    "commands": () => setCommandOpen(true),
    "compile-theater": () => openBuildDetails(),
    "zero-mode": () => setZeroMode(true),
    "crew": () => setCrewOpen(true),
    "paper-studio": () => setPaperOpen(true),
    "paper-api": () => setPaperApiOpen(true),
    "plugin-market": () => setPluginOpen(true),
    "bold": () => editorRef.current?.wrapSelection('\\textbf{', '}'),
    "italic": () => editorRef.current?.wrapSelection('\\textit{', '}'),
    "templates": () => setTemplatesOpen(true),
    "assets": () => { setSidebarOpen(true); setSidebarTab('assets'); },
    "bibliography": () => setBibOpen(true),
    "project-structure": () => setProjectStudioOpen(true),
    "doctor": () => setDoctorOpen(true),
    "convert-svgs": () => { const current = projectRef.current; if (!current) return; void window.texpro.convertSvgReferences(current.root).then((result) => { pushToast(tr("app.svg.assets.converted"), 'success', `${result.converted} images`); void refreshProjectData(); }).catch((error) => pushToast(tr("app.could.not.convert.svg.assets"), 'error', String(error))); },
    "export": () => setExportOpen(true),
    "arxiv": () => { void saveAll().then(saved => { if (saved) setArxivOpen(true); }); },
    "backup": () => setBackupOpen(true),
    "graph": () => setGraphOpen(true),
    "font": () => setFontOpen(true),
    "version": () => { const root = projectRef.current?.root; if (!root) return; void window.texpro.gitStatus(root).then(status => { if (projectRef.current?.root !== root) return; if (status.initialized) setGitOpen(true); else setVersionOpen(true); }).catch(error => pushToast(msg("app.could.not.open.version.history"), 'error', String(error))); },
    "comments": () => setCommentsOpen(true),
    "ai": () => setAiOpen(true),
    "mcp": () => setMcpOpen(true),
    "workshop": () => setWorkshopOpen(true),
    "open-folder": () => void handleOpenFolder(),
    "visual": toggleVisual,
    "focus": toggleFocus,
    "typewriter": toggleTypewriter,
    "day-night": toggleDayNight,
    "settings": () => setSettingsOpen(true),
    "palette": () => setPaletteOpen(true),
    "compile": () => void runCompile(),
    "save": () => void saveActive(),
    "forward": manualForwardSync,
    "sidebar": () => setSidebarOpen((value) => !value),
    "pdf": () => setPdfOpen((value) => !value),
    "demo": () => void handleDemo(),
    "search": () => {
          setSidebarOpen(true);
          setSidebarTab('search');
        },
    "outline": () => {
          setSidebarOpen(true);
          setSidebarTab('outline');
        },
    "insert-list": () => insert(snippetLibrary.find((item) => item.id === 'list')?.template || ''),
    "theme-studio": () => updateSettings({ theme: 'studio' }),
    "theme-night": () => updateSettings({ theme: 'night' }),
    "theme-paper": () => updateSettings({ theme: 'paper' }),
    "language-select": (id?: string) => { if (id) updateSettings({ language: id }); },
    "language-zh": () => updateSettings({ language: 'zh' }),
    "language-en": () => updateSettings({ language: 'en' }),
    "reveal-pdf": revealPdf,
    "open-pdf": openPdf,
    ...Object.fromEntries(writingSnippets.map(item => [item.id, () => void writeAtCaret('\n' + item.text + '\n\n', item.packages, item.cursor + 1)])),
  };
  const moreActions = commandRegistry(builtinCommands(commandHandlers, settings, project, msg, sidebarOpen, pdfOpen), extensions.active.flatMap(extension => (extension.manifest.contributes.actions || []).map(action => ({ id: extension.manifest.id + '/' + action.id, label: localize(action.title, language), group: "app.extensions", icon: Plug, run: () => extensionRunner.open(extension, action) }))));
  const paletteActions = moreActions;
  moreActionsRef.current = moreActions;

  const activeDiagnostics = useMemo<Diagnostic[]>(() => [...((writingContext?.incomplete || writingComposition?.incomplete) ? [{ severity: 'warning' as const, message: msg("writing.context.incomplete"), source: 'writing', file: project?.rootFile || undefined }] : []), ...(nativeWriting.incomplete ? [{ severity: 'warning' as const, message: msg("writing.native.mapping.incomplete"), source: 'writing', file: activePath || undefined }] : []), ...(nativeWriting.error ? [{ severity: 'warning' as const, message: `${msg("writing.native.unavailable")} ${nativeWriting.error}`, source: 'writing', file: activePath || undefined }] : []), ...diagnostics, ...extensionRunner.diagnostics, ...realtime.diagnostics.map(item => ({
    ...item, severity: (item.severity === 'error' || item.severity === 'warning' ? item.severity : 'info') as Diagnostic['severity'], source: 'rtex-ts',
  })), ...(realtime.running && realtime.state === 'PassLimitReached' ? [{ severity: 'warning' as const, message: msg("app.references.have.not.converged"), source: 'rtex-ts' }] : []), ...(realtime.error ? [{ severity: 'warning' as const, message: `${msg("app.preview.acceleration.unavailable.regular.compilation.remains.available")} ${realtime.error}`, source: 'rtex-ts', file: project?.rootFile || undefined }] : [])], [nativeWriting.error, nativeWriting.incomplete, activePath, writingContext?.incomplete, writingComposition?.incomplete, diagnostics, extensionRunner.diagnostics, realtime.diagnostics, realtime.running, realtime.state, realtime.error, project?.rootFile, language]);
  const errors = activeDiagnostics.filter((item) => item.severity === 'error').length;

  return (
    <div className={`app ${settings.focus ? 'focus-mode' : ''} ${zeroMode ? 'zero-mode' : ''}`}>
      {zeroMode && <button className="zero-exit" onClick={() => setZeroMode(false)} title={msg("app.exit.zero.interface.mode")}>{msg("app.exit.focus")}</button>}
      <TitleBar
        project={project}
        doc={writingDoc || null}
        settings={settings}
        compiling={compiling}
        compileResult={compileResult}
        hasPdf={Boolean(pdfPath)}
        sidebarOpen={sidebarOpen}
        pdfOpen={pdfOpen}
        moreActions={moreActions}
        onCloseProject={() => void handleCloseProject()}
        onOpenMain={openMainFile}
        onOpenPalette={() => setPaletteOpen(true)}
        onCompile={() => void runCompile()}
        onCancel={() => void cancelCompile()}
        onToggleSidebar={() => setSidebarOpen((value) => !value)}
        onTogglePdf={() => setPdfOpen((value) => !value)}
        onOpenFolder={() => void handleOpenFolder()}
        onShowProblems={() => setProblemsOpen(true)}
      />

      {!project ? (
        <Welcome
          recent={recent}
          onOpenFolder={() => void handleOpenFolder()}
          onDemo={() => void handleDemo()}
          onOpenRecent={(entry) => void handleRecent(entry)}
          onTemplates={() => setTemplatesOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onPalette={() => setPaletteOpen(true)}
        />
      ) : (
        <div className="workbench" inert={closing} aria-busy={closing}>
          {sidebarOpen && (
            <Sidebar
              project={project}
              compiling={compiling}
              onSelectRoot={(file) => void handleSelectRoot(file)}
              activePath={activePath}
              tab={sidebarTab}
              outline={outline}
              cursorLine={cursor.line}
              symbols={effectiveSymbols}
              assets={assets}
              writingNotes={notes}
              placeholders={placeholders}
              onOpenPlaceholder={item => void openPlaceholder(item)}
              onInsertPlaceholder={kind => void insertPlaceholder(kind)}
              onOpenNote={note => void gotoLocation(note.file, note.line, 1, true)}
              onToggleNote={note => void toggleNote(note)}
              onInsertNote={() => editorRef.current?.leaveNote()}
              onTabChange={setSidebarTab}
              onOpenFile={handleOpenFile}
              onRenameFile={(path) => void handleRenameFile(path)}
              onMoveDirectory={(path) => void handleMoveDirectory(path)}
              onCreateFolder={handleCreateFolder}
              onCreateFile={handleCreateFile}
              onMoveFile={(file) => void handleMoveFile(file)}
              onDeleteFile={(file) => void handleDeleteFile(file)}
              onRenameFolder={(dir) => void handleMoveDirectory(dir)}
              onDeleteFolder={(dir) => void handleDeleteFolder(dir)}
              onOutlineClick={(item) => void gotoLocation(item.file || activePath || undefined, item.line)}
              onInsert={insert}
              onInsertAsset={handleInsertAsset}
              onPreviewAsset={(asset) => setPreviewFile(asset.path)}
              onImportAssets={handleImportAssets}
              onDeleteAsset={handleDeleteAsset}
              onOpenFolder={() => void handleOpenFolder()}
              onSearchResult={handleSearchResult}
            />
          )}

          <main className="editor-column">
            <div className="editor-surface">
              {previewFile ? (
                <FilePreview
                  path={previewFile}
                  onClose={() => setPreviewFile(null)}
                  onOpenText={(path) => {
                    setPreviewFile(null);
                    void openFile(path);
                  }}
                  onInsertImage={handleInsertImagePath}
                  onReveal={(path) => void window.texpro.reveal(path)}
                  onOpenExternal={(path) => void window.texpro.openPath(path)}
                />
              ) : activeDoc ? (
                <WritingSurface
                  key={activeDoc.path}
                  ref={editorRef}
                  path={activeDoc.path}
                  value={activeDoc.content}
                  savedContent={activeDoc.savedContent}
                  sessions={writingSessions.current}
                  diagnosticsStale={Boolean(compileResult && compiledSources.current[activeDoc.path] !== activeDoc.content)}
                  root={project.root}
                  mainText={project.rootFile ? docs[project.rootFile]?.content : undefined}
                  writingContext={writingContext}
                  nativeWriting={nativeWriting.projection}
                  writingComposition={writingComposition}
                  settings={settings}
                  symbols={effectiveSymbols}
                  diagnostics={activeDiagnostics}
                  onCompositionChange={setComposing}
                  onChange={(content) => {
                    const current = docsRef.current;
                      const doc = current[activeDoc.path];
                      if (!doc) return;
                      const next = {
                        ...current,
                        [activeDoc.path]: {
                          ...doc,
                          content,
                          dirty: content !== doc.savedContent,
                        },
                      };
                      docsRef.current = next; setDocs(next);
                  }}
                  readSource={async file => docsRef.current[file]?.content ?? await window.texpro.readFile(file)}
                  onRenameLabel={renameProjectLabel}
                  onProjectHistory={projectHistory}
                  canJoinHistory={file => writingHistory.current.canJoin(file)}
                  onHistoryTransactions={(file, transactions) => {
                    if (!collabExtension) for (const transaction of transactions) writingHistory.current.record(file, transaction);
                  }}
                  onCursor={setCursor}
                  onSave={() => void saveActive()}
                  onCompile={() => void runCompile()}
                  onPalette={() => setPaletteOpen(true)}
                  onForwardSync={manualForwardSync}
                  onPasteImage={(file) => void handleImageFiles([file])}
                  onDropFiles={(files) => void handleImageFiles(files)}
                  spellWords={spellWords}
                  gotoRequest={gotoRequest}
                  collabExtension={collabExtension}
                  buffer={file => docsRef.current[file]}
                  fileDiagnosticsStale={(file, source) => Boolean(compileResult && compiledSources.current[file] !== source)}
                  canEditFile={(file, source) => projectRef.current === project && editableFiles.has(file) && writingComposition?.sources[file] !== undefined && (docsRef.current[file]?.content ?? writingComposition.sources[file]) === source}
                  onFileFocus={(file, source) => {
                    if (projectRef.current !== project || !editableFiles.has(file)) return;
                    if (!docsRef.current[file] && writingComposition?.sources[file] === source) {
                      const next = { ...docsRef.current, [file]: { path: file, content: source, savedContent: source, dirty: false } };
                      docsRef.current = next; setDocs(next);
                    }
                    setWritingPath(file);
                  }}
                  onFileChange={(file, before, content) => {
                    if (projectRef.current !== project || !editableFiles.has(file) || writingComposition?.sources[file] === undefined) return;
                    const doc = docsRef.current[file] ?? (writingComposition.sources[file] === before ? { path: file, content: before, savedContent: before, dirty: false } : undefined);
                    if (!doc || doc.content !== before) return;
                    const next = { ...docsRef.current, [file]: { ...doc, content, dirty: content !== doc.savedContent } };
                    docsRef.current = next; setDocs(next);
                  }}
                />
              ) : (
                <div className="editor-loading">
                  {openingFile ? msg("app.opening.name", { name: basename(openingFile) }) : msg("app.select.a.file.to.start.editing")}
                </div>
              )}
            </div>
            <ProblemsPanel
              logRequest={logRequest}
              open={problemsOpen}
              compiling={compiling}
              diagnostics={activeDiagnostics}
              compileResult={compileResult}
              log={compileLog}
              onToggle={() => setProblemsOpen((value) => !value)}
              onDiagnosticClick={handleDiagnosticClick}
            />
          </main>

          {pdfOpen && (
            <Suspense fallback={<aside className="editor-loading" role="status">{msg("app.opening.pdf.preview")}</aside>}>
            <PdfPane
              realtime={realtime}
              formalCurrent={pdfCurrent}
              onEnsureCompiled={ensureCompiled}
              bytes={pdfBytes}
              previousBytes={previousPdfBytes}
              pdfPath={pdfPath}
              compiling={compiling}
              error={compileResult?.error || (errors > 0 ? `${errors} compile errors` : null)}
              syncTarget={syncTarget}
              hotspots={boxHotspots}
              onCompile={() => void runCompile()}
              onInverse={(pageNumber, x, y, points) => void handleInverse(pageNumber, x, y, points)}
              onOpenPdf={openPdf}
              onReveal={revealPdf}
              onPageChange={setPage}
            />
            </Suspense>
          )}
        </div>
      )}

      {project && (
        <StatusBar
          compileResult={compileResult?.ok && !pdfCurrent ? null : compileResult}
          compiling={compiling}
          cursor={cursor}
          words={stats.words}
          diagnostics={activeDiagnostics}
          page={page}
          visual={settings.visual}
          focus={settings.focus}
          onProblems={() => setProblemsOpen(true)}
        />
      )}

      <ExtensionTool runner={extensionRunner} />
      <TextRequestHost projectKey={project?.root || 'welcome'} />
      <CommandPalette
        open={paletteOpen}
        actions={paletteActions}
        onClose={() => setPaletteOpen(false)}
      />
      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        onChange={updateSettings}
        onClose={() => setSettingsOpen(false)}
        onOpenTemplates={() => {
          setSettingsOpen(false);
          setTemplatesOpen(true);
        }}
        onOpenChart={() => {
          setSettingsOpen(false);
          if (beginWritingHelper('chart')) { setChartSource(null); setChartOpen(true); }
        }}
        onOpenTikz={() => {
          setSettingsOpen(false);
          setSourceStudioKind('diagram'); setTikzSource(null);
          if (beginWritingHelper('tikz')) setTikzOpen(true);
        }}
      />
      <TemplateGallery
        open={templatesOpen}
        userTemplates={userTemplates}
        activeDoc={writingDoc || null}
        activeEngine={settings.engine}
        onClose={() => { setTemplatesOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }}
        onCreate={handleCreateFromTemplate}
        onSaveCurrent={handleSaveTemplate}
        onDuplicate={handleSaveTemplate}
        onDeleteTemplate={handleDeleteTemplate}
      />
      <PgfplotsStudio
        initialSource={chartSource}
        preamble={writingContext?.preamble}
        engine={settings.engine}
        open={chartOpen}
        projectRoot={project?.root || null}
        filePath={writingFile}
        onClose={() => { setChartOpen(false); closeWritingHelper('chart'); }}
        onInsert={(code) => void applyWritingHelper('chart', code, chartSource ? [] : ['tikz', 'pgfplots'])}
      />
      <ExtensionsPanel
        open={pluginOpen}
        items={extensions.items} hostError={extensions.error} onRefresh={extensions.refresh}
        themePackage={settings.themePackage} onPreviewTheme={extensions.preview}
        onApplyTheme={(themePackage, theme) => { updateSettings({ theme, themePackage }); extensions.preview(undefined); }}
        onRun={extensionRunner.open} onRunPanel={extensionRunner.openPanel}
        onTemplate={payload => { void (async () => { try { const next = await window.texpro.createProject(payload); if (next) { setPluginOpen(false); await loadProject(next); } } catch (error) { pushToast(msg("app.could.not.create.project"), 'error', String(error)); } })(); }}
        projectRoot={project?.root || null}
        completions={customCompletions}
        onClose={() => setPluginOpen(false)}
        onCompletionsChange={setCustomCompletions}
        onOpenMcp={() => { setPluginOpen(false); setMcpOpen(true); }}
      />
      <PaperApiPanel open={paperApiOpen} projectRoot={project?.root || null} onClose={() => setPaperApiOpen(false)} />
      <PaperStudio
        open={paperOpen}
        projectRoot={project?.root || null}
        onClose={() => setPaperOpen(false)}
        onJump={(file, line) => { setPaperOpen(false); void gotoLocation(file, line, 1, true); }}
      />
      <CrewPanel
        open={crewOpen}
        projectRoot={project?.root || null}
        rootFile={project?.rootFile || null}
        onClose={() => setCrewOpen(false)}
        onOpenBuildDetails={() => { setCrewOpen(false); openBuildDetails(); }}
        onApplied={() => { const current = projectRef.current; if (current) { void refreshProjectData(); const path = activePathRef.current; if (path) void openFile(path); } }}
      />
      <CommandStudio
        open={commandOpen}
        projectRoot={project?.root || null}
        rootFile={project?.rootFile || null}
        onBeforeRun={saveAll}
        actions={actions}
        customCompletions={customCompletions}
        onClose={() => setCommandOpen(false)}
        onActionsChange={setActions}
        onCompletionsChange={setCustomCompletions}
      />
      <PackageManager
        open={packageOpen}
        documentText={project?.rootFile ? docs[project.rootFile]?.content || '' : ''}
        onClose={() => setPackageOpen(false)}
        onApply={(text, engine) => {
          void editMainFile(editor => editor.replaceAll(text));
          if (engine) setSettings((current) => ({ ...current, engine }));
          setPackageOpen(false);
          pushToast(tr("app.document.setup.applied"), 'success');
        }}
      />
      <McpElicitation
        payload={elicitation}
        onRespond={(result) => {
          if (elicitation) void window.texpro.respondElicitation(elicitation.id, result);
          setElicitation(null);
        }}
      />
      <GitPanel
        open={gitOpen}
        projectRoot={project?.root || null}
        onClose={() => setGitOpen(false)}
        onOpenProject={(path) => { void window.texpro.openProject(path).then((next) => loadProject(next)).catch((error) => pushToast(tr("app.could.not.open.project"), 'error', String(error))); }}
        onGitChange={setGitManaged}
      />
      <CollabPanel
        open={collabOpen}
        activeFile={activePath}
        content={activeDoc?.content || ''}
        onClose={() => setCollabOpen(false)}
        onSessionChange={(extension, file) => { writingHistory.current.clear(); setCollabExtension(extension); setCollabFile(file); }}
      />
      <InkStudio
        open={inkOpen}
        projectRoot={project?.root || null}
        activeFile={writingFile}
        assetsDir={projectConfig.directories.assets}
        onClose={() => { setInkOpen(false); closeWritingHelper('ink'); }}
        onInsert={(text) => void applyWritingHelper('ink', text, ['graphicx'])}
      />
      <SchematicStudio
        initialSource={schematicSource}
        preamble={writingContext?.preamble}
        engine={settings.engine}
        open={schematicMode !== null}
        mode={schematicMode || 'circuit'}
        projectRoot={project?.root || null}
        filePath={writingFile}
        onClose={() => { setSchematicMode(null); closeWritingHelper('schematic'); }}
        onInsert={(code, packageName) => void applyWritingHelper('schematic', code, schematicSource ? [] : [packageName])}
      />
      <BackupPanel
        open={backupOpen}
        projectRoot={project?.root || null}
        onClose={() => { setBackupOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }}
        onReveal={(path) => void window.texpro.reveal(path)}
      />
      <VersionReview
        open={versionOpen}
        projectRoot={project?.root || null}
        activeFile={writingFile}
        activeContent={writingDoc?.content || ''}
        onClose={() => setVersionOpen(false)}
        onRestored={(file) => { setVersionOpen(false); void openFile(file); }}
        gitManaged={gitManaged}
        onOpenGit={() => { setVersionOpen(false); setGitOpen(true); }}
      />
      <FontCoverage
        open={fontOpen}
        projectRoot={project?.root || null}
        onClose={() => { setFontOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }}
        onOpen={(path) => void window.texpro.openPath(path)}
      />
      <ProjectGraph
        open={graphOpen}
        projectRoot={project?.root || null}
        onClose={() => setGraphOpen(false)}
        onOpen={(file, line) => { setGraphOpen(false); void gotoLocation(file, line, 1, true); }}
      />
      <ArxivPanel
        open={arxivOpen}
        projectRoot={project?.root || null}
        onClose={() => setArxivOpen(false)}
        onOpen={(path) => void window.texpro.openPath(path)}
        onReveal={(path) => void window.texpro.reveal(path)}
      />
      <McpPanel
        open={mcpOpen}
        projectRoot={project?.root || null}
        onClose={() => setMcpOpen(false)}
      />
      <AIAssistant
        open={aiOpen}
        settings={{ enabled: settings.aiEnabled, apiKey: settings.aiApiKey, model: settings.aiModel, baseUrl: settings.aiBaseUrl }}
        compileError={[
          ...((compileResult?.diagnostics || []).filter((item) => item.severity === 'error').map((item) => `${item.file || ''}:${item.line || 0} ${item.message}`)),
          compileResult?.error || '',
        ].filter(Boolean).join('\n')}
        defaultContext={writingDoc
          ? writingDoc.content.split('\n').slice(Math.max(0, cursor.line - 1), Math.min(writingDoc.content.split('\n').length, cursor.line + 3)).join('\n')
          : ''}
        selection={editorRef.current?.getSelection() || ''}
        onClose={() => setAiOpen(false)}
        onInsert={(text) => {
          if (!activePathRef.current) {
            pushToast(tr("app.open.a.document.first"), 'info');
            return;
          }
          editorRef.current?.insert(text);
          pushToast(tr("app.ai.result.inserted"), 'success');
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onApplyAction={(action) => {
          if (!activePathRef.current) return;
          if (action.type === 'insert') editorRef.current?.insert(action.text);
          else if (action.type === 'replace-selection') editorRef.current?.replaceSelection(action.text);
          else if (action.type === 'replace-document') {
            if (!window.confirm(tr("app.replace.the.entire.document.with.this.ai.action"))) return;
            const length = editorRef.current?.getContent().length || 0;
            editorRef.current?.replaceRange(0, length, action.text);
          }
          pushToast(tr("app.ai.action.applied"), 'success', action.type);
        }}
      />
      <CommentsPanel
        open={commentsOpen}
        comments={comments}
        activeFile={writingFile}
        currentLine={cursor.line}
        currentSnippet={(writingDoc?.content.split('\n')[Math.max(0, cursor.line - 1)] || '').trim()}
        onClose={() => setCommentsOpen(false)}
        onAdd={handleAddComment}
        onResolve={(id, resolved) => void saveComments(comments.map((comment) => (comment.id === id ? { ...comment, resolved } : comment)))}
        onDelete={(id) => void saveComments(comments.filter((comment) => comment.id !== id))}
        onOpen={(comment) => { setCommentsOpen(false); void gotoLocation(comment.file, comment.line, 1, true); }}
      />
      <ExportStudio
        open={exportOpen}
        onReviewPlaceholders={() => { setExportOpen(false); setSidebarOpen(true); setSidebarTab('placeholders'); editorRef.current?.focus(); }}
        source={writingDoc?.content || ''}
        name={writingDoc ? basename(writingDoc.path) : 'document.tex'}
        onClose={() => setExportOpen(false)}
      />
      <ProjectDoctor
        open={doctorOpen}
        projectRoot={project?.root || null}
        buildDir={projectConfig.directories.build}
        onClose={() => setDoctorOpen(false)}
        onOpenIssue={(file, line) => { setDoctorOpen(false); void gotoLocation(file, line, 1, true); }}
        onCleanBuild={async () => {
          const currentProject = projectRef.current;
          if (!currentProject) return;
          await window.texpro.cleanBuild(currentProject.root, projectConfigRef.current.directories.build);
          setPdfPath(null);
          setPdfBytes(null);
          pushToast(tr("app.build.artifacts.removed"), 'success');
        }}
      />
      <TableStudio
        open={Boolean(tableRequest)}
        source={tableRequest?.source || ''}
        onClose={() => { setTableRequest(null); closeWritingHelper('table'); }}
        onApply={(code, useBooktabs) => {
          void applyWritingHelper('table', code, useBooktabs ? ['booktabs'] : []);
          setTableRequest(null);
        }}
      />
      <ImportStudio
        open={importOpen}
        hasProject={Boolean(project)}
        onClose={() => setImportOpen(false)}
        onInsert={handleInsertImport}
        onCreate={handleCreateImport}
      />
      <TemplateWorkshop
        open={workshopOpen}
        onClose={() => setWorkshopOpen(false)}
        onSave={handleSaveTemplate}
        onApply={(content) => {
          const doc = editorRef.current?.getPath() || activePathRef.current;
          if (!doc) {
            pushToast(tr("app.open.a.document.first"), 'info');
            return;
          }
          if (!window.confirm(tr("app.replace.the.current.document.with.this.template"))) return;
          const filled = fillTemplate(content, {
            title: basename(doc).replace(/\.(tex|ltx)$/i, ''),
            author: '',
            projectName: project?.name || 'document',
          });
          const length = docsRef.current[doc]?.content.length || 0;
          editorRef.current?.replaceRange(0, length, filled);
          pushToast(tr("app.template.applied"), 'success', 'LaTeX');
        }}
      />
      <ProjectStudio
        open={projectStudioOpen}
        project={project}
        config={projectConfig}
        onClose={() => setProjectStudioOpen(false)}
        onSaveConfig={handleSaveProjectConfig}
        onCreateModule={handleCreateModule}
        onApply={handleApplyProjectConfig}
      />
      <BibManager
        open={bibOpen}
        projectRoot={project?.root || null}
        activeFile={writingFile}
        activeContent={writingDoc?.content || ''}
        bibFiles={bibFiles}
        onClose={() => { setBibOpen(false); requestAnimationFrame(() => editorRef.current?.focus()); }}
        onInsertCite={handleInsertCite}
        onAddBibliography={handleAddBibliography}
        onChanged={() => void refreshProjectData()}
      />
      <FormulaStudio
        open={formulaOpen}
        initialLatex={formulaSeed}
        onClose={() => { setFormulaOpen(false); closeWritingHelper('formula'); }}
        onInsert={(code) => void applyWritingHelper('formula', code)}
      />
      <LayoutStudio
        open={layoutOpen}
        documentText={project?.rootFile ? docs[project.rootFile]?.content || '' : ''}
        onClose={() => setLayoutOpen(false)}
        onApply={handleApplyLayout}
      />
      <TikzStudio
        open={tikzOpen}
        projectRoot={project?.root || null}
        filePath={writingFile}
        initialSource={tikzSource}
        kind={sourceStudioKind}
        preamble={writingContext?.preamble}
        engine={settings.engine}
        onClose={() => { setTikzOpen(false); closeWritingHelper('tikz'); }}
        onInsert={(source) => void applyWritingHelper('tikz', source, tikzSource ? [] : writingPackages(source))}
      />
      {collabExtension && !collabOpen && (
        <button className="collab-live-pill" onClick={() => setCollabOpen(true)} title={msg("app.open.writing.room")}>
          <Users size={13} /> {msg("app.writing.room.live")}
        </button>
      )}
      <Toasts
        toasts={toasts}
        onDismiss={(id) => setToasts((current) => current.filter((item) => item.id !== id))}
      />
      <div className="status-announcer" aria-live="polite">{status}</div>
    </div>
  );
}
