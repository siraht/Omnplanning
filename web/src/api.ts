export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
  }
}

const actorHeaders = {
  "x-actor-id": "local-user",
  "x-actor-type": "user",
  "x-actor-source": "omnplanning-web"
};

export async function api<T>(path: string, init?: RequestInit & { mutation?: boolean }): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("content-type", "application/json");
  if (init?.mutation) {
    headers.set("idempotency-key", crypto.randomUUID());
    Object.entries(actorHeaders).forEach(([key, value]) => headers.set(key, value));
  }
  const response = await fetch(path, { ...init, headers });
  const contentType = response.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    const error = typeof body === "object" && body && "error" in body ? body.error : undefined;
    throw new ApiError(
      typeof error?.message === "string" ? error.message : `Request failed with status ${response.status}`,
      response.status,
      typeof error?.code === "string" ? error.code : "request_failed"
    );
  }
  return body as T;
}

export function post<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "POST", mutation: true, body: JSON.stringify(body) });
}

export function patch<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "PATCH", mutation: true, body: JSON.stringify(body) });
}

export function remove<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: "DELETE", mutation: true, body: JSON.stringify(body) });
}
