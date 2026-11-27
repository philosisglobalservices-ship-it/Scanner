import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload, X } from 'lucide-react';
import { fileToDataUrl } from '../lib/imageProcessing';

interface CameraScannerModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (dataUrls: string[]) => void;
}

export function CameraScannerModal({ open, onClose, onCapture }: CameraScannerModalProps) {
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
        setCameraError('Camera access is not available in this browser. Upload a photo instead.');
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
            'Camera permission was denied or no camera device was detected. You can upload images directly below.'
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

  async function handleFileFallback(files: FileList | null) {
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    for (const file of Array.from(files).slice(0, 10)) {
      if (file.type.startsWith('image/')) {
        urls.push(await fileToDataUrl(file));
      }
    }
    if (urls.length > 0) {
      onCapture(urls);
      onClose();
    }
  }

  function handleFinishBatch() {
    if (capturedBatch.length > 0) {
      onCapture(capturedBatch);
    }
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col">
      <div className="flex items-center justify-between px-4 h-14 border-b border-slate-800 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-800"
          aria-label="Close camera"
        >
          <X className="w-5 h-5" />
        </button>
        <span className="text-sm font-semibold">
          Document Camera {capturedBatch.length > 0 ? `(${capturedBatch.length} captured)` : ''}
        </span>
        <button
          type="button"
          onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-800"
          aria-label="Switch camera"
        >
          <RefreshCw className="w-5 h-5" />
        </button>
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
              <span>Choose Photo from Device</span>
              <input
                type="file"
                accept="image/*"
                multiple
                capture="environment"
                className="hidden"
                onChange={(e) => void handleFileFallback(e.target.files)}
              />
            </label>
          </div>
        )}
      </div>

      <div className="px-6 py-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-4 pb-safe shrink-0">
        <label className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap">
          <Upload className="w-4 h-4" />
          <span>Gallery</span>
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleFileFallback(e.target.files)}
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
          className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-xs font-semibold whitespace-nowrap"
        >
          {capturedBatch.length > 0 ? `Use (${capturedBatch.length})` : 'Done'}
        </button>
      </div>
    </div>
  );
}
