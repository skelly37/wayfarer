export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const browserTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
};

/** fetch for the backend; a 401 means the session is gone -> go to /login. */
export async function api(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const timezone = browserTimezone();
  if (timezone && !headers.has("X-Timezone")) headers.set("X-Timezone", timezone);
  const response = await fetch(path, { credentials: "same-origin", ...init, headers });
  if (response.status === 401 && !location.pathname.startsWith("/login")) {
    const returnTo = encodeURIComponent(location.pathname + location.search);
    location.assign(`/login?returnTo=${returnTo}`);
  }
  return response;
}

export async function getJson<T>(path: string, params?: Record<string, string | number | undefined | null>): Promise<T> {
  const queryString = params
    ? "?" +
      Object.entries(params)
        .filter(([, value]) => value !== undefined && value !== null && value !== "")
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
        .join("&")
    : "";
  const response = await api(path + (queryString === "?" ? "" : queryString));
  if (!response.ok) throw new ApiError(response.status, `GET ${path} failed: ${response.status}`);
  return (await response.json()) as T;
}

export async function sendJson<T = void>(method: "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
  const response = await api(path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new ApiError(response.status, `${method} ${path} failed: ${response.status}`);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const response = await api(path);
  if (!response.ok) throw new ApiError(response.status, `GET ${path} failed: ${response.status}`);
  const contentDisposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(contentDisposition);
  const filename = match?.[1] || fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
