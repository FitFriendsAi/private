/**
 * Story cards: a 1080×1920 image of a workout, badge, challenge win or weekly
 * recap with the BALUNCE wordmark, for Instagram/TikTok stories. Drawn on a
 * canvas in the browser (web only); the phone's share sheet takes it from there.
 */
import { Platform } from "react-native";
import { LETTERS, WORDMARK_BOX } from "@/components/brand/BalunceLogo";
import { postHeadline, weekLabel, type BadgesPostData, type ChallengePostData, type FeedPost, type RecapPostData, type WorkoutPostData } from "@shared/posts";

const W = 1080, H = 1920;
const GOLD = "#E8C26B";

interface CardSpec {
  eyebrow: string;
  title: string;
  stats: [string, string][];
  rows: [string, string][];
  name: string;
}

const lb = (n: number) => `${Math.round(n * 10) / 10}`.replace(/\.0$/, "");
const short = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n.toLocaleString());

export function canMakeStory(p: FeedPost): boolean {
  return Platform.OS === "web" && typeof document !== "undefined" && p.kind !== "manual";
}

function specFor(p: FeedPost): CardSpec {
  const name = p.author.name;
  switch (p.kind) {
    case "workout": {
      const d = p.data as WorkoutPostData;
      return {
        eyebrow: d.prs.length ? `${d.prs.length} NEW ${d.prs.length === 1 ? "BEST" : "BESTS"}` : "WORKOUT DONE", title: d.name, name,
        stats: [[`${d.durationMinutes ?? "—"}`, "minutes"], [`${d.sets}`, "sets"], [short(d.volumeLbs), "lb lifted"]],
        rows: (d.prs.length ? d.prs.map(r => [r.name, `${lb(r.lbs)} lb × ${r.reps}`] as [string, string])
          : d.exercises.map(e => [e.name, e.bestLbs > 0 ? `${lb(e.bestLbs)} lb × ${e.bestReps}` : `${e.bestReps} reps`] as [string, string])).slice(0, 5),
      };
    }
    case "badges": {
      const b = (p.data as BadgesPostData).badges;
      return { eyebrow: b.length > 1 ? `${b.length} NEW BADGES` : "NEW BADGE", title: b[0]?.label ?? "Badge", name, stats: [],
        rows: b.length > 1 ? b.slice(0, 5).map(x => [x.label, x.tier] as [string, string]) : [[b[0]?.description ?? "", ""]] };
    }
    case "challenge": {
      const d = p.data as ChallengePostData;
      return { eyebrow: d.result === "team" ? "TEAM GOAL REACHED" : "1ST PLACE", title: d.name, name,
        stats: [[d.total, d.metric], [`${d.members}`, d.members === 1 ? "person" : "people"]], rows: d.partner ? [["With", d.partner]] : [] };
    }
    case "recap": {
      const d = p.data as RecapPostData;
      const stats: [string, string][] = [[`${d.workouts}`, d.workouts === 1 ? "workout" : "workouts"], [short(d.volumeLbs), "lb lifted"], [`${d.streakWeeks}`, "week streak"]];
      if (d.steps > 0) stats.push([short(d.steps), "steps"]);
      return { eyebrow: `WEEK OF ${weekLabel(d.start, d.end).toUpperCase()}`, title: "My week", name, stats,
        rows: d.newBests.slice(0, 5).map(b => [b.name, `${b.previousLbs} → ${b.e1rmLbs} lb`] as [string, string]) };
    }
    default:
      return { eyebrow: "", title: postHeadline(p), name, stats: [], rows: [] };
  }
}

/** Wraps `text` to lines no wider than `max`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > max && line) { lines.push(line); line = w; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] += "…"; }
  return lines;
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

async function draw(spec: CardSpec): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  try { await (document as any).fonts?.ready; } catch {}

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1B1B1B"); bg.addColorStop(1, "#050505");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  const pad = 96;
  ctx.textBaseline = "alphabetic";
  let y = 360;

  ctx.fillStyle = GOLD; ctx.font = "600 34px Sora-SemiBold, Sora, sans-serif";
  ctx.fillText(spec.eyebrow.split("").join(String.fromCharCode(8202)), pad, y);
  y += 40;

  ctx.fillStyle = "#FFFFFF"; ctx.font = "700 112px Sora-Bold, Sora, sans-serif";
  for (const line of wrap(ctx, spec.title, W - pad * 2, 3)) { y += 124; ctx.fillText(line, pad, y); }
  y += 110;

  if (spec.stats.length) {
    const cols = Math.min(spec.stats.length, 3);
    const colW = (W - pad * 2) / cols;
    spec.stats.forEach(([value, label], i) => {
      const cx = pad + (i % cols) * colW;
      const cy = y + Math.floor(i / cols) * 210;
      ctx.fillStyle = "#FFFFFF"; ctx.font = "700 96px Sora-Bold, Sora, sans-serif";
      ctx.fillText(fit(ctx, value, colW - 24), cx, cy + 90);
      ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.font = "400 34px Sora, sans-serif";
      ctx.fillText(fit(ctx, label, colW - 24), cx, cy + 144);
    });
    y += Math.ceil(spec.stats.length / cols) * 210 + 50;
  }

  for (const [left, right] of spec.rows) {
    if (y > H - 420) break;
    ctx.fillStyle = "rgba(255,255,255,0.14)"; ctx.fillRect(pad, y, W - pad * 2, 2);
    y += 86;
    ctx.font = "600 40px Sora-SemiBold, Sora, sans-serif";
    const rightW = right ? ctx.measureText(right).width : 0;
    ctx.fillStyle = "#FFFFFF";
    if (right) {
      ctx.fillText(fit(ctx, left, W - pad * 2 - rightW - 40), pad, y);
      ctx.fillStyle = GOLD; ctx.textAlign = "right"; ctx.fillText(right, W - pad, y); ctx.textAlign = "left";
    } else {
      ctx.font = "400 40px Sora, sans-serif";
      for (const line of wrap(ctx, left, W - pad * 2, 4)) { ctx.fillText(line, pad, y); y += 56; }
    }
    y += 40;
  }

  // Footer: name and wordmark
  ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.font = "400 36px Sora, sans-serif";
  ctx.fillText(fit(ctx, spec.name, W - pad * 2), pad, H - 140 - (W - pad * 2) * WORDMARK_BOX.h / WORDMARK_BOX.w - 40);
  // The BALUNCE wordmark, full width
  const { x, y: by, w, h } = WORDMARK_BOX;
  const scale = (W - pad * 2) / w;
  const top = H - 140 - h * scale;
  ctx.save();
  ctx.translate(pad - x * scale, top - by * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#FFFFFF";
  for (const d of LETTERS) ctx.fill(new Path2D(d), "evenodd");
  ctx.restore();

  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error("Couldn't make the image"))), "image/png"));
}

/**
 * Makes the story image and opens the share sheet (or downloads it where the
 * browser can't share files).
 */
export async function shareStory(p: FeedPost): Promise<"shared" | "downloaded" | "failed"> {
  try {
    const blob = await draw(specFor(p));
    const file = new File([blob], `balunce-${p.kind}-${p.id}.png`, { type: "image/png" });
    const nav: any = navigator;
    if (nav.canShare?.({ files: [file] })) {
      try { await nav.share({ files: [file] }); return "shared"; }
      catch (e: any) { if (e?.name === "AbortError") return "shared"; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return "downloaded";
  } catch {
    return "failed";
  }
}
