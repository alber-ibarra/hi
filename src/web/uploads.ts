import type { Post } from "../shared/types";
import { MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS, MIN_VIDEO_SECONDS, PART_BYTES } from "../shared/types";
import { api, ApiError, messageOf, NO_CONNECTION } from "./api";

/** Las subidas viven fuera de las pantallas: siguen al cambiar de cuenta. */
export interface Upload {
  postId: string;
  accountId: string;
  file: File;
  /** Copia local, para ver el video antes de que termine de subir. */
  preview: string;
  sent: number;
  error: string | null;
  /** Ya está entero en el servidor; falta que el panel lo vea en la cola. */
  done: boolean;
  parts: { partNumber: number; etag: string }[];
}

const AT_ONCE = 2;
const RETRIES = 3;

const uploads = new Map<string, Upload>();
const waiting: Upload[] = [];
const listeners = new Set<() => void>();
let running = 0;
let onFinished = () => {};

const changed = () => listeners.forEach((listener) => listener());

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const uploadOf = (postId: string) => uploads.get(postId);
export const isUploading = () => [...uploads.values()].some((upload) => !upload.done);
export const whenFinished = (callback: () => void) => {
  onFinished = callback;
};

export function forget(postId: string) {
  const upload = uploads.get(postId);
  if (!upload) return;
  uploads.delete(postId);
  changed();
  // Con margen, para que la pantalla deje de usar la copia antes de soltarla.
  setTimeout(() => URL.revokeObjectURL(upload.preview), 5000);
}

/** Olvida las subidas terminadas cuyo video ya aparece en la cola. */
export function settle(posts: Post[]) {
  for (const post of posts) {
    if (post.status !== "uploading" && uploads.get(post.id)?.done) forget(post.id);
  }
}

/** Duración en segundos, o `null` si este navegador no sabe leer el video. */
function durationOf(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const finish = (value: number | null) => {
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 5000);
    video.preload = "metadata";
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => finish(null);
    video.src = url;
  });
}

async function problemWith(file: File, url: string): Promise<string | null> {
  if (!/\.(mp4|mov|m4v)$/i.test(file.name)) return "no es un video MP4 o MOV";
  if (file.size > MAX_VIDEO_BYTES) return "pesa más de 300 MB";
  const seconds = await durationOf(url);
  if (seconds !== null && seconds < MIN_VIDEO_SECONDS) return "dura menos de 3 segundos";
  if (seconds !== null && seconds > MAX_VIDEO_SECONDS) return "dura más de 15 minutos";
  return null;
}

/** Añade los videos a la cola de la cuenta; devuelve los que no se admiten. */
export async function addFiles(accountId: string, files: File[], onAdded: () => void): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    const preview = URL.createObjectURL(file);
    try {
      const problem = await problemWith(file, preview);
      if (problem) throw new ApiError(problem, 0);
      const { id } = await api<{ id: string }>("POST", `/accounts/${accountId}/posts`, { filename: file.name, size: file.size });
      const upload: Upload = { postId: id, accountId, file, preview, sent: 0, error: null, done: false, parts: [] };
      uploads.set(id, upload);
      waiting.push(upload);
      changed();
      onAdded();
      next();
    } catch (error) {
      URL.revokeObjectURL(preview);
      problems.push(`${file.name}: ${messageOf(error)}`);
    }
  }
  return problems;
}

export function resume(postId: string) {
  const upload = uploads.get(postId);
  if (!upload?.error) return;
  upload.error = null;
  waiting.push(upload);
  changed();
  next();
}

function next() {
  while (running < AT_ONCE && waiting.length) {
    running++;
    void run(waiting.shift()!).finally(() => {
      running--;
      next();
    });
  }
}

async function run(upload: Upload) {
  try {
    const total = Math.ceil(upload.file.size / PART_BYTES);
    for (let number = upload.parts.length + 1; number <= total; number++) {
      if (!uploads.has(upload.postId)) return;
      upload.parts.push(await sendPart(upload, number));
    }
    await api("POST", `/posts/${upload.postId}/complete`, { parts: upload.parts });
    upload.done = true;
    onFinished();
  } catch (error) {
    if (!uploads.has(upload.postId)) return;
    upload.error = messageOf(error);
    changed();
  }
}

async function sendPart(upload: Upload, number: number) {
  const start = (number - 1) * PART_BYTES;
  const blob = upload.file.slice(start, start + PART_BYTES);
  for (let attempt = 1; ; attempt++) {
    try {
      return await put(`/api/posts/${upload.postId}/parts/${number}`, blob, (sent) => {
        upload.sent = start + sent;
        changed();
      });
    } catch (error) {
      const permanent = error instanceof ApiError && error.status >= 400 && error.status < 500;
      if (permanent || attempt === RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    }
  }
}

/** `fetch` no informa del avance de una subida; XMLHttpRequest sí. */
function put(url: string, blob: Blob, onProgress: (sent: number) => void): Promise<{ partNumber: number; etag: string }> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.responseType = "json";
    request.upload.onprogress = (event) => onProgress(event.loaded);
    request.onload = () =>
      request.status === 200
        ? resolve(request.response)
        : reject(new ApiError(request.response?.error ?? NO_CONNECTION, request.status));
    request.onerror = () => reject(new ApiError(NO_CONNECTION, 0));
    request.send(blob);
  });
}
