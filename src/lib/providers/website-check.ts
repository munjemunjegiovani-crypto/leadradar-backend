import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface SiteCheck {
  status: "ok" | "broken" | "not_mobile_friendly" | "slow";
  noHttps: boolean;
}

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 6) {
    const l = ip.toLowerCase();
    return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.") || l.startsWith("::ffff:169.254.");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** SSRF guard: only public http(s) hosts on default ports. */
export async function isSafeUrl(raw: string): Promise<URL | null> {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  try {
    const addrs = await lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return null;
  } catch { return null; }
  return u;
}

export async function checkWebsite(raw: string): Promise<SiteCheck> {
  let url = await isSafeUrl(raw);
  if (!url) return { status: "broken", noHttps: raw.startsWith("http://") };
  const started = Date.now();
  try {
    let res: Response | null = null;
    for (let hop = 0; hop < 4 && url; hop++) {
      res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(6000), headers: { "user-agent": "LeadRadarBot/1.0 (site check)" } });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        url = await isSafeUrl(new URL(res.headers.get("location")!, url).toString());
        res = null;
        continue;
      }
      break;
    }
    if (!res || !url || res.status >= 400) return { status: "broken", noHttps: raw.startsWith("http://") };
    const elapsed = Date.now() - started;
    const html = (await res.text()).slice(0, 200_000).toLowerCase();
    const noHttps = url.protocol !== "https:";
    if (!/<meta[^>]+name=["']viewport["']/.test(html)) return { status: "not_mobile_friendly", noHttps };
    if (elapsed > 4000) return { status: "slow", noHttps };
    return { status: "ok", noHttps };
  } catch {
    return { status: "broken", noHttps: raw.startsWith("http://") };
  }
}
