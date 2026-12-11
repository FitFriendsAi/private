import { Platform, Share } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { postHeadline, type Audience, type FeedPost } from "@shared/posts";

export const FEED_KEY = "/api/feed";

/** Which list of posts: the people you follow, everyone's public posts, or one person's posts. */
export type FeedSource = "following" | "everyone" | { authorId: number };

/** Cache key; every feed list starts with FEED_KEY so they can be updated together. */
export const feedKey = (src: FeedSource = "following") =>
  src === "following" ? [FEED_KEY] : src === "everyone" ? [FEED_KEY, "everyone"] : [FEED_KEY, "author", src.authorId];

const feedUrl = (src: FeedSource, before?: number) =>
  `/api/feed?limit=30${typeof src === "object" ? `&author=${src.authorId}` : `&scope=${src}`}${before ? `&before=${before}` : ""}`;

/** For the viewer's address: `?from=` */
export const sourceParam = (src: FeedSource) => (typeof src === "object" ? `author-${src.authorId}` : src);
export const sourceFromParam = (v?: string | string[]): FeedSource => {
  const s = Array.isArray(v) ? v[0] : v;
  if (s === "everyone") return "everyone";
  const m = s?.match(/^author-(\d+)$/);
  return m ? { authorId: Number(m[1]) } : "following";
};

export function useFeed(src: FeedSource = "following") {
  return useQuery<FeedPost[]>({
    queryKey: feedKey(src),
    queryFn: () => apiRequest("GET", feedUrl(src), undefined, 20_000),
  });
}

/** Older posts after the last one shown. */
export async function loadMore(qc: ReturnType<typeof useQueryClient>, current: FeedPost[], src: FeedSource = "following") {
  const last = current[current.length - 1];
  if (!last) return 0;
  const more = await apiRequest<FeedPost[]>("GET", feedUrl(src, last.id), undefined, 20_000);
  qc.setQueryData<FeedPost[]>(feedKey(src), (old) => {
    const seen = new Set((old ?? []).map(p => p.id));
    return [...(old ?? []), ...more.filter(p => !seen.has(p.id))];
  });
  return more.length;
}

/** Takes a deleted post out of every cached list. */
export function dropPost(qc: ReturnType<typeof useQueryClient>, id: number) {
  qc.setQueriesData<FeedPost[]>({ queryKey: [FEED_KEY] }, old => old?.filter(p => p.id !== id));
}

/** Writes a changed post into the cached feed (and its own cache entry). */
function patchPost(qc: ReturnType<typeof useQueryClient>, id: number, patch: Partial<FeedPost>) {
  qc.setQueriesData<FeedPost[]>({ queryKey: [FEED_KEY] }, (old) => old?.map(p => (p.id === id ? { ...p, ...patch } : p)));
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

/** The author changes who can see a post. */
export function useSetAudience() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ post, audience }: { post: FeedPost; audience: Audience }) => apiRequest<FeedPost>("PATCH", `/api/posts/${post.id}`, { audience }),
    onMutate: ({ post, audience }) => patchPost(qc, post.id, { audience }),
    onError: (_e, { post }) => patchPost(qc, post.id, { audience: post.audience }),
    onSettled: () => qc.invalidateQueries({ queryKey: [FEED_KEY, "everyone"] }),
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
