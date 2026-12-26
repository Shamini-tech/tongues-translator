import React, { useState, useEffect, useRef } from "react";
import AuthPage from "./AuthPage";
import { LANGUAGES, QUICK_LANGUAGES, EXAMPLE_PHRASES, getLanguageByCode } from "./languages";
import { executeTranslation } from "./services/translator";
import { speakText, createSpeechRecognizer } from "./services/speech";
import { apiFetch } from "./services/api";
import { fromServer, downloadCsv } from "./services/savedStore";
import "./App.css";

export default function App() {
  // Authentication & User State: restore the last session so a refresh keeps you signed in
  const [user, setUser] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("tongues_user"));
      if (stored?.isGuest || (stored && localStorage.getItem("tongues_token"))) return stored;
    } catch (e) {
      console.warn("Could not restore session", e);
    }
    return null;
  });
  // Signed-in accounts keep saved translations in the database; guests keep them in this browser
  const isCloud = Boolean(user && !user.isGuest);

  // Controls whether the auth page is shown
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Translation State
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("es");
  const [detectedLangCode, setDetectedLangCode] = useState("");
  const [inputText, setInputText] = useState("");
  const [translatedText, setTranslatedText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [translationEngine, setTranslationEngine] = useState("Google Neural");

  // Interaction States
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeakingSource, setIsSpeakingSource] = useState(false);
  const [isSpeakingTarget, setIsSpeakingTarget] = useState(false);
  const [speechError, setSpeechError] = useState("");

  // Saved / History items
  const [localItems, setLocalItems] = useState(() => {
    try {
      const stored = localStorage.getItem("tongues_saved");
      if (stored) return JSON.parse(stored);
    } catch (e) {
      console.warn("Could not read saved items", e);
    }
    return [
      {
        id: 1,
        sourceCode: "en",
        targetCode: "es",
        sourceLabel: "English",
        targetLabel: "Spanish",
        original: "Hello! How are you doing today?",
        translated: "¡Hola! ¿Cómo estás hoy?",
        date: new Date().toLocaleDateString(),
      },
      {
        id: 2,
        sourceCode: "en",
        targetCode: "fr",
        sourceLabel: "English",
        targetLabel: "French",
        original: "Where is the nearest train station?",
        translated: "Où se trouve la gare la plus proche ?",
        date: new Date().toLocaleDateString(),
      },
    ];
  });

  const [cloudItems, setCloudItems] = useState([]);
  const [syncError, setSyncError] = useState("");
  const savingRef = useRef(false);
  const savedItems = isCloud ? cloudItems : localItems;

  const [activeTab, setActiveTab] = useState("saved"); // 'saved' or 'examples'
  const recognitionRef = useRef(null);

  // Save items to localStorage whenever updated
  useEffect(() => {
    try {
      localStorage.setItem("tongues_saved", JSON.stringify(localItems));
    } catch (e) {
      console.warn("Could not persist saved items", e);
    }
  }, [localItems]);

  const signOut = () => {
    localStorage.removeItem("tongues_token");
    localStorage.removeItem("tongues_user");
    setCloudItems([]);
    setSyncError("");
    setUser(null);
  };

  // An expired token sends the user back to the login page
  const handleSyncError = (err) => {
    if (err.status === 401) signOut();
    else setSyncError(err.message);
  };

  // Load this account's saved translations after sign in
  useEffect(() => {
    if (!isCloud) return;
    let cancelled = false;
    apiFetch("/api/history")
      .then((docs) => {
        if (!cancelled) setCloudItems(docs.map(fromServer));
      })
      .catch((err) => {
        if (!cancelled) handleSyncError(err);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCloud, user?.id]);

  // Main Translation Trigger with Debounce
  useEffect(() => {
    if (!inputText.trim()) {
      setTranslatedText("");
      setDetectedLangCode("");
      setIsLoading(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const result = await executeTranslation(inputText, sourceLang, targetLang);
        setTranslatedText(result.translated);
        if (result.detectedLang) {
          setDetectedLangCode(result.detectedLang);
        }
        if (result.provider) {
          setTranslationEngine(result.provider);
        }
      } catch (err) {
        console.error("Translation trigger error:", err);
      } finally {
        setIsLoading(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [inputText, sourceLang, targetLang]);

  // Handle Language Swap (⇄)
  const handleSwap = () => {
    const effectiveSource = sourceLang === "auto" ? (detectedLangCode || "en") : sourceLang;
    const newSource = targetLang;
    const newTarget = effectiveSource;

    setSourceLang(newSource);
    setTargetLang(newTarget);
    setInputText(translatedText);
    setTranslatedText(inputText);
  };

  // Handle Speech-to-Text (Voice Recording)
  const toggleSpeechRecognition = () => {
    setSpeechError("");
    if (isListening) {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    const effectiveLang = sourceLang === "auto" ? "en-US" : getLanguageByCode(sourceLang).speech;
    const recognizer = createSpeechRecognizer(
      effectiveLang,
      (transcript) => {
        setInputText(transcript);
      },
      () => {
        setIsListening(false);
      },
      (err) => {
        setIsListening(false);
        if (err === "not-allowed") {
          setSpeechError("Microphone permission was denied. Please allow microphone access.");
        } else {
          setSpeechError("Could not capture speech. Please try speaking again.");
        }
        setTimeout(() => setSpeechError(""), 5000);
      }
    );

    if (!recognizer) {
      setSpeechError("Speech recognition is not supported in this browser.");
      setTimeout(() => setSpeechError(""), 5000);
      return;
    }

    recognitionRef.current = recognizer;
    try {
      recognizer.start();
      setIsListening(true);
    } catch (e) {
      console.warn("Failed to start speech recognizer:", e);
      setIsListening(false);
    }
  };

  // Handle Audio Pronunciation (Text-to-Speech)
  const handleSpeak = (text, langCode, isSource = false) => {
    if (!text) return;
    const speechCode = getLanguageByCode(langCode).speech || "en-US";
    if (isSource) setIsSpeakingSource(true);
    else setIsSpeakingTarget(true);

    speakText(
      text,
      speechCode,
      () => {},
      () => {
        if (isSource) setIsSpeakingSource(false);
        else setIsSpeakingTarget(false);
      },
      () => {
        if (isSource) setIsSpeakingSource(false);
        else setIsSpeakingTarget(false);
      }
    );
  };

  // Handle Copy with Toast Feedback
  const handleCopy = (text) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopyFeedback(true);
    setTimeout(() => setCopyFeedback(false), 2000);
  };

  // Handle Save Translation to Favorites
  const handleSaveTranslation = async () => {
    if (!inputText.trim() || !translatedText.trim()) return;

    const sourceInfo = getLanguageByCode(sourceLang === "auto" ? detectedLangCode || "en" : sourceLang);
    const targetInfo = getLanguageByCode(targetLang);

    const exists = savedItems.some(
      (item) => item.original === inputText.trim() && item.translated === translatedText.trim()
    );

    if (exists) return;

    const newItem = {
      id: Date.now(),
      sourceCode: sourceInfo.code,
      targetCode: targetInfo.code,
      sourceLabel: sourceInfo.name,
      targetLabel: targetInfo.name,
      original: inputText.trim(),
      translated: translatedText.trim(),
      date: new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    };

    if (!isCloud) {
      setLocalItems([newItem, ...localItems]);
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    setSyncError("");
    try {
      const doc = await apiFetch("/api/history", {
        method: "POST",
        body: {
          sourceText: newItem.original,
          translatedText: newItem.translated,
          sourceCode: newItem.sourceCode,
          targetCode: newItem.targetCode,
        },
      });
      setCloudItems((items) => [fromServer(doc), ...items]);
    } catch (err) {
      handleSyncError(err);
    } finally {
      savingRef.current = false;
    }
  };

  // Handle Delete Single Saved Translation
  const handleDeleteSaved = async (id) => {
    if (!isCloud) {
      setLocalItems(localItems.filter((item) => item.id !== id));
      return;
    }
    setSyncError("");
    try {
      await apiFetch(`/api/history/${id}`, { method: "DELETE" });
      setCloudItems((items) => items.filter((item) => item.id !== id));
    } catch (err) {
      handleSyncError(err);
    }
  };

  // Handle Clear All Saved Translations
  const handleClearAllSaved = async () => {
    if (!window.confirm("Are you sure you want to clear all saved translations?")) return;
    if (!isCloud) {
      setLocalItems([]);
      return;
    }
    setSyncError("");
    try {
      await apiFetch("/api/history", { method: "DELETE" });
      setCloudItems([]);
    } catch (err) {
      handleSyncError(err);
    }
  };

  // Load Saved Item back into editor
  const handleLoadSaved = (item) => {
    setSourceLang(item.sourceCode || "auto");
    setTargetLang(item.targetCode || "es");
    setInputText(item.original);
    setTranslatedText(item.translated);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // If not logged in, show AuthPage first
  if (!user) {
    return (
      <AuthPage
        onAuthSuccess={(userData) => {
          setUser(userData);
        }}
      />
    );
  }

  const detectedLanguageName = detectedLangCode ? getLanguageByCode(detectedLangCode).name : "";

  return (
    <div className="translator-wrapper">
      <div className="translator-container">
        {/* Top Navigation Bar */}
        <header className="app-header">
          <div className="brand-section">
            <div className="app-logo">
              <span>谷</span>
            </div>
            <div>
              <div className="title-row">
                <h1 className="app-title">Tongues</h1>
                <span className="version-pill">Neural 2.0</span>
              </div>
              <p className="header-tagline">
                Natural, precise translations across 40+ global languages.
              </p>
            </div>
          </div>

          <div className="user-action-section">
            {user ? (
              <div className="user-profile-badge">
                <div className="user-avatar">
                  {user.name ? user.name.charAt(0).toUpperCase() : "U"}
                </div>
                <div className="user-info-text">
                  <span className="user-name">{user.name || "Guest User"}</span>
                  <span className="user-role">{user.email || "Active Session"}</span>
                </div>
                <button
                  onClick={signOut}
                  className="auth-header-btn"
                  title="Sign out or switch user"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="sign-in-btn"
              >
                Sign In / Sign Up
              </button>
            )}
          </div>
        </header>

        {/* Engine Banner & Speech Alert */}
        {speechError && (
          <div className="alert-banner error">
            <span>⚠️ {speechError}</span>
            <button onClick={() => setSpeechError("")} className="alert-close">✕</button>
          </div>
        )}

        {syncError && (
          <div className="alert-banner error">
            <span>⚠️ {syncError}</span>
            <button onClick={() => setSyncError("")} className="alert-close">✕</button>
          </div>
        )}

        {/* Language Selection & Action Bar */}
        <div className="language-selector-bar">
          <div className="select-container">
            <label className="select-label">From</label>
            <select
              className="lang-dropdown"
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              aria-label="Source Language"
            >
              {LANGUAGES.map((lang) => (
                <option key={`src-${lang.code}`} value={lang.code}>
                  {lang.flag} {lang.name} {lang.native !== lang.name ? `(${lang.native})` : ""}
                </option>
              ))}
            </select>
          </div>

          <button
            className="swap-circle-btn"
            onClick={handleSwap}
            title="Swap source and target languages"
            aria-label="Swap languages"
          >
            ⇄
          </button>

          <div className="select-container">
            <label className="select-label">To</label>
            <select
              className="lang-dropdown"
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              aria-label="Target Language"
            >
              {LANGUAGES.filter((l) => l.code !== "auto").map((lang) => (
                <option key={`tgt-${lang.code}`} value={lang.code}>
                  {lang.flag} {lang.name} {lang.native !== lang.name ? `(${lang.native})` : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quick Language Selection Chips */}
        <div className="quick-languages-section">
          <span className="quick-title">Popular targets:</span>
          <div className="quick-pills">
            {QUICK_LANGUAGES.map((lang) => (
              <button
                key={lang.code}
                className={`pill-btn ${targetLang === lang.code ? "active" : ""}`}
                onClick={() => setTargetLang(lang.code)}
                title={`Translate to ${lang.label}`}
              >
                <span className="pill-flag">{lang.flag}</span>
                <span>{lang.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Dual Translation Workspace Cards */}
        <main className="cards-grid">
          {/* Source Input Card */}
          <div className={`translation-card source-card ${isListening ? "listening" : ""}`}>
            <div className="card-header">
              <div className="card-lang-indicator">
                <span className="lang-name">
                  {sourceLang === "auto" ? "Auto Detect" : getLanguageByCode(sourceLang).name}
                </span>
                {sourceLang === "auto" && detectedLanguageName && (
                  <span className="detected-badge">
                    ✨ Detected: {detectedLanguageName}
                  </span>
                )}
              </div>
              {isListening && (
                <div className="listening-badge">
                  <span className="pulse-dot" /> Listening...
                </div>
              )}
            </div>

            <textarea
              className="translation-textarea"
              placeholder="Type English or any text here, paste an article, or click the mic to speak..."
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              maxLength={2000}
              aria-label="Text to translate"
            />

            <div className="card-toolbar">
              <div className="left-icons">
                <button
                  className={`icon-action-btn mic-btn ${isListening ? "active" : ""}`}
                  onClick={toggleSpeechRecognition}
                  title={isListening ? "Stop listening" : "Speak using microphone"}
                  aria-label="Microphone"
                >
                  🎙️
                </button>
                <button
                  className={`icon-action-btn ${isSpeakingSource ? "speaking" : ""}`}
                  onClick={() => handleSpeak(inputText, sourceLang === "auto" ? detectedLangCode || "en" : sourceLang, true)}
                  disabled={!inputText.trim()}
                  title="Listen to input pronunciation"
                  aria-label="Listen to input"
                >
                  🔊
                </button>
                <button
                  className="icon-action-btn"
                  onClick={async () => {
                    try {
                      const text = await navigator.clipboard.readText();
                      if (text) setInputText(text.slice(0, 2000));
                    } catch {
                      // Clipboard read permission might not be granted
                    }
                  }}
                  title="Paste from clipboard"
                  aria-label="Paste"
                >
                  📋 Paste
                </button>
              </div>

              <div className="right-icons">
                <span className={`char-counter ${inputText.length > 1800 ? "warn" : ""}`}>
                  {inputText.length} / 2000
                </span>
                {inputText && (
                  <button
                    className="icon-action-btn clear-btn"
                    onClick={() => {
                      setInputText("");
                      setTranslatedText("");
                    }}
                    title="Clear text"
                    aria-label="Clear"
                  >
                    ✕ Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Target Output Card */}
          <div className={`translation-card target-card ${isLoading ? "loading" : ""}`}>
            <div className="card-header">
              <div className="card-lang-indicator">
                <span className="lang-name">{getLanguageByCode(targetLang).name}</span>
                <span className="lang-native-script">
                  {getLanguageByCode(targetLang).native}
                </span>
              </div>
              <div className="engine-badge">
                <span className="engine-dot" /> {isLoading ? "Translating..." : translationEngine}
              </div>
            </div>

            <div className="output-container">
              {isLoading ? (
                <div className="loading-shimmer-wrapper">
                  <div className="shimmer-line line-1" />
                  <div className="shimmer-line line-2" />
                  <div className="shimmer-line line-3" />
                </div>
              ) : (
                <textarea
                  className="translation-textarea output-text"
                  placeholder="Accurate translation will appear here automatically..."
                  value={translatedText}
                  readOnly
                  aria-label="Translated output"
                />
              )}
            </div>

            <div className="card-toolbar">
              <div className="left-icons">
                <button
                  className={`icon-action-btn ${isSpeakingTarget ? "speaking" : ""}`}
                  onClick={() => handleSpeak(translatedText, targetLang, false)}
                  disabled={!translatedText.trim()}
                  title="Listen to translation pronunciation"
                  aria-label="Listen to translation"
                >
                  🔊 Listen
                </button>
              </div>

              <div className="right-icons">
                {copyFeedback && <span className="copy-toast">Copied! ✓</span>}
                <button
                  className="icon-action-btn"
                  onClick={() => handleCopy(translatedText)}
                  disabled={!translatedText.trim()}
                  title="Copy translation to clipboard"
                  aria-label="Copy translation"
                >
                  📋 Copy
                </button>
                <button
                  className="icon-action-btn bookmark-btn"
                  onClick={handleSaveTranslation}
                  disabled={!translatedText.trim()}
                  title="Save translation to favorites"
                  aria-label="Save translation"
                >
                  ⭐ Save
                </button>
              </div>
            </div>
          </div>
        </main>

        {/* Quick Example Phrases Drawer */}
        <section className="examples-section">
          <div className="section-header-inline">
            <span className="section-title">💡 Quick starter phrases (Click to test):</span>
          </div>
          <div className="examples-chips">
            {EXAMPLE_PHRASES.map((phrase, idx) => (
              <button
                key={idx}
                className="example-phrase-btn"
                onClick={() => setInputText(phrase)}
              >
                "{phrase}"
              </button>
            ))}
          </div>
        </section>

        {/* Saved Translations & History Section */}
        <section className="saved-section">
          <div className="saved-header-row">
            <div className="saved-title-group">
              <h2 className="saved-section-title">⭐ Saved Translations & Favorites</h2>
              <span className="saved-count-pill">{savedItems.length} items</span>
            </div>
            {savedItems.length > 0 && (
              <div className="saved-header-actions">
                <button
                  onClick={() => downloadCsv(savedItems)}
                  className="export-btn"
                  title="Download saved translations as a CSV file"
                >
                  Export CSV
                </button>
                <button
                  onClick={handleClearAllSaved}
                  className="clear-all-btn"
                  title="Clear all saved history"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>

          {savedItems.length === 0 ? (
            <div className="empty-saved-state">
              <div className="empty-icon">🔖</div>
              <p className="empty-title">No saved translations yet</p>
              <p className="empty-subtitle">
                Click the <strong>⭐ Save</strong> button on any translation to keep useful phrases handy.
              </p>
            </div>
          ) : (
            <div className="saved-grid">
              {savedItems.map((item) => (
                <div key={item.id} className="saved-card">
                  <div className="saved-card-top">
                    <div className="saved-direction-tag">
                      <span>{item.sourceLabel || "English"}</span>
                      <span className="direction-arrow">→</span>
                      <span>{item.targetLabel || "Target"}</span>
                    </div>
                    <span className="saved-date">{item.date || "Recent"}</span>
                  </div>

                  <div className="saved-content">
                    <p className="saved-original">"{item.original}"</p>
                    <p className="saved-translated">{item.translated}</p>
                  </div>

                  <div className="saved-card-actions">
                    <div className="action-buttons-group">
                      <button
                        className="saved-action-btn"
                        onClick={() => handleSpeak(item.translated, item.targetCode || "es")}
                        title="Listen to pronunciation"
                      >
                        🔊
                      </button>
                      <button
                        className="saved-action-btn"
                        onClick={() => handleCopy(item.translated)}
                        title="Copy translation"
                      >
                        📋
                      </button>
                      <button
                        className="saved-action-btn load-btn"
                        onClick={() => handleLoadSaved(item)}
                        title="Open in translator"
                      >
                        ✏️ Edit / Use
                      </button>
                    </div>

                    <button
                      className="delete-saved-btn"
                      onClick={() => handleDeleteSaved(item.id)}
                      title="Remove from favorites"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Footer */}
        <footer className="app-footer">
          <p>
            Tongues Universal Translator &bull; Multi-provider neural engine &bull; Powered by modern AI
          </p>
        </footer>
      </div>
    </div>
  );
}