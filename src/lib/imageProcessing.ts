import { BLUEPRINT_LIMITS, type CropRect, type FilterMode } from '../types/scanner';

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export async function urlToDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Could not load sample document image.');
  }
  const blob = await response.blob();
  return fileToDataUrl(new File([blob], 'sample.jpg', { type: blob.type || 'image/jpeg' }));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode image.'));
    img.src = src;
  });
}

export async function processScanImage(
  sourceDataUrl: string,
  options: {
    filterMode: FilterMode;
    brightness: number; // -40 to 40
    contrast: number; // -40 to 60
    rotation: number; // 0, 90, 180, 270
    crop?: CropRect;
    maxDimension?: number;
  }
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(sourceDataUrl);
  const maxDim = options.maxDimension ?? 1440;

  const isQuarterTurn = options.rotation === 90 || options.rotation === 270;
  const rawW = img.naturalWidth || img.width;
  const rawH = img.naturalHeight || img.height;

  const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
  const scaledW = Math.max(1, Math.round(rawW * scale));
  const scaledH = Math.max(1, Math.round(rawH * scale));

  const rotatedW = isQuarterTurn ? scaledH : scaledW;
  const rotatedH = isQuarterTurn ? scaledW : scaledH;

  const rotatedCanvas = document.createElement('canvas');
  rotatedCanvas.width = rotatedW;
  rotatedCanvas.height = rotatedH;

  const rCtx = rotatedCanvas.getContext('2d');
  if (!rCtx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  rCtx.save();
  rCtx.translate(rotatedW / 2, rotatedH / 2);
  rCtx.rotate((options.rotation * Math.PI) / 180);
  rCtx.drawImage(img, -scaledW / 2, -scaledH / 2, scaledW, scaledH);
  rCtx.restore();

  const crop = options.crop;
  const sx = crop ? Math.max(0, Math.min(rotatedW - 2, Math.round(crop.x * rotatedW))) : 0;
  const sy = crop ? Math.max(0, Math.min(rotatedH - 2, Math.round(crop.y * rotatedH))) : 0;
  const outW = crop
    ? Math.max(2, Math.min(rotatedW - sx, Math.round(crop.width * rotatedW)))
    : rotatedW;
  const outH = crop
    ? Math.max(2, Math.min(rotatedH - sy, Math.round(crop.height * rotatedH)))
    : rotatedH;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.drawImage(rotatedCanvas, sx, sy, outW, outH, 0, 0, outW, outH);

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;

  const brightnessOffset = options.brightness * 2.2;
  const contrastFactor =
    (259 * (options.contrast * 1.8 + 255)) / (255 * (259 - options.contrast * 1.8));

  const mode = options.filterMode;

  if (mode !== 'original' || options.brightness !== 0 || options.contrast !== 0) {
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      if (mode === 'document') {
        // Boost bright paper tones and crisp dark ink
        r = (r - 128) * 1.24 + 138;
        g = (g - 128) * 1.24 + 138;
        b = (b - 128) * 1.24 + 138;
      } else if (mode === 'grayscale') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum;
        g = lum;
        b = lum;
      } else if (mode === 'high_contrast') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const boosted = (lum - 128) * 1.85 + 140;
        const snapped = boosted > 195 ? 255 : boosted < 68 ? 14 : boosted;
        r = snapped;
        g = snapped;
        b = snapped;
      }

      if (options.brightness !== 0) {
        r += brightnessOffset;
        g += brightnessOffset;
        b += brightnessOffset;
      }

      if (options.contrast !== 0) {
        r = contrastFactor * (r - 128) + 128;
        g = contrastFactor * (g - 128) + 128;
        b = contrastFactor * (b - 128) + 128;
      }

      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
    }
    ctx.putImageData(imageData, 0, 0);
  }

  // Compress within Firestore page document ceiling (<= 650,000 chars)
  let quality = 0.82;
  let result = canvas.toDataURL('image/jpeg', quality);
  while (result.length > BLUEPRINT_LIMITS.PAGE_IMAGE_MAX && quality > 0.32) {
    quality -= 0.1;
    result = canvas.toDataURL('image/jpeg', quality);
  }

  if (result.length > BLUEPRINT_LIMITS.PAGE_IMAGE_MAX) {
    // Downscale further if still exceeding Firestore doc limit
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = Math.round(outW * 0.7);
    smallCanvas.height = Math.round(outH * 0.7);
    const sCtx = smallCanvas.getContext('2d');
    if (sCtx) {
      sCtx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
      result = smallCanvas.toDataURL('image/jpeg', 0.68);
      return {
        dataUrl: result,
        width: smallCanvas.width,
        height: smallCanvas.height,
      };
    }
  }

  return { dataUrl: result, width: outW, height: outH };
}

export async function createThumbnailDataUrl(sourceDataUrl: string): Promise<string> {
  const img = await loadImage(sourceDataUrl);
  const maxW = 360;
  const scale = Math.min(1, maxW / (img.naturalWidth || img.width));
  const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, w, h);

  let thumb = canvas.toDataURL('image/jpeg', 0.65);
  if (thumb.length > BLUEPRINT_LIMITS.THUMBNAIL_MAX) {
    thumb = canvas.toDataURL('image/jpeg', 0.45);
  }
  return thumb.slice(0, BLUEPRINT_LIMITS.THUMBNAIL_MAX);
}
