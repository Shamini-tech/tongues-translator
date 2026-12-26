import { API_URL } from "./api";

// Utility function to clean up HTML entities and clean text
export function decodeHtmlEntities(str) {
  if (!str) return "";
  try {
    const doc = new DOMParser().parseFromString(str, "text/html");
    return doc.documentElement.textContent || str;
  } catch {
    return str
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&#x2F;/g, "/");
  }
}

// Client-side Direct Google Neural Fetch
async function translateViaGoogleDirect(text, sourceCode, targetCode) {
  const sl = sourceCode || "auto";
  const tl = targetCode || "es";

  // Try dict-chrome-ex first, then gtx
  const clients = ["dict-chrome-ex", "gtx"];

  for (const client of clients) {
    const url = `https://translate.googleapis.com/translate_a/single?client=${client}&sl=${encodeURIComponent(
      sl
    )}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: "application/json",
        },
      });

      clearTimeout(timeoutId);

      if (!response.ok) continue;

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("json") && !contentType.includes("javascript")) {
        // If Google returned HTML challenge/rate-limit, skip to next
        continue;
      }

      const data = await response.json();

      if (data && Array.isArray(data[0])) {
        const translated = data[0].map((chunk) => chunk[0]).join("");
        const detectedLang = data[2] || (sourceCode === "auto" ? "en" : sourceCode);
        return {
          translated: decodeHtmlEntities(translated),
          detectedLang,
          provider: "Google Neural",
        };
      }
    } catch {
      clearTimeout(timeoutId);
      // Try next client
    }
  }

  throw new Error("Google direct translation unavailable");
}

// Client-side MyMemory Fallback
async function translateViaMyMemory(text, sourceCode, targetCode) {
  const sl = sourceCode === "auto" ? "en" : sourceCode;
  const tl = targetCode === "zh-CN" ? "zh" : targetCode;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    text
  )}&langpair=${sl}|${tl}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!response.ok) throw new Error(`MyMemory status ${response.status}`);
    const data = await response.json();

    if (data && data.responseData && data.responseData.translatedText) {
      let result = data.responseData.translatedText;
      // Check if result is a quota error message from MyMemory
      if (result.includes("MYMEMORY WARNING")) {
        throw new Error("MyMemory quota reached");
      }
      return {
        translated: decodeHtmlEntities(result),
        detectedLang: sourceCode === "auto" ? "en" : sourceCode,
        provider: "MyMemory",
      };
    }
    throw new Error("MyMemory translation empty");
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Universal Translate Function
 * Priority 1: Backend Server (/api/translate)
 * Priority 2: Direct Google Neural Endpoint
 * Priority 3: MyMemory API Fallback
 */
export async function executeTranslation(text, sourceCode, targetCode) {
  if (!text || !text.trim()) {
    return { translated: "", detectedLang: sourceCode, provider: "none" };
  }

  const cleanText = text.trim();

  // 1. Try Backend API
  try {
    const backendUrl = `${API_URL}/api/translate`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const response = await fetch(backendUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: cleanText,
        sourceCode: sourceCode || "auto",
        targetCode: targetCode || "es",
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      if (data.translated) {
        return {
          translated: decodeHtmlEntities(data.translated),
          detectedLang: data.detectedLang || (sourceCode === "auto" ? "en" : sourceCode),
          provider: data.provider || "Deep Engine",
        };
      }
    }
  } catch {
    // Backend offline or error, proceed to direct client fallback
  }

  // 2. Direct Google Neural API
  try {
    const result = await translateViaGoogleDirect(cleanText, sourceCode, targetCode);
    if (result && result.translated) {
      return result;
    }
  } catch {
    // Fallback to next provider
  }

  // 3. MyMemory Fallback
  try {
    const result = await translateViaMyMemory(cleanText, sourceCode, targetCode);
    if (result && result.translated) {
      return result;
    }
  } catch (err) {
    console.error("All translation providers failed:", err);
    throw new Error("Translation failed. Please check your internet connection and try again.");
  }

  throw new Error("Unable to translate at this moment.");
}
