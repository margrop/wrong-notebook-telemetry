import { afterEach, describe, expect, it, vi } from "vitest";
import { hasSameOrigin } from "@/lib/http";

afterEach(() => vi.unstubAllEnvs());

describe("浏览器同源保护", () => {
  it("兼容 Next.js 的内部 localhost 地址，按真实 Host 校验来源", () => {
    expect(hasSameOrigin(new Request("http://localhost:3000/api/dashboard/login", {
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    }))).toBe(true);
  });
  it.each(["https://attacker.invalid", "http://localhost:3000", "null", "http://127.0.0.1:3001", "https://127.0.0.1:3000"])("拒绝跨来源 %s", origin => {
    expect(hasSameOrigin(new Request("http://localhost:3000", { headers: { host: "127.0.0.1:3000", origin } }))).toBe(false);
  });
  it("可信 HTTPS 代理终止 TLS 后按 X-Forwarded-Proto 校验来源", () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    const headers = {
      host: "telemetry.example",
      origin: "https://telemetry.example",
      "x-forwarded-proto": "https",
    };
    expect(hasSameOrigin(new Request("http://localhost:3000/api/dashboard/login", { headers }))).toBe(true);
    expect(hasSameOrigin(new Request("http://localhost:3000/api/dashboard/login", {
      headers: { ...headers, "x-forwarded-proto": "http" },
    }))).toBe(false);
  });
});
