import { Platform, Share } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { postHeadline, type FeedPost } from "@shared/posts";

export const FEED_KEY = "/api/feed";

export function useFeed() {
  return useQuery<FeedPost[]>({
    queryKey: [FEED_KEY],
    queryFn: () => apiRequest("GET", "/api/feed?limit=30", undefined, 20_000),
  });
}

/** Older posts after the last one shown. */
export async function loadMore(qc: ReturnType<typeof useQueryClient>, current: FeedPost[]) {
  const last = current[current.length - 1];
  if (!last) return 0;
  const more = await apiRequest<FeedPost[]>("GET", `/api/feed?limit=30&before=${last.id}`, undefined, 20_000);
  qc.setQueryData<FeedPost[]>([FEED_KEY], (old) => {
    const seen = new Set((old ?? []).map(p => p.id));
    return [...(old ?? []), ...more.filter(p => !seen.has(p.id))];
  });
  return more.length;
}

/** Writes a changed post into the cached feed (and its own cache entry). */
function patchPost(qc: ReturnType<typeof useQueryClient>, id: number, patch: Partial<FeedPost>) {
  qc.setQueryData<FeedPost[]>([FEED_KEY], (old) => old?.map(p => (p.id === id ? { ...p, ...patch } : p)));
  qc.setQueryData<FeedPost>(["/api/posts", id], (old) => (old ? { ...old, ...patch } : old));
}

export function useLike() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: FeedPost) => apiRequest<{ likes: number; liked: boolean }>("POST", `/api/posts/${p.id}/like`, { liked: !p.liked }),
    // Show the change straight away; settle on the server's count
    onMutate: (p) => patchPost(qc, p.id, { liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) }),
    onSuccess: (r, p) => patchPost(qc, p.id, r),
    onError: (_e, p) => patchPost(qc, p.id, { liked: p.liked, likes: p.likes }),
  });
}

export function setCommentCount(qc: ReturnType<typeof useQueryClient>, id: number, comments: number) {
  patchPost(qc, id, { comments });
}

export async function sharePost(p: FeedPost): Promise<"shared" | "copied" | "failed"> {
  const what = p.kind === "manual" ? (p.body ?? "a post") : postHeadline(p);
  const message = `${p.author.name} on Balunce: ${what}`;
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
    return e?.name === "AbortError" ? "shared" : "failed";
  }
}
