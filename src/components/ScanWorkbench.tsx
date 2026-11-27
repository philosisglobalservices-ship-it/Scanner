import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronRight,
  Clock,
  CloudUpload,
  Copy,
  Crop,
  FileDown,
  FileText,
  Image as ImageIcon,
  Lock,
  Plus,
  RotateCw,
  ScanText,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { fetchScanPages, saveScanToCloud } from '../lib/cloudStore';
import { exportScanToJpg, exportScanToPdf, exportScanToWord } from '../lib/exporters';
import {
  createThumbnailDataUrl,
  fileToDataUrl,
  processScanImage,
  urlToDataUrl,
} from '../lib/imageProcessing';
import {
  BLUEPRINT_LIMITS,
  type CropRect,
  type ExportFormat,
  type FilterMode,
  type OcrResult,
  type OcrSection,
  type ScanCategory,
  type ScanDocumentRecord,
  type WorkingScanPage,
} from '../types/scanner';
import { CameraScannerModal } from './CameraScannerModal';
import { CropOverlay } from './CropOverlay';

const SAMPLE_INVOICE_URL = '/src/assets/images/sample_invoice_scan_1795777821063.jpg';
const SAMPLE_CONTRACT_URL = '/src/assets/images/sample_contract_scan_1795777822388.jpg';

const CATEGORIES: ScanCategory[] = ['Document', 'Receipt', 'ID & Card', 'Note', 'Photo'];
const FILTER_PRESETS: Array<{ id: FilterMode; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'document', label: 'Document' },
  { id: 'grayscale', label: 'Grayscale' },
  { id: 'high_contrast', label: 'High Contrast' },
];

export interface InitialScanDraft {
  scanId?: string;
  title: string;
  category: ScanCategory;
  extractedText: string;
  structuredSummary: string;
  filterMode: FilterMode;
  defaultFormat?: ExportFormat;
  pages: WorkingScanPage[];
}

interface ScanWorkbenchProps {
  uid: string;
  hasAccess: boolean;
  onRequireSubscription: () => void;
  initialDraft: InitialScanDraft | null;
  recentScans: ScanDocumentRecord[];
  onOpenCloudVault: () => void;
  onClearDraft: () => void;
  onSavedToCloud: (scanId: string) => void;
}

export function ScanWorkbench({
  uid,
  hasAccess,
  onRequireSubscription,
  initialDraft,
  recentScans,
  onOpenCloudVault,
  onClearDraft,
  onSavedToCloud,
}: ScanWorkbenchProps) {
  const [editingScanId, setEditingScanId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('New Scanned Document');
  const [category, setCategory] = useState<ScanCategory>('Document');
  const [filterMode, setFilterMode] = useState<FilterMode>('document');
  const [defaultFormat, setDefaultFormat] = useState<ExportFormat>('pdf');
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(8);
  const [pages, setPages] = useState<WorkingScanPage[]>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [extractedText, setExtractedText] = useState('');
  const [summary, setSummary] = useState('');
  const [ocrSections, setOcrSections] = useState<OcrSection[]>([]);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [showSliders, setShowSliders] = useState(false);
  const [isCropping, setIsCropping] = useState(false);
  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isExtractingText, setIsExtractingText] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [loadingRecentId, setLoadingRecentId] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [isExporting, setIsExporting] = useState<'pdf' | 'docx' | 'jpg' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!initialDraft) return;
    setEditingScanId(initialDraft.scanId);
    setTitle(initialDraft.title);
    setCategory(initialDraft.category);
    setFilterMode(initialDraft.filterMode);
    setDefaultFormat(initialDraft.defaultFormat || 'pdf');
    setExtractedText(initialDraft.extractedText);
    setSummary(initialDraft.structuredSummary);
    setPages(initialDraft.pages);
    setActivePageIndex(0);
    setOcrSections([]);
    setBrightness(0);
    setContrast(0);
    setStatusMessage('Loaded document from your personal cloud.');
    setErrorMessage(null);
  }, [initialDraft]);

  // Re-apply filter presets whenever filterMode, brightness, or contrast changes
  async function reprocessAllPages(
    sourcePages: WorkingScanPage[],
    nextMode: FilterMode,
    nextBright: number,
    nextContrast: number
  ) {
    if (sourcePages.length === 0) return;
    setIsProcessingImage(true);
    try {
      const updated = await Promise.all(
        sourcePages.map(async (p) => {
          const result = await processScanImage(p.originalDataUrl, {
            filterMode: nextMode,
            brightness: nextBright,
            contrast: nextContrast,
            rotation: p.rotation,
            crop: p.crop,
          });
          return {
            ...p,
            processedDataUrl: result.dataUrl,
            width: result.width,
            height: result.height,
          };
        })
      );
      setPages(updated);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to enhance image.');
    } finally {
      setIsProcessingImage(false);
    }
  }

  async function ingestDataUrls(dataUrls: string[], suggestedLabel?: string) {
    if (dataUrls.length === 0) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsProcessingImage(true);

    try {
      const remainingSlots = BLUEPRINT_LIMITS.MAX_PAGES_PER_SCAN - pages.length;
      const incoming = dataUrls.slice(0, remainingSlots);
      const newPages: WorkingScanPage[] = [];

      for (const rawUrl of incoming) {
        const processed = await processScanImage(rawUrl, {
          filterMode,
          brightness,
          contrast,
          rotation: 0,
        });
        newPages.push({
          id: `pg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          originalDataUrl: rawUrl,
          processedDataUrl: processed.dataUrl,
          width: processed.width,
          height: processed.height,
          rotation: 0,
        });
      }

      const combined = [...pages, ...newPages];
      setPages(combined);
      setActivePageIndex(pages.length);
      if (pages.length === 0 && suggestedLabel) {
        setTitle(suggestedLabel);
      }
      setStatusMessage(
        `${newPages.length} ${newPages.length === 1 ? 'page' : 'pages'} enhanced and ready.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setIsProcessingImage(false);
    }
  }

  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    for (const file of Array.from(files).slice(0, 10)) {
      if (file.type.startsWith('image/')) {
        urls.push(await fileToDataUrl(file));
      }
    }
    if (urls.length === 0) {
      setErrorMessage('Please choose image files (JPG, PNG, or WebP).');
      return;
    }
    await ingestDataUrls(urls);
  }

  async function handleLoadSample(url: string, sampleTitle: string, sampleCat: ScanCategory) {
    setErrorMessage(null);
    setIsProcessingImage(true);
    try {
      const dataUrl = await urlToDataUrl(url);
      setCategory(sampleCat);
      await ingestDataUrls([dataUrl], sampleTitle);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not load sample document.');
      setIsProcessingImage(false);
    }
  }

  async function handleRotateActivePage() {
    const active = pages[activePageIndex];
    if (!active) return;
    setIsCropping(false);
    setCropSourceUrl(null);
    setIsProcessingImage(true);
    try {
      const nextRot = (active.rotation + 90) % 360;
      const processed = await processScanImage(active.originalDataUrl, {
        filterMode,
        brightness,
        contrast,
        rotation: nextRot,
      });
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === activePageIndex
            ? {
                ...p,
                rotation: nextRot,
                crop: undefined,
                processedDataUrl: processed.dataUrl,
                width: processed.width,
                height: processed.height,
              }
            : p
        )
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not rotate page.');
    } finally {
      setIsProcessingImage(false);
    }
  }

  async function handleOpenCropMode() {
    const active = pages[activePageIndex];
    if (!active) return;
    setErrorMessage(null);
    setIsProcessingImage(true);
    try {
      const fullRotated = await processScanImage(active.originalDataUrl, {
        filterMode,
        brightness,
        contrast,
        rotation: active.rotation,
      });
      setCropSourceUrl(fullRotated.dataUrl);
      setIsCropping(true);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not open cropper.');
    } finally {
      setIsProcessingImage(false);
    }
  }

  async function handleApplyCrop(nextCrop: CropRect) {
    const active = pages[activePageIndex];
    if (!active) return;
    setIsCropping(false);
    setCropSourceUrl(null);
    setIsProcessingImage(true);
    try {
      const processed = await processScanImage(active.originalDataUrl, {
        filterMode,
        brightness,
        contrast,
        rotation: active.rotation,
        crop: nextCrop,
      });
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === activePageIndex
            ? {
                ...p,
                crop: nextCrop,
                processedDataUrl: processed.dataUrl,
                width: processed.width,
                height: processed.height,
              }
            : p
        )
      );
      setStatusMessage('Cropped boundaries applied to scanned page.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to apply crop.');
    } finally {
      setIsProcessingImage(false);
    }
  }

  async function handleResetCrop() {
    const active = pages[activePageIndex];
    if (!active) return;
    setIsCropping(false);
    setCropSourceUrl(null);
    setIsProcessingImage(true);
    try {
      const processed = await processScanImage(active.originalDataUrl, {
        filterMode,
        brightness,
        contrast,
        rotation: active.rotation,
      });
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === activePageIndex
            ? {
                ...p,
                crop: undefined,
                processedDataUrl: processed.dataUrl,
                width: processed.width,
                height: processed.height,
              }
            : p
        )
      );
      setStatusMessage('Crop reset to full page.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to reset crop.');
    } finally {
      setIsProcessingImage(false);
    }
  }

  function handleRemovePage(index: number) {
    setPages((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      if (activePageIndex >= next.length) {
        setActivePageIndex(Math.max(0, next.length - 1));
      }
      return next;
    });
  }

  function handleMovePage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    setIsCropping(false);
    setCropSourceUrl(null);
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
    setActivePageIndex(target);
  }

  function handleResetSession() {
    setEditingScanId(undefined);
    setTitle('New Scanned Document');
    setCategory('Document');
    setDefaultFormat('pdf');
    setPages([]);
    setActivePageIndex(0);
    setExtractedText('');
    setSummary('');
    setOcrSections([]);
    setStatusMessage(null);
    setErrorMessage(null);
    onClearDraft();
  }

  async function runOcrExtraction(): Promise<OcrResult | null> {
    if (pages.length === 0) {
      setErrorMessage('Capture or upload a page first before extracting text.');
      return null;
    }
    setErrorMessage(null);
    setIsExtractingText(true);

    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Authentication token unavailable. Please sign in again.');
      }

      const payloadPages = pages.slice(0, 10).map((p) => ({
        base64: p.processedDataUrl,
        mimeType: 'image/jpeg',
      }));

      const resp = await fetch('/api/scan/ocr', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pages: payloadPages }),
      });

      const data = (await resp.json()) as OcrResult & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Document text extraction failed.');
      }

      setExtractedText(data.fullText || '');
      setSummary(data.summary || '');
      setOcrSections(Array.isArray(data.sections) ? data.sections : []);
      if (data.suggestedTitle && (title === 'New Scanned Document' || !editingScanId)) {
        setTitle(data.suggestedTitle);
      }
      if (data.category) {
        setCategory(data.category);
      }
      setStatusMessage('Text extracted cleanly and ready for Word or PDF export.');
      return data;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to extract text.');
      return null;
    } finally {
      setIsExtractingText(false);
    }
  }

  async function handleExport(format: 'pdf' | 'docx' | 'jpg') {
    if (!hasAccess) {
      onRequireSubscription();
      return;
    }
    if (pages.length === 0) {
      setErrorMessage('Capture or upload at least one page to convert.');
      return;
    }

    setDefaultFormat(format);
    setErrorMessage(null);
    setIsExporting(format);
    try {
      if (format === 'pdf') {
        await exportScanToPdf(title, pages);
        setStatusMessage(`Exported "${title}.pdf" (${pages.length} ${pages.length === 1 ? 'page' : 'pages'}).`);
      } else if (format === 'jpg') {
        exportScanToJpg(title, pages);
        setStatusMessage(`Exported ${pages.length} enhanced JPG ${pages.length === 1 ? 'image' : 'images'}.`);
      } else {
        let textToUse = extractedText;
        let summaryToUse = summary;
        let sectionsToUse = ocrSections;

        if (!textToUse.trim()) {
          const ocrData = await runOcrExtraction();
          if (ocrData) {
            textToUse = ocrData.fullText;
            summaryToUse = ocrData.summary;
            sectionsToUse = ocrData.sections;
          }
        }

        await exportScanToWord({
          title,
          summary: summaryToUse,
          extractedText: textToUse,
          sections: sectionsToUse,
          pages,
        });
        setStatusMessage(`Exported "${title}.docx" Microsoft Word document.`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(null);
    }
  }

  async function handleSaveToCloud() {
    if (!hasAccess) {
      onRequireSubscription();
      return;
    }
    if (pages.length === 0) {
      setErrorMessage('Capture or upload a document before saving to your personal cloud.');
      return;
    }

    setErrorMessage(null);
    setIsSavingCloud(true);
    try {
      const thumb = await createThumbnailDataUrl(pages[0].processedDataUrl);
      const savedId = await saveScanToCloud({
        uid,
        scanId: editingScanId,
        title,
        category,
        extractedText,
        structuredSummary: summary,
        filterMode,
        defaultFormat,
        thumbnailData: thumb,
        pages,
      });
      setEditingScanId(savedId);
      const formatLabel =
        defaultFormat === 'docx' ? 'Word (.docx)' : defaultFormat === 'jpg' ? 'JPG' : 'PDF';
      setStatusMessage(`Saved as ${formatLabel} securely to your personal cloud vault.`);
      onSavedToCloud(savedId);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save to cloud.');
    } finally {
      setIsSavingCloud(false);
    }
  }

  async function handleOpenRecentScan(scan: ScanDocumentRecord) {
    setErrorMessage(null);
    setLoadingRecentId(scan.id);
    try {
      const pageRecords = await fetchScanPages(uid, scan.id);
      if (pageRecords.length === 0) {
        throw new Error('No page images found for this scan.');
      }
      const workingPages: WorkingScanPage[] = pageRecords.map((p) => ({
        id: p.id,
        originalDataUrl: p.imageData,
        processedDataUrl: p.imageData,
        width: p.width,
        height: p.height,
        rotation: 0,
      }));
      setEditingScanId(scan.id);
      setTitle(scan.title);
      setCategory(scan.category);
      setFilterMode(scan.filterMode);
      setDefaultFormat(scan.defaultFormat || 'pdf');
      setExtractedText(scan.extractedText);
      setSummary(scan.structuredSummary);
      setPages(workingPages);
      setActivePageIndex(0);
      setOcrSections([]);
      setBrightness(0);
      setContrast(0);
      setStatusMessage(`Loaded "${scan.title}" for quick editing or export.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load recent scan.');
    } finally {
      setLoadingRecentId(null);
    }
  }

  const displayedRecentScans = recentScans.slice(0, 3);
  const activePage = pages[activePageIndex] || null;

  return (
    <div className="space-y-6">
      {!hasAccess && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-950">7-Day Free Trial Ended</p>
              <p className="text-xs text-amber-800">
                Activate a Monthly (5,000/mo) or Annual (50,000/yr) plan via In-App Purchase to continue exporting and saving to cloud.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRequireSubscription}
            className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
          >
            Upgrade Plan
          </button>
        </div>
      )}

      {pages.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Primary Capture Card */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
                Scan any document or photo
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
                Use your camera or upload images to enhance contrast, extract editable text, convert directly to PDF, Word, or JPG, and store in your private cloud.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="min-h-[56px] px-5 py-3.5 bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white rounded-xl font-semibold text-sm flex items-center justify-center gap-2.5 transition-all"
              >
                <Camera className="w-5 h-5" />
                <span>Open Camera Scanner</span>
              </button>

              <label className="min-h-[56px] px-5 py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-xl font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer transition-colors">
                <Upload className="w-5 h-5" />
                <span>Upload Photos / Scans</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleFileUpload(e.target.files)}
                />
              </label>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
              <span>Multi-page PDF</span>
              <span aria-hidden="true">&middot;</span>
              <span>Editable Word (.docx)</span>
              <span aria-hidden="true">&middot;</span>
              <span>Enhanced JPG</span>
              <span aria-hidden="true">&middot;</span>
              <span>Personal Cloud Sync</span>
            </div>
          </div>

          {/* Instant Sample Documents */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">Try a sample scan</h2>
              <p className="text-xs text-slate-500">
                Test enhancement, OCR text extraction, and PDF/Word conversion in one tap.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isProcessingImage}
                onClick={() =>
                  void handleLoadSample(SAMPLE_INVOICE_URL, 'Apex Creative Invoice', 'Receipt')
                }
                className="group text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl p-2.5 space-y-2 transition-colors"
              >
                <div className="aspect-[3/4] w-full rounded-lg overflow-hidden bg-slate-200 flex items-center justify-center">
                  <img
                    src={SAMPLE_INVOICE_URL}
                    alt="Sample printed business invoice"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                  />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900 truncate">Business Invoice</p>
                  <p className="text-[11px] text-slate-500">Receipt &middot; 1 page</p>
                </div>
              </button>

              <button
                type="button"
                disabled={isProcessingImage}
                onClick={() =>
                  void handleLoadSample(SAMPLE_CONTRACT_URL, 'Consulting Agreement', 'Document')
                }
                className="group text-left bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl p-2.5 space-y-2 transition-colors"
              >
                <div className="aspect-[3/4] w-full rounded-lg overflow-hidden bg-slate-200 flex items-center justify-center">
                  <img
                    src={SAMPLE_CONTRACT_URL}
                    alt="Sample printed consulting agreement"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                  />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900 truncate">Service Agreement</p>
                  <p className="text-[11px] text-slate-500">Document &middot; 1 page</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Page Canvas + Filter Enhancement + Page Strip */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-500 tabular-nums">
                Page {activePageIndex + 1} of {pages.length}
                {activePage ? ` · ${activePage.width} × ${activePage.height}px` : ''}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (isCropping) {
                      setIsCropping(false);
                      setCropSourceUrl(null);
                    } else {
                      void handleOpenCropMode();
                    }
                  }}
                  disabled={isProcessingImage}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    isCropping
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>Crop</span>
                </button>
                <button
                  type="button"
                  onClick={handleRotateActivePage}
                  disabled={isProcessingImage}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSliders((s) => !s)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                    showSliders
                      ? 'bg-blue-50 text-blue-700'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Tune</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetSession}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-700 text-xs font-semibold transition-colors"
                >
                  New Scan
                </button>
              </div>
            </div>

            {/* Active Page Preview or Interactive Cropping Canvas */}
            {isCropping && cropSourceUrl && activePage ? (
              <CropOverlay
                imageUrl={cropSourceUrl}
                initialCrop={activePage.crop}
                onApply={(crop) => void handleApplyCrop(crop)}
                onReset={() => void handleResetCrop()}
                onCancel={() => {
                  setIsCropping(false);
                  setCropSourceUrl(null);
                }}
              />
            ) : (
              <div className="relative bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center min-h-[300px] max-h-[480px]">
                {activePage && (
                  <img
                    src={activePage.processedDataUrl}
                    alt={`Scanned page ${activePageIndex + 1}`}
                    referrerPolicy="no-referrer"
                    className="max-h-[460px] w-auto object-contain"
                  />
                )}
                {isProcessingImage && (
                  <div className="absolute inset-0 bg-slate-950/50 flex items-center justify-center text-white text-xs font-semibold">
                    Enhancing page...
                  </div>
                )}
              </div>
            )}

            {/* Filter Presets */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-xl">
              {FILTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setFilterMode(preset.id);
                    void reprocessAllPages(pages, preset.id, brightness, contrast);
                  }}
                  className={`min-h-[40px] px-2 text-xs font-semibold rounded-lg transition-colors truncate ${
                    filterMode === preset.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {showSliders && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <label className="space-y-1.5 block">
                  <div className="flex justify-between text-xs font-medium text-slate-700">
                    <span>Brightness</span>
                    <span className="tabular-nums">{brightness}</span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    value={brightness}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setBrightness(val);
                      void reprocessAllPages(pages, filterMode, val, contrast);
                    }}
                    className="w-full accent-blue-700"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex justify-between text-xs font-medium text-slate-700">
                    <span>Contrast</span>
                    <span className="tabular-nums">{contrast}</span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={45}
                    value={contrast}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setContrast(val);
                      void reprocessAllPages(pages, filterMode, brightness, val);
                    }}
                    className="w-full accent-blue-700"
                  />
                </label>
              </div>
            )}

            {/* Sequential Multi-page Strip */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 tabular-nums">
                  Page Sequence ({pages.length} {pages.length === 1 ? 'page' : 'pages'})
                </span>
                {pages.length > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={activePageIndex === 0}
                      onClick={() => handleMovePage(activePageIndex, -1)}
                      aria-label="Move page earlier"
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-35 text-slate-700 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Earlier</span>
                    </button>
                    <button
                      type="button"
                      disabled={activePageIndex >= pages.length - 1}
                      onClick={() => handleMovePage(activePageIndex, 1)}
                      aria-label="Move page later"
                      className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-35 text-slate-700 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <span>Later</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {pages.map((p, idx) => (
                  <div key={p.id} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCropping(false);
                        setCropSourceUrl(null);
                        setActivePageIndex(idx);
                      }}
                      className={`relative w-16 h-20 rounded-xl overflow-hidden border-2 transition-colors ${
                        idx === activePageIndex ? 'border-blue-700' : 'border-slate-200'
                      }`}
                    >
                      <img
                        src={p.processedDataUrl}
                        alt={`Page ${idx + 1} thumbnail`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[10px] font-semibold tabular-nums">
                        {idx + 1}
                      </span>
                    </button>
                    {pages.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemovePage(idx)}
                        aria-label={`Remove page ${idx + 1}`}
                        className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center hover:bg-red-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="w-16 h-20 shrink-0 rounded-xl border border-dashed border-slate-300 hover:border-blue-600 hover:bg-blue-50/40 flex flex-col items-center justify-center gap-1 text-slate-600 text-[11px] font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  <span>Camera</span>
                </button>

                <label className="w-16 h-20 shrink-0 rounded-xl border border-dashed border-slate-300 hover:border-blue-600 hover:bg-blue-50/40 flex flex-col items-center justify-center gap-1 text-slate-600 text-[11px] font-semibold cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleFileUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Right Column: Metadata, OCR Text Extraction, Conversion & Cloud Save */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5">
            {errorMessage && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
                {errorMessage}
              </div>
            )}
            {statusMessage && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
                {statusMessage}
              </div>
            )}

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="scan-title" className="block text-xs font-semibold text-slate-700">
                  Document Name
                </label>
                <input
                  id="scan-title"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">Category</span>
                <div className="flex flex-wrap gap-1.5">
                  {CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        category === cat
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Text Recognition (OCR) & Clipboard Copy */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Text Recognition (OCR)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void runOcrExtraction()}
                    disabled={isExtractingText}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <ScanText className="w-3.5 h-3.5" />
                    <span>{isExtractingText ? 'Recognizing...' : 'Extract Text'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!extractedText.trim()}
                    onClick={() => {
                      const text = extractedText.trim();
                      if (!text) return;
                      const markCopied = () => {
                        setCopiedText(true);
                        setStatusMessage('Recognized text copied to clipboard.');
                        setTimeout(() => setCopiedText(false), 2000);
                      };
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(text).then(markCopied).catch(() => {
                          const helper = document.createElement('textarea');
                          helper.value = text;
                          helper.style.position = 'fixed';
                          helper.style.opacity = '0';
                          document.body.appendChild(helper);
                          helper.select();
                          document.execCommand('copy');
                          document.body.removeChild(helper);
                          markCopied();
                        });
                      } else {
                        const helper = document.createElement('textarea');
                        helper.value = text;
                        helper.style.position = 'fixed';
                        helper.style.opacity = '0';
                        document.body.appendChild(helper);
                        helper.select();
                        document.execCommand('copy');
                        document.body.removeChild(helper);
                        markCopied();
                      }
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    {copiedText ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Text</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              <textarea
                rows={6}
                maxLength={BLUEPRINT_LIMITS.EXTRACTED_TEXT_MAX}
                value={extractedText}
                onChange={(e) => setExtractedText(e.target.value)}
                placeholder="Tap Extract Text to recognize text from your scanned image. You can edit, copy to clipboard, or export directly to Word (.docx)."
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {extractedText.trim() && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>
                    {extractedText.trim().split(/\s+/).length} words &middot;{' '}
                    {extractedText.length.toLocaleString()} characters
                  </span>
                  <span>Ready to copy or export</span>
                </div>
              )}
            </div>

            {/* Direct Convert & Download */}
            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  Convert &amp; Download Directly
                </span>
                {pages.length > 1 && (
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Combines {pages.length} pages into 1 document
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isExporting !== null}
                  onClick={() => void handleExport('pdf')}
                  className="min-h-[48px] px-2 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors"
                >
                  <FileDown className="w-4 h-4" />
                  <span>{isExporting === 'pdf' ? 'Building...' : 'PDF'}</span>
                </button>

                <button
                  type="button"
                  disabled={isExporting !== null || isExtractingText}
                  onClick={() => void handleExport('docx')}
                  className="min-h-[48px] px-2 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  <span>{isExporting === 'docx' ? 'Building...' : 'Word'}</span>
                </button>

                <button
                  type="button"
                  disabled={isExporting !== null}
                  onClick={() => void handleExport('jpg')}
                  className="min-h-[48px] px-2 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-900 text-xs font-semibold flex flex-col items-center justify-center gap-1 transition-colors"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>{isExporting === 'jpg' ? 'Saving...' : 'JPG'}</span>
                </button>
              </div>
            </div>

            {/* Save Format Selection & Personal Cloud Save */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="space-y-1.5">
                <label
                  htmlFor="cloud-export-format"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Save Format for Personal Cloud
                </label>
                <select
                  id="cloud-export-format"
                  value={defaultFormat}
                  onChange={(e) => setDefaultFormat(e.target.value as ExportFormat)}
                  className="w-full min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="pdf">PDF Document (.pdf)</option>
                  <option value="docx">Word Document (.docx)</option>
                  <option value="jpg">JPG Image (.jpg)</option>
                </select>
              </div>

              <button
                type="button"
                disabled={isSavingCloud}
                onClick={() => void handleSaveToCloud()}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-blue-700 bg-blue-50 hover:bg-blue-100 text-blue-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <CloudUpload className="w-4 h-4" />
                <span>
                  {isSavingCloud
                    ? 'Encrypting & Saving...'
                    : editingScanId
                      ? 'Update in Personal Cloud'
                      : 'Save to Personal Cloud'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recent Scans Section */}
      <section aria-labelledby="recent-scans-heading" className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h2 id="recent-scans-heading" className="text-base font-bold text-slate-900">
              Recent Scans
            </h2>
          </div>
          {displayedRecentScans.length > 0 && (
            <button
              type="button"
              onClick={onOpenCloudVault}
              className="min-h-[36px] px-2.5 text-xs font-semibold text-blue-700 hover:text-blue-800 flex items-center gap-1 whitespace-nowrap"
            >
              <span>View all</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {displayedRecentScans.length === 0 ? (
          <p className="text-xs text-slate-500">
            No saved scans yet. Documents you save to your personal cloud will appear here for one-tap access.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {displayedRecentScans.map((scan) => {
              const formatLabel =
                scan.defaultFormat === 'docx'
                  ? 'Word'
                  : scan.defaultFormat === 'jpg'
                    ? 'JPG'
                    : 'PDF';
              const updatedLabel = scan.updatedAt?.toMillis
                ? new Date(scan.updatedAt.toMillis()).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })
                : 'Just now';
              const isLoading = loadingRecentId === scan.id;

              return (
                <button
                  key={scan.id}
                  type="button"
                  disabled={isLoading}
                  onClick={() => void handleOpenRecentScan(scan)}
                  className="text-left p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 transition-colors flex items-center gap-3 min-h-[76px]"
                >
                  <div className="w-12 h-14 rounded-lg overflow-hidden bg-slate-200 border border-slate-200 shrink-0 flex items-center justify-center">
                    {scan.thumbnailData ? (
                      <img
                        src={scan.thumbnailData}
                        alt={scan.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {isLoading ? 'Loading scan...' : scan.title}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums truncate">
                      {scan.category} &middot; {formatLabel} &middot; {scan.pageCount}{' '}
                      {scan.pageCount === 1 ? 'page' : 'pages'} &middot; {updatedLabel}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <CameraScannerModal
        open={cameraOpen}
        existingPageCount={pages.length}
        onClose={() => setCameraOpen(false)}
        onCapture={(urls) => void ingestDataUrls(urls)}
      />
    </div>
  );
}
