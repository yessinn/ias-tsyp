// Small fetch wrapper: adds the token, turns API errors into ApiError(message, reasons).
export class ApiError extends Error {
  constructor(message: string, public status: number, public reasons: string[] = []) {
    super(message);
  }
}

const TOKEN_KEY = "gpc.token";
export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY));

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const t = getToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body !== undefined || opts.form ? "POST" : "GET"),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiError("The server is not reachable. Check your connection and try again.", 0);
  }
  if (res.status === 401) {
    setToken(null);
    if (!location.pathname.startsWith("/login")) location.assign("/login");
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status}).`;
    let reasons: string[] = [];
    try {
      const j = await res.json();
      if (typeof j.detail === "string") msg = j.detail;
      else if (Array.isArray(j.detail)) msg = j.detail.map((d: any) => `${d.loc?.slice(-1)[0]}: ${d.msg}`).join("; ");
      reasons = j.reasons ?? [];
    } catch { /* not JSON */ }
    throw new ApiError(msg, res.status, reasons);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const photoUrl = (id: number) => `/api/photos/${id}?token=${encodeURIComponent(getToken() ?? "")}`;
