const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
}

const sha256 = (text: string) => crypto.subtle.digest("SHA-256", encoder.encode(text));

async function encryptionKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", await sha256(`cifrado:${secret}`), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(secret: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await encryptionKey(secret), encoder.encode(text));
  return `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(data))}`;
}

export async function decrypt(secret: string, sealed: string): Promise<string> {
  const [iv, data] = sealed.split(".").map(fromBase64Url);
  const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv! }, await encryptionKey(secret), data!);
  return new TextDecoder().decode(text);
}

export async function sign(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    await sha256(`firma:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(text))));
}

/** Compara sin revelar por el tiempo en qué carácter difieren. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  return crypto.subtle.timingSafeEqual(await sha256(a), await sha256(b));
}
