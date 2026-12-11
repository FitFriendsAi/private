/** Server side of "coming back after a break" (see shared/comeback.ts). */
import { storage } from "../storage.js";
import { detectBreak, type BreakInfo } from "../../shared/comeback.js";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The user's local date if the client sent a sane one (within a day of the server's), else the server's. */
export function clientToday(raw: unknown): string {
  const server = new Date();
  if (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const diff = Math.abs(new Date(raw + "T12:00:00Z").getTime() - server.getTime());
    if (diff < 2 * 86_400_000) return raw;
  }
  return ymd(server);
}

export async function getUserBreak(userId: number, today: string): Promise<BreakInfo> {
  const since = new Date(today + "T12:00:00Z"); since.setUTCDate(since.getUTCDate() - 400);
  return detectBreak(await storage.getRecentActivityDays(userId, ymd(since)), today);
}
