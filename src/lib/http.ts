import { isIP } from "node:net";
import { apiError } from "@/lib/api-errors";

export class RequestBodyError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

export async function readJsonBody(request: Request, limit: number): Promise<unknown> {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new RequestBodyError(415, "UNSUPPORTED_MEDIA_TYPE", "请使用 application/json");
  }
  const encoding = request.headers.get("content-encoding");
  if (encoding && encoding !== "identity") {
    throw new RequestBodyError(415, "UNSUPPORTED_ENCODING", "不接受压缩请求体");
  }
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    throw new RequestBodyError(413, "BODY_TOO_LARGE", "请求体超过限制");
  }
  if (!request.body) throw new RequestBodyError(400, "INVALID_JSON", "请求体不能为空");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new RequestBodyError(413, "BODY_TOO_LARGE", "请求体超过限制");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const buffer = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer)) as unknown;
  } catch {
    throw new RequestBodyError(400, "INVALID_JSON", "JSON 格式不正确");
  }
}

export function bodyErrorResponse(error: unknown): Response | undefined {
  return error instanceof RequestBodyError ? apiError(error.code, error.message, error.status) : undefined;
}

export function isLanHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!normalized) return false;
  if (isIP(normalized) === 4) {
    const [a, b] = normalized.split(".").map(Number);
    return a === 10
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 169 && b === 254);
  }
  if (isIP(normalized) === 6) {
    return /^f[cd][0-9a-f]{2}:/.test(normalized) || /^fe[89ab][0-9a-f]:/.test(normalized);
  }
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.local$/.test(normalized);
}

export function resolveRequestOrigin(request: Request): URL | undefined {
  try {
    const target = new URL(request.url);
    const trustProxy = process.env.TRUST_PROXY_HEADERS === "true";
    if (trustProxy) {
      const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim().toLowerCase();
      if (forwardedProtocol === "http" || forwardedProtocol === "https") target.protocol = `${forwardedProtocol}:`;
    }
    // Next.js 可将监听地址规范化为 localhost；浏览器实际来源由 Host 确定。
    const host = (trustProxy ? request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim() : undefined)
      || request.headers.get("host");
    if (host) {
      const authority = new URL(`${target.protocol}//${host}`);
      target.hostname = authority.hostname;
      target.port = authority.port;
    }
    return target;
  }
  catch { return undefined; }
}

export function isLanHttpOrigin(headers: Headers, requestUrl?: string): boolean {
  if (process.env.VERCEL === "1") return false;
  const trustProxy = process.env.TRUST_PROXY_HEADERS === "true";
  let protocol = "http:";
  let hostname = "";
  try {
    if (requestUrl) {
      const parsed = new URL(requestUrl);
      protocol = parsed.protocol;
      hostname = parsed.hostname;
    }
    if (trustProxy) {
      const forwardedProtocol = headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim().toLowerCase();
      if (forwardedProtocol === "http" || forwardedProtocol === "https") protocol = `${forwardedProtocol}:`;
    }
    if (protocol !== "http:") return false;
    const host = (trustProxy ? headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim() : undefined)
      || headers.get("host");
    if (host) hostname = new URL(`http://${host}`).hostname;
    return isLanHostname(hostname);
  }
  catch { return false; }
}

export function hasSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const target = resolveRequestOrigin(request);
  if (!target) return false;
  try { return new URL(origin).origin === target.origin; }
  catch { return false; }
}
