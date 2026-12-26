// Load variables from backend/.env (MONGODB_URI, JWT_SECRET, GOOGLE_CLIENT_ID) into process.env
import 'dotenv/config';
// Import the Express framework to create our HTTP web server
import express from 'express';
// Import CORS middleware to allow cross-origin requests from our React frontend (port 5173)
import cors from 'cors';
// Limit how often one visitor can call the API
import { rateLimit } from 'express-rate-limit';
// Import node-fetch to make HTTP requests from Node.js to external APIs
import fetch from 'node-fetch';
// Import Mongoose to talk to MongoDB
import mongoose from 'mongoose';
// Import the Translation model (history of saved translations)
import Translation from './models/Translation.js';
// Import login / register / Google routes and the JWT guard
import authRoutes from './routes/auth.js';
import { requireAuth } from './middleware/auth.js';

// Initialize the Express application instance
const app = express();
// Use the port given by the host (Render) or fall back to 5000 locally
const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing in .env. Login and history will not work until it is set.');
}

// Middleware 1: Enable CORS so browsers permit port 5173 to talk to port 5000
// Set CORS_ORIGIN (comma separated) to allow only your own site
app.set('trust proxy', 1); // Render sits behind a proxy; needed to see each visitor's IP
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') || '*' }));
// Middleware 2: Automatically parse incoming request bodies containing raw JSON into req.body
app.use(express.json());

// Connect to MongoDB. If it fails, translation still works; only login/history will fail.
try {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('MongoDB connected');
} catch (err) {
  console.error('MongoDB connection failed:', err.message);
}

// Helper to decode HTML entities
function cleanTranslationText(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x2F;/g, '/');
}

/**
 * Option 1: Google Translate public endpoint
 */
async function translateViaGoogle(text, sourceCode, targetCode) {
  const sl = sourceCode || 'auto';
  const tl = targetCode || 'es';
  const clients = ['dict-chrome-ex', 'gtx'];

  for (const client of clients) {
    const url = `https://translate.googleapis.com/translate_a/single?client=${client}&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
          'Accept': 'application/json'
        }
      });

      clearTimeout(timer);

      if (!res.ok) continue;

      const data = await res.json();
      if (data && Array.isArray(data[0])) {
        const translated = cleanTranslationText(data[0].map(chunk => chunk[0]).join(''));
        const detectedLang = data[2] || (sourceCode === 'auto' ? 'en' : sourceCode);
        return { translated, detectedLang, provider: 'Google Neural' };
      }
    } catch {
      clearTimeout(timer);
    }
  }

  throw new Error('Google Translate engine unavailable');
}

/**
 * Option 2: LibreTranslate via Argos Open Tech
 */
async function translateViaLibre(text, sourceCode, targetCode) {
  const url = 'https://translate.argosopentech.com/translate';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        q: text,
        source: sourceCode === 'auto' ? 'auto' : sourceCode,
        target: targetCode,
        format: 'text'
      })
    });

    if (!res.ok) throw new Error(`LibreTranslate responded ${res.status}`);
    const data = await res.json();
    if (!data?.translatedText) throw new Error('LibreTranslate returned no translation');

    return {
      translated: cleanTranslationText(data.translatedText),
      detectedLang: sourceCode === 'auto' ? 'en' : sourceCode,
      provider: 'LibreTranslate'
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Option 3: Lingva Mirror Instance (fyralabs)
 */
async function translateViaLingva(text, sourceCode, targetCode) {
  const url = `https://lingva.fyralabs.com/api/v1/${encodeURIComponent(sourceCode)}/${encodeURIComponent(targetCode)}/${encodeURIComponent(text)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Lingva responded ${res.status}`);

    const data = await res.json();
    if (!data?.translation) throw new Error('Lingva returned no translation');

    return {
      translated: cleanTranslationText(data.translation),
      detectedLang: sourceCode === 'auto' ? 'en' : sourceCode,
      provider: 'Lingva'
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Option 4: MyMemory API (Last resort fallback)
 */
async function translateViaMyMemory(text, sourceCode, targetCode) {
  const sl = sourceCode === 'auto' ? 'en' : sourceCode;
  const tl = targetCode === 'zh-CN' ? 'zh' : targetCode;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${sl}|${tl}`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`MyMemory responded ${res.status}`);

  const data = await res.json();
  const rawTranslated = data?.responseData?.translatedText;
  if (!rawTranslated || rawTranslated.includes('MYMEMORY WARNING')) {
    throw new Error('MyMemory returned invalid translation or quota limit');
  }

  return {
    translated: cleanTranslationText(rawTranslated),
    detectedLang: sourceCode === 'auto' ? 'en' : sourceCode,
    provider: 'MyMemory'
  };
}

// Remember recent good translations
const translationCache = new Map();
const CACHE_LIMIT = 500;

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// Rate limits: slow down password guessing and translation abuse
const limit = (windowMs, max) =>
  rateLimit({ windowMs, limit: max, message: { error: 'Too many requests. Please wait and try again.' } });

// Account routes
app.use(['/api/auth/login', '/api/auth/register', '/api/auth/google'], limit(15 * 60 * 1000, 30));
app.use('/api/auth', authRoutes);
app.use('/api/translate', limit(60 * 1000, 90));

const MAX_TEXT = 2000; // same limit as the text box

// Translation route
app.post('/api/translate', async (req, res) => {
  const { text, sourceCode, targetCode } = req.body;

  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'Text input is required.' });
  }
  if (text.length > MAX_TEXT) {
    return res.status(400).json({ error: `Text must be ${MAX_TEXT} characters or fewer.` });
  }

  const cleanText = text.trim();
  const cacheKey = `${sourceCode || 'auto'}|${targetCode || 'es'}|${cleanText}`;
  if (translationCache.has(cacheKey)) {
    const cached = translationCache.get(cacheKey);
    return res.json(cached);
  }

  const remember = (resultObj) => {
    if (translationCache.size >= CACHE_LIMIT) {
      translationCache.delete(translationCache.keys().next().value);
    }
    translationCache.set(cacheKey, resultObj);
  };

  // Attempt 1: Google Translate
  try {
    const result = await translateViaGoogle(cleanText, sourceCode, targetCode);
    remember(result);
    return res.json(result);
  } catch (err) {
    console.warn('Google failed:', err.message);
  }

  // Attempt 2: LibreTranslate
  try {
    const result = await translateViaLibre(cleanText, sourceCode, targetCode);
    console.log('Translated via LibreTranslate');
    remember(result);
    return res.json(result);
  } catch (err) {
    console.warn('LibreTranslate failed:', err.message);
  }

  // Attempt 3: Lingva Mirror
  try {
    const result = await translateViaLingva(cleanText, sourceCode, targetCode);
    console.log('Translated via Lingva');
    remember(result);
    return res.json(result);
  } catch (err) {
    console.warn('Lingva failed:', err.message);
  }

  // Attempt 4: MyMemory (Last Resort)
  try {
    const result = await translateViaMyMemory(cleanText, sourceCode, targetCode);
    console.log('Translated via MyMemory (last resort)');
    remember(result);
    return res.json(result);
  } catch (err) {
    console.error('All providers failed:', err.message);
    return res.status(500).json({ error: 'Translation failed on all providers.' });
  }
});

// ---------- History routes (MongoDB) ----------

app.post('/api/history', requireAuth, async (req, res) => {
  try {
    const { sourceText, translatedText, sourceCode, targetCode } = req.body;
    if (String(sourceText || '').length > MAX_TEXT || String(translatedText || '').length > MAX_TEXT * 4) {
      return res.status(400).json({ error: 'Translation is too long to save.' });
    }
    const saved = await Translation.create({
      user: req.userId,
      sourceText,
      translatedText,
      sourceCode,
      targetCode,
    });
    res.status(201).json(saved);
  } catch (err) {
    res.status(400).json({ error: 'Could not save translation.' });
  }
});

app.get('/api/history', requireAuth, async (req, res) => {
  try {
    const items = await Translation.find({ user: req.userId }).sort({ createdAt: -1 }).limit(100);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: 'Could not load history.' });
  }
});

app.delete('/api/history', requireAuth, async (req, res) => {
  try {
    await Translation.deleteMany({ user: req.userId });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Could not clear history.' });
  }
});

app.delete('/api/history/:id', requireAuth, async (req, res) => {
  try {
    await Translation.findOneAndDelete({ _id: req.params.id, user: req.userId });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: 'Could not delete translation.' });
  }
});

// Start listening for incoming network requests
app.listen(PORT, () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
});