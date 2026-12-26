export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export const NO_CONNECTION = "No hay conexión con el panel. Comprueba tu internet.";

let onSignedOut = () => {};
export const whenSignedOut = (callback: () => void) => {
  onSignedOut = callback;
};

export async function api<T = { ok: true }>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(NO_CONNECTION, 0);
  });
  const reply = await response.json().catch(() => ({ error: "El panel no ha respondido bien. Vuelve a intentarlo." }));
  if (response.ok) return reply;
  if (response.status === 401 && path !== "/login") onSignedOut();
  throw new ApiError(reply.error, response.status);
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Algo ha fallado. Recarga la página.";
