import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from 'docx';
import { jsPDF } from 'jspdf';
import type { OcrSection, WorkingScanPage } from '../types/scanner';

function sanitizeFilename(title: string): string {
  const clean = title
    .trim()
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return clean || 'Quick_Scan_Document';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportScanToPdf(
  title: string,
  pages: Array<{ processedDataUrl: string; width: number; height: number }>
): Promise<void> {
  if (pages.length === 0) {
    throw new Error('Add at least one scanned page before exporting to PDF.');
  }

  const first = pages[0];
  const isFirstLandscape = first.width > first.height;
  const pdf = new jsPDF({
    orientation: isFirstLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  pages.forEach((page, index) => {
    const isLandscape = page.width > page.height;
    if (index > 0) {
      pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
    }

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const availW = pageWidth - margin * 2;
    const availH = pageHeight - margin * 2;

    const ratio = Math.min(availW / page.width, availH / page.height);
    const drawW = page.width * ratio;
    const drawH = page.height * ratio;
    const x = (pageWidth - drawW) / 2;
    const y = (pageHeight - drawH) / 2;

    pdf.addImage(page.processedDataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
  });

  pdf.save(`${sanitizeFilename(title)}.pdf`);
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array<ArrayBuffer> {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function exportScanToWord(options: {
  title: string;
  summary: string;
  extractedText: string;
  sections?: OcrSection[];
  pages: Array<Pick<WorkingScanPage, 'processedDataUrl' | 'width' | 'height'>>;
}): Promise<void> {
  const children: Paragraph[] = [
    new Paragraph({
      text: options.title || 'Scanned Document',
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 200 },
    }),
  ];

  if (options.summary.trim()) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: options.summary.trim(),
            italics: true,
            color: '475569',
            size: 22,
          }),
        ],
        spacing: { after: 240 },
      })
    );
  }

  if (options.sections && options.sections.length > 0 && options.extractedText.trim()) {
    for (const section of options.sections) {
      if (section.heading?.trim()) {
        children.push(
          new Paragraph({
            text: section.heading.trim(),
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 100 },
          })
        );
      }
      for (const para of section.paragraphs || []) {
        if (para.trim()) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: para.trim(), size: 22 })],
              spacing: { after: 120 },
            })
          );
        }
      }
    }
  } else if (options.extractedText.trim()) {
    const lines = options.extractedText.split(/\r?\n/);
    for (const line of lines) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: line, size: 22 })],
          spacing: { after: 100 },
        })
      );
    }
  } else {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: 'Scanned image document attached below. Run Text Extraction (OCR) before exporting for editable paragraphs.',
            color: '64748B',
            size: 20,
          }),
        ],
        spacing: { after: 200 },
      })
    );
  }

  // Embed scanned page previews at the end of the Word document
  for (let i = 0; i < options.pages.length; i++) {
    const page = options.pages[i];
    const maxDocWidth = 520;
    const scale = Math.min(1, maxDocWidth / Math.max(1, page.width));
    const targetW = Math.round(page.width * scale);
    const targetH = Math.round(page.height * scale);

    children.push(
      new Paragraph({
        text: `Scanned Page ${i + 1}`,
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 280, after: 120 },
      })
    );
    children.push(
      new Paragraph({
        children: [
          new ImageRun({
            data: dataUrlToUint8Array(page.processedDataUrl),
            transformation: { width: targetW, height: targetH },
            type: 'jpg',
          }),
        ],
        spacing: { after: 200 },
      })
    );
  }

  const doc = new Document({
    sections: [{ children }],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFilename(options.title)}.docx`);
}

export function exportScanToJpg(
  title: string,
  pages: Array<{ processedDataUrl: string }>
): void {
  if (pages.length === 0) {
    throw new Error('Add at least one scanned page before exporting to JPG.');
  }
  const baseName = sanitizeFilename(title);
  pages.forEach((page, idx) => {
    const bytes = dataUrlToUint8Array(page.processedDataUrl);
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    const suffix = pages.length > 1 ? `_page_${idx + 1}` : '';
    triggerDownload(blob, `${baseName}${suffix}.jpg`);
  });
}
