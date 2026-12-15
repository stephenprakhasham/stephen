export const RTDB_BASE =
  process.env.FIREBASE_RTDB_URL ||
  "https://yaga-hot-deals-default-rtdb.asia-southeast1.firebasedatabase.app";

export interface FirebaseOrder {
  id: string;
  customerName?: string;
  customerPhone?: string;
  total?: number;
  status?: string;
  createdAt?: number;
  items?: Array<{ name?: string; qty?: number; price?: number }>;
}

/**
 * Firebase RTDB forbids `.` `#` `$` `[` `]` `/` and control characters in keys.
 */
export function safeKey(segment: string): string {
  return segment
    .replace(/[.#$\[\]\/\u0000-\u001F\u007F]/g, "_")
    .replace(/^\.+/, "_");
}

export function rtdbUrl(path: string): string {
  const clean = path
    .replace(/^\/+/, "")
    .split("/")
    .filter((s) => s.length > 0)
    .map(safeKey)
    .join("/");
  const auth = process.env.FIREBASE_DB_SECRET
    ? `?auth=${encodeURIComponent(process.env.FIREBASE_DB_SECRET)}`
    : "";
  return `${RTDB_BASE}/${clean}.json${auth}`;
}

export async function rtdbGet<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(rtdbUrl(path), { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T | null;
  } catch {
    return null;
  }
}

export async function rtdbSet(path: string, data: unknown): Promise<boolean> {
  try {
    const res = await fetch(rtdbUrl(path), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? `denied by Firebase rules. Grant write on "${path}" or set FIREBASE_DB_SECRET.`
          : `HTTP ${res.status}.`;
      console.warn(`[rtdb] RTDB write failed for "${path}": ${hint}`);
    }
    return res.ok;
  } catch (err) {
    console.warn(
      `[rtdb] RTDB write error for "${path}": ${
        err instanceof Error ? err.message : "unknown error"
      }`
    );
    return false;
  }
}

export async function rtdbPatch(path: string, data: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(rtdbUrl(path), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? `denied by Firebase rules. Grant write on "${path}" or set FIREBASE_DB_SECRET.`
          : `HTTP ${res.status}.`;
      console.warn(`[rtdb] RTDB patch failed for "${path}": ${hint}`);
    }
    return res.ok;
  } catch (err) {
    console.warn(
      `[rtdb] RTDB patch error for "${path}": ${
        err instanceof Error ? err.message : "unknown error"
      }`
    );
    return false;
  }
}

export async function rtdbDelete(path: string): Promise<boolean> {
  try {
    const res = await fetch(rtdbUrl(path), { method: "DELETE" });
    return res.ok;
  } catch {
    return false;
  }
}
