/** Error con un mensaje pensado para enseñárselo a la persona. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502 | 503 = 400,
  ) {
    super(message);
  }
}
