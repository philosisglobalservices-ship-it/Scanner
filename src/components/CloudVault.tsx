import { useMemo, useState, type FormEvent } from 'react';
import {
  Download,
  FileText,
  FolderLock,
  Image as ImageIcon,
  Lock,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { deleteScanFromCloud, fetchScanPages } from '../lib/cloudStore';
import { exportScanToJpg, exportScanToPdf, exportScanToWord } from '../lib/exporters';
import { hashVaultPin } from '../lib/passwordStrength';
import type {
  ExportFormat,
  ScanCategory,
  ScanDocumentRecord,
  WorkingScanPage,
} from '../types/scanner';
import type { InitialScanDraft } from './ScanWorkbench';

interface CloudVaultProps {
  uid: string;
  scans: ScanDocumentRecord[];
  vaultPinHash?: string;
  vaultUnlocked: boolean;
  onUnlockVault: () => void;
  hasAccess: boolean;
  onRequireSubscription: () => void;
  onOpenInWorkbench: (draft: InitialScanDraft) => void;
  onStartNewScan: () => void;
}

const FILTER_CATEGORIES: Array<'All' | ScanCategory> = [
  'All',
  'Document',
  'Receipt',
  'ID & Card',
  'Note',
  'Photo',
];

const FILE_TYPE_FILTERS: Array<{ id: 'all' | ExportFormat; label: string }> = [
  { id: 'all', label: 'All Types' },
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'Word' },
  { id: 'jpg', label: 'JPG' },
];

function getFileTypeSearchTokens(format: ExportFormat | undefined): string[] {
  switch (format) {
    case 'docx':
      return ['docx', 'doc', 'word'];
    case 'jpg':
      return ['jpg', 'jpeg', 'image'];
    case 'pdf':
    default:
      return ['pdf'];
  }
}

function formatFileTypeLabel(format: ExportFormat | undefined): string {
  if (format === 'docx') return 'Word (.docx)';
  if (format === 'jpg') return 'JPG';
  return 'PDF';
}

export function CloudVault({
  uid,
  scans,
  vaultPinHash,
  vaultUnlocked,
  onUnlockVault,
  hasAccess,
  onRequireSubscription,
  onOpenInWorkbench,
  onStartNewScan,
}: CloudVaultProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFileType, setSelectedFileType] = useState<'all' | ExportFormat>('all');
  const [selectedCategory, setSelectedCategory] = useState<'All' | ScanCategory>('All');
  const [busyScanId, setBusyScanId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredScans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scans.filter((scan) => {
      const format = scan.defaultFormat || 'pdf';
      if (selectedCategory !== 'All' && scan.category !== selectedCategory) return false;
      if (selectedFileType !== 'all' && format !== selectedFileType) return false;
      if (!q) return true;
      const typeTokens = getFileTypeSearchTokens(format);
      return (
        scan.title.toLowerCase().includes(q) ||
        typeTokens.some((token) => token.includes(q) || q.includes(token)) ||
        scan.category.toLowerCase().includes(q) ||
        scan.extractedText.toLowerCase().includes(q)
      );
    });
  }, [scans, searchQuery, selectedFileType, selectedCategory]);

  async function handlePinSubmit(e: FormEvent) {
    e.preventDefault();
    if (!vaultPinHash) return;
    setPinError(null);
    const hashed = await hashVaultPin(pinInput.trim(), uid);
    if (hashed === vaultPinHash) {
      setPinInput('');
      onUnlockVault();
    } else {
      setPinError('Incorrect vault passcode. Try again.');
    }
  }

  async function handleQuickExport(scan: ScanDocumentRecord, format: 'pdf' | 'docx' | 'jpg') {
    if (!hasAccess) {
      onRequireSubscription();
      return;
    }
    setErrorMsg(null);
    setActionMsg(null);
    setBusyScanId(scan.id);
    try {
      const pageRecords = await fetchScanPages(uid, scan.id);
      if (pageRecords.length === 0) {
        throw new Error('No page images found for this document.');
      }
      const pages = pageRecords.map((p) => ({
        processedDataUrl: p.imageData,
        width: p.width,
        height: p.height,
      }));

      if (format === 'pdf') {
        await exportScanToPdf(scan.title, pages);
      } else if (format === 'jpg') {
        exportScanToJpg(scan.title, pages);
      } else {
        await exportScanToWord({
          title: scan.title,
          summary: scan.structuredSummary,
          extractedText: scan.extractedText,
          pages,
        });
      }
      setActionMsg(`Downloaded "${scan.title}" as ${format.toUpperCase()}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to export cloud document.');
    } finally {
      setBusyScanId(null);
    }
  }

  async function handleEditScan(scan: ScanDocumentRecord) {
    setErrorMsg(null);
    setBusyScanId(scan.id);
    try {
      const pageRecords = await fetchScanPages(uid, scan.id);
      const workingPages: WorkingScanPage[] = pageRecords.map((p) => ({
        id: p.id,
        originalDataUrl: p.imageData,
        processedDataUrl: p.imageData,
        width: p.width,
        height: p.height,
        rotation: 0,
      }));

      onOpenInWorkbench({
        scanId: scan.id,
        title: scan.title,
        category: scan.category,
        extractedText: scan.extractedText,
        structuredSummary: scan.structuredSummary,
        filterMode: scan.filterMode,
        defaultFormat: scan.defaultFormat,
        pages: workingPages,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to open document.');
    } finally {
      setBusyScanId(null);
    }
  }

  async function handleDelete(scanId: string) {
    setErrorMsg(null);
    setBusyScanId(scanId);
    try {
      await deleteScanFromCloud(uid, scanId);
      setConfirmDeleteId(null);
      setActionMsg('Document removed from your personal cloud.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete document.');
    } finally {
      setBusyScanId(null);
    }
  }

  if (vaultPinHash && !vaultUnlocked) {
    return (
      <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-800 mx-auto flex items-center justify-center">
          <FolderLock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-slate-900">Personal Cloud Locked</h1>
          <p className="text-xs text-slate-500">
            Enter your security passcode to view and export stored documents.
          </p>
        </div>

        <form onSubmit={(e) => void handlePinSubmit(e)} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder="Enter 4–6 digit PIN"
            className="w-full min-h-[48px] px-4 text-center tracking-[0.4em] font-mono text-lg border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          {pinError && <p className="text-xs text-red-600">{pinError}</p>}
          <button
            type="submit"
            disabled={pinInput.length < 4}
            className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white text-sm font-semibold rounded-xl transition-colors"
          >
            Unlock Cloud Vault
          </button>
        </form>
      </div>
    );
  }

  const totalStorageKb = Math.round(
    scans.reduce((acc, s) => acc + (s.fileSizeBytes || 0), 0) / 1024
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 || selectedFileType !== 'all' || selectedCategory !== 'All';

  return (
    <div className="space-y-5">
      {/* Top Search Bar for filtering by document title or file type */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search stored documents by title or file type"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by document title or file type (PDF, Word, JPG)..."
              className="w-full min-h-[44px] pl-10 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div
            className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl shrink-0"
            role="group"
            aria-label="Filter by file type"
          >
            {FILE_TYPE_FILTERS.map((ft) => (
              <button
                key={ft.id}
                type="button"
                onClick={() => setSelectedFileType(ft.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  selectedFileType === ft.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ft.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="text-2xl font-bold text-slate-900">Personal Cloud Vault</h1>
          <p className="text-xs text-slate-500 tabular-nums">
            {hasActiveFilters
              ? `Showing ${filteredScans.length} of ${scans.length} ${scans.length === 1 ? 'document' : 'documents'}`
              : `${scans.length} ${scans.length === 1 ? 'document' : 'documents'}`}{' '}
            &middot; {totalStorageKb.toLocaleString()} KB encrypted storage
          </p>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {FILTER_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {actionMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {actionMsg}
        </div>
      )}

      {filteredScans.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              {scans.length === 0 ? 'Your personal cloud is empty' : 'No matching scans'}
            </h2>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {scans.length === 0
                ? 'Scan any paper document, receipt, or photo and tap Save to Personal Cloud to keep it accessible across all devices.'
                : 'No stored documents matched that title or file type filter.'}
            </p>
          </div>
          {scans.length === 0 ? (
            <button
              type="button"
              onClick={onStartNewScan}
              className="min-h-[44px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl transition-colors"
            >
              Scan Your First Document
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedFileType('all');
                setSelectedCategory('All');
              }}
              className="min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors"
            >
              Clear Search &amp; Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredScans.map((scan) => {
            const updatedDate = scan.updatedAt?.toMillis
              ? new Date(scan.updatedAt.toMillis()).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })
              : 'Just now';
            const kb = Math.max(1, Math.round((scan.fileSizeBytes || 0) / 1024));
            const isBusy = busyScanId === scan.id;

            return (
              <div
                key={scan.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex gap-3.5 items-start">
                  <div className="w-16 h-20 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                    {scan.thumbnailData ? (
                      <img
                        src={scan.thumbnailData}
                        alt={scan.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <FileText className="w-5 h-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 truncate">{scan.title}</h3>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>{scan.category}</span>
                      <span aria-hidden="true">&middot;</span>
                      <span className="font-medium text-slate-700">
                        {formatFileTypeLabel(scan.defaultFormat)}
                      </span>
                      <span aria-hidden="true">&middot;</span>
                      <span>
                        {scan.pageCount} {scan.pageCount === 1 ? 'page' : 'pages'}
                      </span>
                      <span aria-hidden="true">&middot;</span>
                      <span>{kb} KB</span>
                    </div>
                    <p className="text-[11px] text-slate-400">{updatedDate}</p>
                    {scan.structuredSummary && (
                      <p className="text-xs text-slate-600 line-clamp-2 pt-0.5">
                        {scan.structuredSummary}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickExport(scan, 'pdf')}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickExport(scan, 'docx')}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Word</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickExport(scan, 'jpg')}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>JPG</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleEditScan(scan)}
                      aria-label={`Edit ${scan.title}`}
                      className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    {confirmDeleteId === scan.id ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(scan.id)}
                        className="min-h-[38px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(scan.id)}
                        aria-label={`Delete ${scan.title}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
