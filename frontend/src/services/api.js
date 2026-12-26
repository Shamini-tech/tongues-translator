// Single place that knows where the backend lives.
// Set VITE_API_URL in frontend/.env (local) or in Vercel (live site).
export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export async function apiFetch(path, { method = "GET", body, timeout = 60000 } = {}) {
  const headers = {};
  const token = localStorage.getItem("tongues_token");
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new Error("Cannot reach the server. Please try again in a minute, or continue as guest.");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || "Something went wrong. Please try again.");
    error.status = res.status;
    throw error;
  }
  return data;
}
