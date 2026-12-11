/**
 * Draws Balunce share images (web canvas): black-and-white blocks, dot and
 * triangle grids, heavy type and the wordmark. Returns a PNG data URL and File.
 */
import { LETTERS, WORDMARK_BOX } from "@/components/brand/BalunceLogo";

export type ShareFormat = "post" | "story";
export type ShareTheme = "light" | "dark";

export type ShareSpec =
  | {
      kind: "workout";
      name: string;
      date: string; // YYYY-MM-DD
      minutes: number | null;
      sets: number;
      volumeLbs: number;
      lifts: { name: string; best: string }[];
      photo?: string | null;
      handle?: string | null;
    }
  | {
      kind: "transform";
      before: { img: string; date: string };
      after: { img: string; date: string };
      weightChange?: string | null;
      handle?: string | null;
    };

const SIZES: Record<ShareFormat, [number, number]> = { post: [1080, 1350], story: [1080, 1920] };
const P = 72;

interface Pal { bg: string; ink: string; soft: string; muted: string; onInk: string; onInkMuted: string }
const PALETTES: Record<ShareTheme, Pal> = {
  light: { bg: "#FFFFFF", ink: "#0A0A0A", soft: "#F0F0F0", muted: "#8C8C8C", onInk: "#FFFFFF", onInkMuted: "rgba(255,255,255,0.6)" },
  dark:  { bg: "#0A0A0A", ink: "#FFFFFF", soft: "#1E1E1E", muted: "#8C8C8C", onInk: "#0A0A0A", onInkMuted: "rgba(10,10,10,0.55)" },
};

type Ctx = CanvasRenderingContext2D;
type Fam = "Sora" | "Sora-Medium" | "Sora-SemiBold" | "Sora-Bold";

async function loadFonts() {
  const fams: Fam[] = ["Sora", "Sora-Medium", "Sora-SemiBold", "Sora-Bold"];
  try { await Promise.all(fams.map(f => (document as any).fonts.load(`40px "${f}"`))); } catch { /* fall back to system font */ }
}
const setFont = (c: Ctx, fam: Fam, px: number) => { c.font = `${px}px "${fam}", system-ui, sans-serif`; };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}

/** Rounded rectangle path; r is one radius or [tl, tr, br, bl]. */
function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number | number[]) {
  const [tl, tr, br, bl] = typeof r === "number" ? [r, r, r, r] : r;
  c.beginPath();
  c.moveTo(x + tl, y);
  c.lineTo(x + w - tr, y); c.arcTo(x + w, y, x + w, y + tr, tr);
  c.lineTo(x + w, y + h - br); c.arcTo(x + w, y + h, x + w - br, y + h, br);
  c.lineTo(x + bl, y + h); c.arcTo(x, y + h, x, y + h - bl, bl);
  c.lineTo(x, y + tl); c.arcTo(x, y, x + tl, y, tl);
  c.closePath();
}

function imageCover(c: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number, r: number | number[]) {
  c.save();
  rr(c, x, y, w, h, r); c.clip();
  const s = Math.max(w / img.width, h / img.height);
  const iw = img.width * s, ih = img.height * s;
  c.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  c.restore();
}

/** Text with letter spacing; align "left" | "right". Returns width. */
function spaced(c: Ctx, text: string, x: number, y: number, spacing: number, align: "left" | "right" = "left"): number {
  const chars = [...text];
  const w = chars.reduce((s, ch) => s + c.measureText(ch).width, 0) + spacing * (chars.length - 1);
  let cx = align === "right" ? x - w : x;
  c.textAlign = "left";
  for (const ch of chars) { c.fillText(ch, cx, y); cx += c.measureText(ch).width + spacing; }
  return w;
}

function ellipsize(c: Ctx, text: string, maxW: number): string {
  if (c.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && c.measureText(t + "…").width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

function dots(c: Ctx, x: number, y: number, cols: number, rows: number, gap: number, r: number, color: string) {
  c.fillStyle = color;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    c.beginPath(); c.arc(x + i * gap, y + j * gap, r, 0, Math.PI * 2); c.fill();
  }
}

function triangles(c: Ctx, x: number, y: number, cols: number, rows: number, gap: number, size: number, color: string) {
  c.fillStyle = color;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const cx = x + i * gap, cy = y + j * gap;
    c.beginPath(); c.moveTo(cx - size / 2, cy - size / 3); c.lineTo(cx + size / 2, cy - size / 3); c.lineTo(cx, cy + size / 2); c.closePath(); c.fill();
  }
}

function wordmark(c: Ctx, x: number, y: number, width: number, color: string): number {
  const { x: bx, y: by, w, h } = WORDMARK_BOX;
  const s = width / w;
  c.save();
  c.translate(x, y); c.scale(s, s); c.translate(-bx, -by);
  c.fillStyle = color;
  for (const d of LETTERS) c.fill(new Path2D(d), "evenodd");
  c.restore();
  return h * s;
}

/** Largest size (≤ max) at which text wraps into ≤ maxLines lines inside maxW. */
function fitLines(c: Ctx, text: string, fam: Fam, max: number, min: number, maxW: number, maxLines: number): { px: number; lines: string[] } {
  const words = text.split(/\s+/).filter(Boolean);
  for (let px = max; px >= min; px -= 4) {
    setFont(c, fam, px);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width <= maxW) cur = next;
      else { if (cur) lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length <= maxLines && lines.every(l => c.measureText(l).width <= maxW)) return { px, lines };
  }
  setFont(c, fam, min);
  return { px: min, lines: [ellipsize(c, text, maxW)] };
}

const fmtDay = (iso: string, year = true) =>
  new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) }).toUpperCase();

function header(c: Ctx, W: number, pal: Pal, right: string): number {
  wordmark(c, P, P, 300, pal.ink);
  setFont(c, "Sora-SemiBold", 24); c.fillStyle = pal.ink;
  spaced(c, right, W - P, P + 44, 4, "right");
  return P + 60;
}

function footer(c: Ctx, W: number, H: number, pal: Pal, handle: string | null | undefined) {
  const y = H - P;
  c.fillStyle = pal.ink; c.fillRect(P, y - 58, W - 2 * P, 3);
  setFont(c, "Sora-SemiBold", 24);
  spaced(c, (handle || "BALUNCE").toUpperCase(), P, y, 4);
  // Where to find us: bold and easy to read, so new people can look it up
  setFont(c, "Sora-SemiBold", 26); c.fillStyle = pal.ink;
  c.textAlign = "right"; c.fillText("www.Balunce.com", W - P, y); c.textAlign = "left";
}

function pill(c: Ctx, text: string, x: number, y: number, pal: Pal): number {
  setFont(c, "Sora-SemiBold", 24);
  const w = [...text].reduce((s, ch) => s + c.measureText(ch).width, 0) + 4 * (text.length - 1) + 48;
  c.fillStyle = pal.ink; rr(c, x, y, w, 52, 26); c.fill();
  c.fillStyle = pal.onInk; spaced(c, text, x + 24, y + 35, 4);
  return y + 52;
}

/** Black stat block with up to 3 columns and a triangle grid. */
function statBlock(c: Ctx, x: number, y: number, w: number, h: number, pal: Pal, stats: { value: string; label: string }[], r: number | number[]) {
  c.fillStyle = pal.ink; rr(c, x, y, w, h, r); c.fill();
  triangles(c, x + w - 44 - 5 * 26, y + 40, 6, 2, 26, 14, pal.onInk);
  const colW = (w - 72) / stats.length;
  stats.forEach((s, i) => {
    const cx = x + 36 + i * colW;
    setFont(c, "Sora-Bold", 72);
    let px = 72;
    while (px > 40 && c.measureText(s.value).width > colW - 16) { px -= 4; setFont(c, "Sora-Bold", px); }
    c.fillStyle = pal.onInk; c.textAlign = "left"; c.fillText(s.value, cx, y + h - 74);
    setFont(c, "Sora-SemiBold", 20); c.fillStyle = pal.onInkMuted;
    spaced(c, s.label.toUpperCase(), cx, y + h - 38, 3);
  });
}

function liftRows(c: Ctx, lifts: { name: string; best: string }[], x: number, y: number, w: number, pal: Pal, rowH = 74): number {
  setFont(c, "Sora-SemiBold", 20); c.fillStyle = pal.muted;
  spaced(c, "TOP LIFTS", x, y + 24, 4);
  y += 44;
  for (const l of lifts) {
    c.fillStyle = pal.soft; c.fillRect(x, y, w, 2);
    setFont(c, "Sora-Bold", 30); c.fillStyle = pal.ink; c.textAlign = "right";
    const bw = c.measureText(l.best).width;
    c.fillText(l.best, x + w, y + rowH / 2 + 12);
    setFont(c, "Sora-Medium", 30); c.textAlign = "left";
    c.fillText(ellipsize(c, l.name, w - bw - 40), x, y + rowH / 2 + 12);
    y += rowH;
  }
  return y;
}

export async function renderShareCard(spec: ShareSpec, format: ShareFormat, theme: ShareTheme): Promise<{ dataUrl: string; file: File }> {
  await loadFonts();
  const [W, H] = SIZES[format];
  const story = format === "story";
  const pal = PALETTES[theme];
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d")!;
  c.fillStyle = pal.bg; c.fillRect(0, 0, W, H);
  c.textBaseline = "alphabetic";
  const contentBottom = H - P - 100;

  if (spec.kind === "workout") {
    let y = header(c, W, pal, fmtDay(spec.date));
    y = pill(c, "WORKOUT COMPLETE", P, y + (story ? 120 : 56), pal);
    const t = fitLines(c, spec.name.toUpperCase(), "Sora-Bold", story ? 190 : 170, 72, W - 2 * P, 2);
    setFont(c, "Sora-Bold", t.px); c.fillStyle = pal.ink; c.textAlign = "left";
    y += 24;
    for (const line of t.lines) { y += t.px * 0.92; c.fillText(line, P - t.px * 0.04, y); }

    const stats = [
      ...(spec.minutes ? [{ value: `${spec.minutes}`, label: "minutes" }] : []),
      { value: String(spec.sets), label: "sets" },
      { value: spec.volumeLbs >= 10000 ? `${(spec.volumeLbs / 1000).toFixed(1)}k` : Math.round(spec.volumeLbs).toLocaleString(), label: "lbs lifted" },
    ];
    const lifts = spec.lifts.slice(0, story ? 5 : 3);

    if (spec.photo) {
      const img = await loadImage(spec.photo).catch(() => null);
      const liftsH = story && lifts.length ? 44 + lifts.length * 74 + 40 : 0;
      const top = y + 48, ph = contentBottom - liftsH - top;
      if (img) imageCover(c, img, P, top, W - 2 * P, ph, [24, 140, 24, 24]);
      else { c.fillStyle = pal.soft; rr(c, P, top, W - 2 * P, ph, [24, 140, 24, 24]); c.fill(); }
      statBlock(c, P, top + ph - 220, 700, 220, pal, stats, [0, 28, 0, 24]);
      if (liftsH) liftRows(c, lifts, P, top + ph + 40, W - 2 * P, pal);
    } else {
      const top = y + 56;
      statBlock(c, P, top, W - 2 * P, 250, pal, stats, 28);
      let ly = top + 250 + 56;
      if (lifts.length) ly = liftRows(c, lifts, P, ly, W - 2 * P, pal, story ? 92 : 74);
      // Fill leftover room with a dot grid in the corner
      const room = contentBottom - ly;
      if (room > 120) {
        const rows = Math.min(story ? 12 : 6, Math.floor((room - 40) / 34));
        dots(c, W - P - 9 * 34 + 6, contentBottom - rows * 34 + 6, 10, rows, 34, 5, pal.ink);
      }
    }
    footer(c, W, H, pal, spec.handle);
  } else {
    const days = Math.max(0, Math.round((new Date(spec.after.date + "T12:00:00").getTime() - new Date(spec.before.date + "T12:00:00").getTime()) / 86400000));
    const span = days >= 365 * 2 ? `${Math.round(days / 365)} YEARS` : days >= 120 ? `${Math.round(days / 30.4)} MONTHS` : days >= 14 ? `${Math.round(days / 7)} WEEKS` : `${days} DAY${days === 1 ? "" : "S"}`;
    let y = header(c, W, pal, `${fmtDay(spec.before.date, false)} → ${fmtDay(spec.after.date)}`);
    y += story ? 140 : 70;
    const t = fitLines(c, `${span}.`, "Sora-Bold", story ? 210 : 180, 90, W - 2 * P, 1);
    setFont(c, "Sora-Bold", t.px); c.fillStyle = pal.ink; c.textAlign = "left";
    y += t.px * 0.78; c.fillText(t.lines[0], P - t.px * 0.04, y);
    setFont(c, "Sora-SemiBold", 28); c.fillStyle = pal.muted;
    y += 56; spaced(c, "OF PROGRESS", P + 4, y, 6);
    dots(c, W - P - 9 * 26 - 5, y - 9, 10, 1, 26, 5, pal.ink);

    const stripH = spec.weightChange ? 150 : 0;
    const top = y + 48, gap = 20;
    const pw = (W - 2 * P - gap) / 2, ph = contentBottom - stripH - (stripH ? 28 : 0) - top;
    const [b, a] = await Promise.all([loadImage(spec.before.img).catch(() => null), loadImage(spec.after.img).catch(() => null)]);
    const shots: [HTMLImageElement | null, string, string, number][] = [[b, "BEFORE", spec.before.date, P], [a, "AFTER", spec.after.date, P + pw + gap]];
    shots.forEach(([img, label, date, x], i) => {
      const radii = i === 0 ? [120, 24, 24, 24] : [24, 120, 24, 24];
      if (img) imageCover(c, img, x, top, pw, ph, radii);
      else { c.fillStyle = pal.soft; rr(c, x, top, pw, ph, radii); c.fill(); }
      // Label block at the bottom-left of each photo
      const lw = Math.min(pw - 24, 300), lh = 104;
      c.fillStyle = pal.ink; rr(c, x, top + ph - lh, lw, lh, [0, 22, 0, 24]); c.fill();
      setFont(c, "Sora-Bold", 34); c.fillStyle = pal.onInk; spaced(c, label, x + 26, top + ph - lh + 48, 4);
      setFont(c, "Sora-SemiBold", 20); c.fillStyle = pal.onInkMuted; spaced(c, fmtDay(date), x + 26, top + ph - lh + 82, 3);
    });

    if (spec.weightChange) {
      const sy = top + ph + 28;
      c.fillStyle = pal.ink; rr(c, P, sy, W - 2 * P, stripH, 24); c.fill();
      setFont(c, "Sora-Bold", 76); c.fillStyle = pal.onInk; c.textAlign = "left";
      c.fillText(spec.weightChange, P + 36, sy + stripH / 2 + 26);
      setFont(c, "Sora-SemiBold", 20); c.fillStyle = pal.onInkMuted;
      spaced(c, "BODYWEIGHT", W - P - 36, sy + stripH / 2 + 8, 4, "right");
      triangles(c, W - P - 36 - 5 * 24 + 7, sy + 40, 6, 1, 24, 13, pal.onInk);
    }
    footer(c, W, H, pal, spec.handle);
  }

  const dataUrl = cv.toDataURL("image/png");
  const blob: Blob = await new Promise(res => cv.toBlob(b => res(b!), "image/png"));
  const file = new File([blob], `balunce-${spec.kind}-${format}.png`, { type: "image/png" });
  return { dataUrl, file };
}
