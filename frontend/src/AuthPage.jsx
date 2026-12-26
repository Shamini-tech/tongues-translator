import React, { useState } from "react";
import { GoogleLogin, GoogleOAuthProvider } from "@react-oauth/google";
import { apiFetch } from "./services/api";
import "./Auth.css";

// The Google button appears only when a client ID is configured
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

export default function AuthPage({ onAuthSuccess }) {
  const [isLogin, setIsLogin] = useState(true);
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setError("");
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // Ask the backend to sign the user in, then keep the session
  const authenticate = async (path, body) => {
    setError("");
    setLoading(true);
    try {
      const data = await apiFetch(path, { method: "POST", body });
      localStorage.setItem("tongues_token", data.token);
      localStorage.setItem("tongues_user", JSON.stringify(data.user));
      onAuthSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const { fullName, email, password } = formData;
    if (isLogin) authenticate("/api/auth/login", { email, password });
    else authenticate("/api/auth/register", { name: fullName, email, password });
  };

  const handleGuestAccess = () => {
    localStorage.removeItem("tongues_token");
    const guestUser = {
      name: "Guest",
      email: "guest@tongues.app",
      isGuest: true,
    };
    localStorage.setItem("tongues_user", JSON.stringify(guestUser));
    onAuthSuccess(guestUser);
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-card">
        {/* Brand Header */}
        <div className="auth-header">
          <div className="auth-logo">谷</div>
          <h1 className="auth-title">Tongues</h1>
        </div>

        <p className="auth-subtitle">
          {isLogin
            ? "Welcome back. Log in to continue."
            : "Create an account to save your translations."}
        </p>

        {error && (
          <div className="auth-error-banner">
            <span>⚠️ {error}</span>
          </div>
        )}

        {/* Tab switcher: Log in vs Create account */}
        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${isLogin ? "active" : ""}`}
            onClick={() => {
              setIsLogin(true);
              setError("");
            }}
          >
            Log in
          </button>
          <button
            type="button"
            className={`auth-tab ${!isLogin ? "active" : ""}`}
            onClick={() => {
              setIsLogin(false);
              setError("");
            }}
          >
            Create account
          </button>
        </div>

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} className="auth-form">
          {!isLogin && (
            <input
              type="text"
              name="fullName"
              placeholder="Full name"
              value={formData.fullName}
              onChange={handleChange}
              className="auth-input"
              required
            />
          )}

          <input
            type="email"
            name="email"
            placeholder="Email"
            value={formData.email}
            onChange={handleChange}
            className="auth-input"
            required
          />

          <input
            type="password"
            name="password"
            placeholder={isLogin ? "Password" : "Password (at least 8 characters)"}
            value={formData.password}
            onChange={handleChange}
            className="auth-input"
            minLength={isLogin ? 1 : 8}
            required
          />

          <button type="submit" className="auth-submit-btn" disabled={loading}>
            {loading ? "Please wait..." : isLogin ? "Log in" : "Create account"}
          </button>
        </form>

        {/* Real Google sign-in, verified by the backend */}
        {GOOGLE_CLIENT_ID && (
          <>
            <div className="auth-divider">
              <span>or</span>
            </div>
            <div className="google-button-wrapper">
              <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
                <GoogleLogin
                  onSuccess={({ credential }) => authenticate("/api/auth/google", { credential })}
                  onError={() => setError("Google sign-in failed. Please try again.")}
                  text="continue_with"
                />
              </GoogleOAuthProvider>
            </div>
          </>
        )}

        {/* Continue as Guest option */}
        <button
          type="button"
          onClick={handleGuestAccess}
          className="guest-skip-btn"
        >
          ✨ Skip & Continue as Guest
        </button>
      </div>
    </div>
  );
}