import { afterEach, describe, expect, it, vi } from "vitest";
import { hasSameOrigin, isLanHostname, isLanHttpOrigin } from "@/lib/http";

afterEach(() => vi.unstubAllEnvs());

describe("浏览器同源保护", () => {
  it("兼容 Next.js 的内部 localhost 地址，按真实 Host 校验来源", () => {
    expect(hasSameOrigin(new Request("http://localhost:3000/api/dashboard/login", {
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    }))).toBe(true);
    expect(hasSameOrigin(new Request("http://localhost:3000/api/dashboard/login", {
      headers: { host: "192.168.1.10:3000", origin: "http://192.168.1.10:3000" },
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

describe("局域网 HTTP 来源识别", () => {
  it.each(["192.168.1.10", "10.0.0.5", "172.16.0.1", "172.31.255.254", "169.254.1.2", "[fd00::1]", "[fe80::1]", "nas.local"])("识别局域网主机 %s", host => {
    expect(isLanHostname(host)).toBe(true);
  });
  it.each(["127.0.0.1", "localhost", "172.15.0.1", "172.32.0.1", "8.8.8.8", "telemetry.example", "192.168.999.1"])("不将非局域网主机 %s 判为局域网", host => {
    expect(isLanHostname(host)).toBe(false);
  });
  it("仅在非 Vercel 的明文 HTTP 局域网访问时返回 true", () => {
    vi.stubEnv("VERCEL", "");
    expect(isLanHttpOrigin(new Headers({ host: "192.168.1.10:3000" }), "http://localhost:3000/api/dashboard/login")).toBe(true);
    expect(isLanHttpOrigin(new Headers({ host: "192.168.1.10:3000" }), "https://192.168.1.10:3000/api/dashboard/login")).toBe(false);
    expect(isLanHttpOrigin(new Headers({ host: "telemetry.example" }), "http://localhost:3000/api/dashboard/login")).toBe(false);
    expect(isLanHttpOrigin(new Headers({ host: "127.0.0.1:3000" }), "http://localhost:3000/api/dashboard/login")).toBe(false);
    vi.stubEnv("TRUST_PROXY_HEADERS", "true");
    expect(isLanHttpOrigin(new Headers({ host: "192.168.1.10:3000", "x-forwarded-proto": "https" }), "http://localhost:3000/api/dashboard/login")).toBe(false);
    vi.stubEnv("VERCEL", "1");
    expect(isLanHttpOrigin(new Headers({ host: "192.168.1.10:3000" }), "http://localhost:3000/api/dashboard/login")).toBe(false);
  });
});
