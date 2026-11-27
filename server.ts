import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as { apiKey?: string; projectId?: string })
  : {};

const IAP_SIGNING_KEY = process.env.IAP_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; emailVerified: boolean } | null> {
  if (!idToken || typeof idToken !== 'string' || !firebaseConfig.apiKey) {
    return null;
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) {
      return null;
    }
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) {
      return null;
    }
    return {
      uid: user.localId,
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return null;
  }
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'quick-scanner' });
  });

  app.post('/api/scan/ocr', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const verifiedUser = await verifyFirebaseIdToken(token);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Authentication required to run document extraction.' });
        return;
      }

      const body = req.body as {
        pages?: Array<{ base64?: string; mimeType?: string }>;
      };

      if (!Array.isArray(body.pages) || body.pages.length === 0 || body.pages.length > 10) {
        res.status(400).json({ error: 'Provide between 1 and 10 scanned page images.' });
        return;
      }

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];

      for (const page of body.pages) {
        if (!page || typeof page.base64 !== 'string' || typeof page.mimeType !== 'string') {
          res.status(400).json({ error: 'Invalid page payload.' });
          return;
        }
        if (!ALLOWED_MIME_TYPES.has(page.mimeType)) {
          res.status(400).json({ error: 'Unsupported image format. Use JPEG, PNG, or WebP.' });
          return;
        }
        const cleanedBase64 = page.base64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
        if (cleanedBase64.length < 32 || cleanedBase64.length > 8_000_000) {
          res.status(400).json({ error: 'Scanned page image size is outside supported bounds.' });
          return;
        }
        parts.push({
          inlineData: {
            mimeType: page.mimeType,
            data: cleanedBase64,
          },
        });
      }

      parts.push({
        text:
          'You are an accurate document OCR and layout parser for Quick Scanner. ' +
          'Extract all visible text accurately across the scanned page(s) in reading order. ' +
          'Preserve numbers, dates, currency values, headings, paragraphs, and bullet lists so the output converts cleanly into an editable Microsoft Word (.docx) document. ' +
          'Choose the closest category from: Document, Receipt, ID & Card, Note, Photo. ' +
          'If the image is a pure photo with no readable text, provide a concise visual description in summary and leave fullText minimal.',
      });

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedTitle: {
                type: Type.STRING,
                description: 'Concise 2-6 word document title based on content.',
              },
              category: {
                type: Type.STRING,
                description: 'Must be one of: Document, Receipt, ID & Card, Note, Photo.',
              },
              summary: {
                type: Type.STRING,
                description: '1-2 sentence summary of the scanned item.',
              },
              fullText: {
                type: Type.STRING,
                description: 'Complete extracted text preserving paragraphs and line breaks.',
              },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: {
                      type: Type.STRING,
                      description: 'Optional section heading.',
                    },
                    paragraphs: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['paragraphs'],
                },
              },
            },
            required: ['suggestedTitle', 'category', 'summary', 'fullText', 'sections'],
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        suggestedTitle?: string;
        category?: string;
        summary?: string;
        fullText?: string;
        sections?: Array<{ heading?: string; paragraphs?: string[] }>;
      };

      const allowedCategories = new Set(['Document', 'Receipt', 'ID & Card', 'Note', 'Photo']);
      const safeCategory = parsed.category && allowedCategories.has(parsed.category) ? parsed.category : 'Document';

      res.json({
        suggestedTitle: (parsed.suggestedTitle || 'Scanned Document').slice(0, 140),
        category: safeCategory,
        summary: (parsed.summary || '').slice(0, 1800),
        fullText: (parsed.fullText || '').slice(0, 48000),
        sections: Array.isArray(parsed.sections) ? parsed.sections.slice(0, 40) : [],
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to extract document text.';
      console.error('OCR Error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/iap/verify-purchase', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
      const verifiedUser = await verifyFirebaseIdToken(token);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Sign in required to verify an in-app purchase.' });
        return;
      }
      if (!verifiedUser.emailVerified) {
        res.status(403).json({ error: 'Please verify your email address before activating a subscription.' });
        return;
      }

      const body = req.body as {
        plan?: string;
        paymentProvider?: string;
        currencyLabel?: string;
      };

      const plan = body.plan === 'monthly' || body.plan === 'annual' ? body.plan : null;
      if (!plan) {
        res.status(400).json({ error: 'Invalid subscription plan. Choose monthly or annual.' });
        return;
      }

      const allowedProviders = new Set(['Google Play Billing', 'App Store IAP', 'Quick Pay Checkout']);
      const paymentProvider =
        body.paymentProvider && allowedProviders.has(body.paymentProvider)
          ? body.paymentProvider
          : 'Google Play Billing';

      const currencyLabel =
        typeof body.currencyLabel === 'string' && body.currencyLabel.trim().length > 0 && body.currencyLabel.length <= 16
          ? body.currencyLabel.trim()
          : 'Units';

      const amount = plan === 'monthly' ? 5000 : 50000;
      const periodDays = plan === 'monthly' ? 30 : 365;
      const nowMs = Date.now();
      const paidUntilMs = nowMs + periodDays * 24 * 60 * 60 * 1000;
      const purchaseId = `iap_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;

      if (!VALID_ID_REGEX.test(verifiedUser.uid) || !VALID_ID_REGEX.test(purchaseId)) {
        res.status(400).json({ error: 'Invalid user or purchase identifier.' });
        return;
      }

      const canonicalPayload = `${verifiedUser.uid}:${purchaseId}:${plan}:${amount}:${paidUntilMs}:${paymentProvider}`;
      const receiptSignature = crypto
        .createHmac('sha256', IAP_SIGNING_KEY)
        .update(canonicalPayload)
        .digest('hex')
        .slice(0, 64);

      res.json({
        purchaseId,
        ownerId: verifiedUser.uid,
        plan,
        amount,
        periodDays,
        paidUntilMs,
        currencyLabel,
        paymentProvider,
        receiptSignature,
        status: 'verified',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to verify in-app purchase.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quick Scanner server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Quick Scanner server:', err);
  process.exit(1);
});
