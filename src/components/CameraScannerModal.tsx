import { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { fileToDataUrl } from '../lib/imageProcessing';

interface CameraScannerModalProps {
  open: boolean;
  existingPageCount?: number;
  onClose: () => void;
  onCapture: (dataUrls: string[]) => void;
}

export function CameraScannerModal({
  open,
  existingPageCount = 0,
  onClose,
  onCapture,
}: CameraScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturedBatch, setCapturedBatch] = useState<string[]>([]);

  useEffect(() => {
    if (!open) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCapturedBatch([]);
      setCameraReady(false);
      return;
    }

    let cancelled = false;
    async function startCamera() {
      setCameraError(null);
      setCameraReady(false);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access is not available in this browser. Add photos sequentially below.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            'Camera permission was denied or no camera device was detected. Add photos sequentially from your device below.'
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, facingMode]);

  if (!open) return null;

  function handleSnap() {
    const video = videoRef.current;
    if (!video || !cameraReady) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedBatch((prev) => [...prev, dataUrl]);
  }

  async function handleFileAdd(files: FileList | null) {
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    for (const file of Array.from(files).slice(0, 15)) {
      if (file.type.startsWith('image/')) {
        urls.push(await fileToDataUrl(file));
      }
    }
    if (urls.length > 0) {
      setCapturedBatch((prev) => [...prev, ...urls]);
    }
  }

  function handleRemoveCaptured(index: number) {
    setCapturedBatch((prev) => prev.filter((_, idx) => idx !== index));
  }

  function handleFinishBatch() {
    if (capturedBatch.length > 0) {
      onCapture(capturedBatch);
    }
    onClose();
  }

  return (
    <div className="fixed inset-0 h-dvh z-50 bg-slate-950 text-white flex flex-col">
      <div className="pt-safe px-safe border-b border-slate-800 shrink-0">
        <div className="flex items-center justify-between px-4 h-14">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-800"
          aria-label="Close camera"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold">Sequential Page Capture</p>
          <p className="text-[11px] text-slate-400 tabular-nums">
            {capturedBatch.length > 0
              ? `${capturedBatch.length} new ${capturedBatch.length === 1 ? 'page' : 'pages'} queued`
              : existingPageCount > 0
                ? `${existingPageCount} ${existingPageCount === 1 ? 'page' : 'pages'} already in document`
                : 'Snap or upload pages one after another'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-800"
          aria-label="Switch camera"
        >
          <RefreshCw className="w-5 h-5" />
        </button>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {!cameraError ? (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-contain"
            />
            {/* Document alignment frame guide */}
            <div className="pointer-events-none absolute inset-6 sm:inset-12 border-2 border-white/40 rounded-2xl">
              <div className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-blue-400 rounded-tl-xl" />
              <div className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-blue-400 rounded-tr-xl" />
              <div className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-blue-400 rounded-bl-xl" />
              <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-blue-400 rounded-br-xl" />
            </div>
          </>
        ) : (
          <div className="max-w-sm p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-slate-800 mx-auto flex items-center justify-center text-slate-300">
              <Camera className="w-7 h-7" />
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">{cameraError}</p>
            <label className="inline-flex min-h-[44px] px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl cursor-pointer items-center gap-2">
              <Upload className="w-4 h-4" />
              <span>Add Page Photo(s)</span>
              <input
                type="file"
                accept="image/*"
                multiple
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleFileAdd(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        )}
      </div>

      {/* Sequential Captured Pages Preview Strip */}
      {capturedBatch.length > 0 && (
        <div className="px-4 py-2.5 bg-slate-900/95 border-t border-slate-800 flex items-center gap-2.5 overflow-x-auto shrink-0">
          {capturedBatch.map((url, idx) => (
            <div key={idx} className="relative shrink-0">
              <div className="w-12 h-16 rounded-lg overflow-hidden border border-slate-700 bg-slate-800">
                <img
                  src={url}
                  alt={`Captured page ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="absolute bottom-1 left-1 px-1 rounded bg-black/75 text-[10px] font-semibold tabular-nums">
                {existingPageCount + idx + 1}
              </span>
              <button
                type="button"
                onClick={() => handleRemoveCaptured(idx)}
                aria-label={`Remove captured page ${idx + 1}`}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="px-safe-6 pt-4 pb-safe-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <label className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap">
          <Upload className="w-4 h-4" />
          <span>Add Photo</span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFileAdd(e.target.files);
              e.target.value = '';
            }}
          />
        </label>

        <button
          type="button"
          onClick={handleSnap}
          disabled={!cameraReady}
          aria-label="Capture document page"
          className="w-16 h-16 rounded-full border-4 border-white bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-40 transition-transform flex items-center justify-center"
        >
          <div className="w-12 h-12 rounded-full bg-white" />
        </button>

        <button
          type="button"
          onClick={handleFinishBatch}
          disabled={capturedBatch.length === 0}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-xs font-semibold whitespace-nowrap flex items-center gap-1.5"
        >
          <Check className="w-4 h-4" />
          <span>
            {capturedBatch.length > 0
              ? `Add ${capturedBatch.length} ${capturedBatch.length === 1 ? 'Page' : 'Pages'}`
              : 'Done'}
          </span>
        </button>
      </div>
    </div>
  );
}
