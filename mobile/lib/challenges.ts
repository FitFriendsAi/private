import { Platform, Share } from "react-native";
import { useQuery } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiRequest } from "@/lib/api";
import { todayStr } from "@/lib/utils";
import type { Challenge, ChallengeDetail, ChallengeMember, ChallengeSummary } from "@shared/challenges";

export const CHALLENGES_KEY = "/api/challenges";
const INTRO_KEY = "challenges_intro_seen";

export function useChallenges() {
  return useQuery<ChallengeSummary[]>({
    queryKey: [CHALLENGES_KEY],
    queryFn: () => apiRequest("GET", `/api/challenges?today=${todayStr()}`, undefined, 30_000),
  });
}

export function useChallenge(id: number) {
  return useQuery<ChallengeDetail>({
    queryKey: [CHALLENGES_KEY, id],
    queryFn: () => apiRequest("GET", `/api/challenges/${id}?today=${todayStr()}`, undefined, 30_000),
    enabled: id > 0,
  });
}

export type Face = Pick<ChallengeMember, "id" | "name" | "avatarUrl" | "initials" | "color">;
export interface ChallengePreview {
  challenge: Challenge;
  ownerName: string | null;
  memberCount: number;
  faces: Face[];
  openDuos: { id: number; name: string | null; members: ChallengeMember[] }[];
  alreadyIn: boolean;
}

export async function introSeen(): Promise<boolean> {
  try { return !!(await AsyncStorage.getItem(INTRO_KEY)); } catch { return true; }
}
export function markIntroSeen() {
  AsyncStorage.setItem(INTRO_KEY, "1").catch(() => {});
}

/** Shares the invite code. Returns "copied" when it went to the clipboard instead of a share sheet. */
export async function shareChallenge(c: Pick<Challenge, "name" | "code">): Promise<"shared" | "copied" | "failed"> {
  const message = `Join my Balunce challenge "${c.name}" with code ${c.code}`;
  try {
    if (Platform.OS === "web") {
      const nav: any = typeof navigator !== "undefined" ? navigator : null;
      if (nav?.share) { await nav.share({ text: message }); return "shared"; }
      if (nav?.clipboard?.writeText) { await nav.clipboard.writeText(message); return "copied"; }
      return "failed";
    }
    await Share.share({ message });
    return "shared";
  } catch (e: any) {
    // Closing the share sheet isn't a failure
    return e?.name === "AbortError" ? "shared" : "failed";
  }
}

export const fmtShortDate = (ymd: string) =>
  new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
