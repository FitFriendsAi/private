/**
 * Working out when a progress photo was taken, so an old photo uploaded today
 * isn't dated today. Tries, in order: the picker's EXIF (native), the JPEG's
 * own EXIF (read from the base64), and the file's modified date (web).
 */

/** "2026:05:01 08:30:00" → "2026-05-01" (null if it isn't a sensible date). */
function exifDay(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})/);
  if (!m) return null;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  return d >= "1990-01-01" && d <= localYmd(new Date()) ? d : null;
}

export function localYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** DateTimeOriginal (or DateTime) from a JPEG's EXIF block, given its base64. */
export function jpegExifDate(base64: string): string | null {
  try {
    // EXIF lives in the first segments; 128 KB of base64 is plenty
    const clean = base64.slice(0, 175_000).replace(/[^A-Za-z0-9+/]/g, "");
    const bin = atob(clean.slice(0, clean.length - (clean.length % 4)));
    const b = (i: number) => bin.charCodeAt(i) & 0xff;
    if (b(0) !== 0xff || b(1) !== 0xd8) return null; // not a JPEG
    let off = 2;
    while (off + 4 < bin.length) {
      if (b(off) !== 0xff) return null;
      const marker = b(off + 1);
      const len = (b(off + 2) << 8) | b(off + 3);
      if (marker === 0xe1 && bin.slice(off + 4, off + 10) === "Exif\0\0") {
        const t = off + 10; // TIFF header
        const le = bin.slice(t, t + 2) === "II";
        const u16 = (i: number) => (le ? b(t + i) | (b(t + i + 1) << 8) : (b(t + i) << 8) | b(t + i + 1));
        const u32 = (i: number) => (le
          ? (b(t + i) | (b(t + i + 1) << 8) | (b(t + i + 2) << 16)) + b(t + i + 3) * 0x1000000
          : ((b(t + i) << 16) | (b(t + i + 1) << 8) | b(t + i + 2)) * 0x100 + b(t + i + 3));
        const ascii = (entry: number) => {
          const count = u32(entry + 4);
          const at = count > 4 ? u32(entry + 8) : entry + 8;
          return bin.slice(t + at, t + at + Math.min(count, 32)).replace(/\0.*$/, "");
        };
        const scan = (ifd: number, want: number): number | null => {
          const n = u16(ifd);
          for (let i = 0; i < n && i < 400; i++) {
            const e = ifd + 2 + i * 12;
            if (u16(e) === want) return e;
          }
          return null;
        };
        const ifd0 = u32(4);
        const exifPtr = scan(ifd0, 0x8769);
        if (exifPtr != null) {
          const sub = u32(exifPtr + 8);
          for (const tag of [0x9003, 0x9004]) { // DateTimeOriginal, DateTimeDigitized
            const e = scan(sub, tag);
            const d = e != null ? exifDay(ascii(e)) : null;
            if (d) return d;
          }
        }
        const e = scan(ifd0, 0x0132); // DateTime
        return e != null ? exifDay(ascii(e)) : null;
      }
      if (marker === 0xda) return null; // image data started: no EXIF
      off += 2 + len;
    }
  } catch { /* unreadable: fall through */ }
  return null;
}

/** Best guess at the day a picked photo was taken, or null if nothing says. */
export function photoTakenDate(asset: { exif?: Record<string, any> | null; base64?: string | null; file?: File; mimeType?: string | null }): string | null {
  const ex = asset.exif;
  const fromPicker = exifDay(ex?.DateTimeOriginal) ?? exifDay(ex?.["{Exif}"]?.DateTimeOriginal) ?? exifDay(ex?.DateTime);
  if (fromPicker) return fromPicker;
  if (asset.base64) {
    const fromJpeg = jpegExifDate(asset.base64);
    if (fromJpeg) return fromJpeg;
  }
  // Web: a file modified before today usually means an older photo
  const lm = asset.file?.lastModified;
  if (lm) {
    const d = localYmd(new Date(lm));
    if (d < localYmd(new Date()) && d >= "1990-01-01") return d;
  }
  return null;
}

/** "2026-05-01" → "May 1, 2026" */
export function fmtPhotoDate(ymd: string, opts: { year?: boolean } = {}): string {
  return new Date(ymd + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...(opts.year === false ? {} : { year: "numeric" }) });
}
