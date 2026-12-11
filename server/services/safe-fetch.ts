/**
 * Fetch a web page on a user's behalf without letting them reach our own
 * network. Only http(s) on the usual ports, every redirect is checked again,
 * and the address actually connected to must be a public one (checked at
 * connect time, so a hostname can't be pointed at an internal address after
 * the check).
 */
import http from "http";
import https from "https";
import dns from "dns";
import net from "net";

export class FetchBlocked extends Error {
  constructor(message: string) { super(message); }
}

/** False for loopback, private, link-local, carrier-grade NAT, multicast and other non-public addresses. */
export function isPublicIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;       // carrier-grade NAT
    if (a === 169 && b === 254) return false;                 // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && c === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    const mappedHex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
      return isPublicIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    if (v === "::" || v === "::1") return false;
    if (/^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v)) return false; // unique-local, link-local, multicast
    return true;
  }
  return false;
}

/** Checks a URL is one we're willing to fetch; returns it parsed. */
export function checkUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new FetchBlocked("That doesn't look like a web link."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new FetchBlocked("Only web links (http or https) can be imported.");
  if (u.username || u.password) throw new FetchBlocked("Links with a login in them can't be imported.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new FetchBlocked("That link uses an unusual port, so it can't be imported.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicIp(host)) throw new FetchBlocked("That link points to a private address.");
  if (!host.includes(".") && !net.isIP(host)) throw new FetchBlocked("That doesn't look like a public web link.");
  return u;
}

const guardedLookup: any = (hostname: string, options: any, cb: any) => {
  dns.lookup(hostname, { ...(typeof options === "object" ? options : {}), all: true }, (err, addrs: any) => {
    if (err) return cb(err);
    const list = addrs as { address: string; family: number }[];
    if (!list.length || list.some(a => !isPublicIp(a.address))) return cb(new FetchBlocked("That link points to a private address."));
    if (options?.all) cb(null, list); else cb(null, list[0].address, list[0].family);
  });
};

export interface Page { url: string; contentType: string; body: string }

export async function safeGet(raw: string, o: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {}): Promise<Page> {
  const maxBytes = o.maxBytes ?? 2_500_000;
  const deadline = Date.now() + (o.timeoutMs ?? 12_000);
  let url = checkUrl(raw);
  for (let hop = 0; hop <= (o.maxRedirects ?? 4); hop++) {
    const res = await new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
      const lib = url.protocol === "https:" ? https : http;
      const req = lib.request(url, {
        method: "GET", lookup: guardedLookup, timeout: Math.max(1000, deadline - Date.now()),
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; BalunceRecipeImport/1.0)",
          "Accept": "text/html,application/xhtml+xml", "Accept-Encoding": "identity", "Accept-Language": "en",
        },
      }, r => {
        const status = r.statusCode ?? 0;
        if (status >= 300 && status < 400) { r.resume(); return resolve({ status, headers: r.headers, body: "" }); }
        const type = String(r.headers["content-type"] ?? "");
        if (status >= 400) { r.resume(); return reject(new FetchBlocked(`That site said no (error ${status}). Some sites block imports; try a screenshot instead.`)); }
        if (type && !/html|xml/i.test(type)) { r.resume(); return reject(new FetchBlocked("That link isn't a web page.")); }
        const chunks: Buffer[] = []; let size = 0;
        r.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) { req.destroy(); return reject(new FetchBlocked("That page is too big to import.")); }
          chunks.push(c);
        });
        r.on("end", () => resolve({ status, headers: r.headers, body: Buffer.concat(chunks).toString("utf8") }));
        r.on("error", reject);
      });
      req.on("timeout", () => req.destroy(new FetchBlocked("That page took too long to load.")));
      req.on("error", e => reject(e instanceof FetchBlocked ? e : new FetchBlocked(e.message.includes("private address") ? e.message : "Couldn't open that link.")));
      req.end();
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.location;
      if (!loc) throw new FetchBlocked("Couldn't open that link.");
      url = checkUrl(new URL(loc, url).toString());
      continue;
    }
    return { url: url.toString(), contentType: String(res.headers["content-type"] ?? ""), body: res.body };
  }
  throw new FetchBlocked("That link redirects too many times.");
}
