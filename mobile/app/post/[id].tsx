/**
 * Full-screen post viewer. Swipe up and down between posts in the feed; tap
 * the sides (or swipe sideways) to move through a post's photos and stats
 * cards, shown as bars along the top. Like, comment and share on the right.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  View, Text, Pressable, ScrollView, Modal, TextInput, ActivityIndicator, PanResponder,
  Platform, useWindowDimensions, KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { X, Heart, MessageCircle, Send, MoreHorizontal, Trash2, ArrowUp, Globe, Users, Flag, Ban, ImageDown, Type } from "lucide-react-native";
import { canMakeStory, shareStory } from "@/lib/storyCard";
import { apiRequest } from "@/lib/api";
import { dropPost, loadMore, setCommentCount, sharePost, sourceFromParam, useFeed, useLike, useSetAudience } from "@/lib/posts";
import { PersonAvatar } from "@/components/social";
import { SlideView, slidesFor } from "@/components/feed/PostSlides";
import { ReportSheet, SheetRow, SHEET_BG, confirmBlock, useBlock } from "@/components/feed/Moderation";
import { Mentioned, MentionSuggest } from "@/components/feed/Mentions";
import { postHeadline, timeAgo, MAX_COMMENT, type Audience, type FeedPost, type PostComment } from "@shared/posts";

const WHITE = "#FFFFFF";
const DIM = "rgba(255,255,255,0.65)";
const LIKE_RED = "#FF3B5C";
const web = Platform.OS === "web";

export default function PostViewer() {
  const router = useRouter();
  const qc = useQueryClient();
  const { height: H, width: W } = useWindowDimensions();
  const params = useLocalSearchParams<{ id: string; from?: string }>();
  const id = Number(params.id);
  // Swipe through the list the post was opened from
  const src = useMemo(() => sourceFromParam(params.from), [params.from]);
  const feed = useFeed(src);
  // Decided once: page through the cached list if the post is in it, else load it alone.
  // (Keeps paging the list after the opened post is deleted, reported or blocked.)
  const [fromList, setFromList] = useState<boolean | null>(null);
  useEffect(() => {
    if (fromList === null && !feed.isLoading) setFromList(!!feed.data?.some(p => p.id === id));
  }, [fromList, feed.isLoading, feed.data, id]);
  const inFeed = fromList === true;
  const single = useQuery<FeedPost>({
    queryKey: ["/api/posts", id],
    queryFn: () => apiRequest("GET", `/api/posts/${id}`),
    enabled: fromList === false && id > 0,
  });
  const list = useMemo(() => (inFeed ? feed.data ?? [] : single.data ? [single.data] : []), [inFeed, feed.data, single.data]);
  const start = Math.max(0, list.findIndex(p => p.id === id));
  const [page, setPage] = useState(start);
  const [comments, setComments] = useState<FeedPost | null>(null);
  const scroller = useRef<ScrollView>(null);
  const placed = useRef(false);
  const loading = useRef(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/friends" as any));

  // Open at the tapped post
  useEffect(() => {
    if (placed.current || !list.length) return;
    placed.current = true;
    setPage(start);
    requestAnimationFrame(() => scroller.current?.scrollTo({ y: start * H, animated: false }));
  }, [list.length, start, H]);

  // Everything in the list was removed: nothing left to show
  const hadPosts = useRef(false);
  useEffect(() => {
    if (list.length) hadPosts.current = true;
    else if (hadPosts.current) close();
  }, [list.length]);

  // Fetch older posts near the end
  useEffect(() => {
    if (!inFeed || loading.current || page < list.length - 3) return;
    loading.current = true;
    loadMore(qc, list, src).finally(() => { loading.current = false; });
  }, [page, list, inFeed, qc, src]);

  if (!list.length) {
    return (
      <View style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center", gap: 14 }}>
        {fromList === null || feed.isLoading || single.isLoading
          ? <ActivityIndicator color={WHITE} />
          : <Text style={{ fontFamily: "Sora-Medium", fontSize: 14, color: DIM }}>This post isn't available.</Text>}
        <Pressable onPress={close} style={{ position: "absolute", top: 50, right: 16 }} hitSlop={10}><X size={26} color={WHITE} /></Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <ScrollView
        ref={scroller}
        pagingEnabled
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={e => { const p = Math.round(e.nativeEvent.contentOffset.y / H); if (p !== page) setPage(p); }}
        style={web ? ({ scrollSnapType: "y mandatory" } as any) : undefined}
      >
        {list.map((p, i) => (
          <View key={p.id} style={[{ height: H, width: W }, web ? ({ scrollSnapAlign: "start", scrollSnapStop: "always" } as any) : null]}>
            {Math.abs(i - page) <= 1 && (
              <PostPage post={p} active={i === page} onClose={close} onComments={() => setComments(p)}
                hint={i === start && i < list.length - 1 && list.length > 1} />
            )}
          </View>
        ))}
      </ScrollView>
      {comments && <CommentsSheet post={comments} onClose={() => setComments(null)} />}
    </View>
  );
}

function PostPage({ post, active, onClose, onComments, hint }: {
  post: FeedPost; active: boolean; onClose: () => void; onComments: () => void; hint: boolean;
}) {
  const router = useRouter();
  const openAuthor = () => { onClose?.(); router.push((post.mine ? "/(tabs)/profile" : `/user/${post.author.id}`) as any); };
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const like = useLike();
  const slides = useMemo(() => slidesFor(post), [post]);
  const [index, setIndex] = useState(0);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reporting, setReporting] = useState(false);
  const audience = useSetAudience();
  const block = useBlock();
  const first = post.author.name.split(" ")[0];
  const reported = () => {
    dropPost(qc, post.id);
    qc.removeQueries({ queryKey: ["/api/posts", post.id], exact: true });
  };
  const [note, setNote] = useState("");
  const [shareMenu, setShareMenu] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const go = (d: number) => setIndex(i => Math.max(0, Math.min(slides.length - 1, i + d)));

  const del = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/posts/${post.id}`),
    onSuccess: () => {
      dropPost(qc, post.id);
      setMenu(false);
      onClose();
    },
  });

  // Sideways swipes move between slides
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_e, g) => { if (g.dx < -40) go(1); else if (g.dx > 40) go(-1); },
  })).current;

  // Arrow keys on the web
  useEffect(() => {
    if (!web || !active || typeof document === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, slides.length]);

  const flash = (t: string) => { setNote(t); setTimeout(() => setNote(""), 2000); };
  const shareText = async () => {
    setShareMenu(false);
    const r = await sharePost(post);
    if (r !== "shared") flash(r === "copied" ? "Copied to clipboard" : "Couldn't share");
  };
  const story = async () => {
    setShareMenu(false);
    const r = await shareStory(post);
    if (r !== "shared") flash(r === "downloaded" ? "Saved the image" : "Couldn't make the image");
  };
  // Automatic posts can go out as a story image too
  const share = () => (canMakeStory(post) ? setShareMenu(true) : shareText());

  // A text-only post already shows its words on the slide
  const caption = post.kind !== "manual" ? postHeadline(post) : post.photos.length ? post.body : null;
  const top = insets.top + 10;

  return (
    <View style={{ flex: 1 }} {...pan.panHandlers}>
      {/* The slide, with tap zones: left goes back, right goes forward */}
      <View style={{ flex: 1, justifyContent: "center" }}>
        <SlideView slide={slides[index]} post={post} />
      </View>
      <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row" }}>
        <Pressable style={{ flex: 35 }} onPress={() => go(-1)} accessibilityLabel="Previous" />
        <Pressable style={{ flex: 65 }} onPress={() => go(1)} accessibilityLabel="Next" />
      </View>

      {/* Top: one bar per slide, then the author */}
      <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, paddingTop: top, paddingHorizontal: 12, gap: 12, backgroundColor: "rgba(0,0,0,0.25)", paddingBottom: 10 }}>
        {slides.length > 1 && (
          <View pointerEvents="none" style={{ flexDirection: "row", gap: 4 }}>
            {slides.map((_, i) => (
              <View key={i} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= index ? WHITE : "rgba(255,255,255,0.3)" }} />
            ))}
          </View>
        )}
        <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable onPress={openAuthor} hitSlop={6} accessibilityLabel={`${post.author.name}'s profile`}>
            <PersonAvatar person={post.author} size={34} />
          </Pressable>
          <View pointerEvents="none" style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: WHITE }} numberOfLines={1}>{post.author.name}</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <Text style={{ fontFamily: "Sora", fontSize: 11, color: DIM }}>{timeAgo(post.createdAt)} ·</Text>
              {post.audience === "everyone" ? <Globe size={11} color={DIM} /> : <Users size={11} color={DIM} />}
            </View>
          </View>
          <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityLabel="More" style={{ padding: 4 }}>
            <MoreHorizontal size={22} color={WHITE} />
          </Pressable>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close" style={{ padding: 4 }}>
            <X size={24} color={WHITE} />
          </Pressable>
        </View>
      </View>

      {/* Right: like, comment, share */}
      <View style={{ position: "absolute", right: 10, bottom: insets.bottom + 110, alignItems: "center", gap: 18 }}>
        <SideButton onPress={() => like.mutate(post)} label={post.liked ? "Unlike" : "Like"} count={post.likes}>
          <Heart size={30} color={post.liked ? LIKE_RED : WHITE} fill={post.liked ? LIKE_RED : "transparent"} strokeWidth={post.liked ? 0 : 2} />
        </SideButton>
        <SideButton onPress={onComments} label="Comments" count={post.comments}>
          <MessageCircle size={29} color={WHITE} />
        </SideButton>
        <SideButton onPress={share} label="Share">
          <Send size={27} color={WHITE} />
        </SideButton>
      </View>

      {/* Bottom: caption */}
      <Pressable onPress={() => setExpanded(e => !e)}
        style={{ position: "absolute", left: 0, right: 70, bottom: 0, paddingLeft: 16, paddingRight: 8, paddingTop: 18, paddingBottom: insets.bottom + 26, backgroundColor: "rgba(0,0,0,0.35)" }}>
        <Text onPress={openAuthor} style={{ fontFamily: "Sora-Bold", fontSize: 14, color: WHITE, marginBottom: 4, alignSelf: "flex-start" }}>{post.author.name}</Text>
        {caption ? <Text style={{ fontFamily: "Sora", fontSize: 14, color: WHITE, lineHeight: 20 }} numberOfLines={expanded ? 12 : 2}>{post.kind === "manual" ? <Mentioned text={caption} /> : caption}</Text> : null}
        {hint && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 }}>
            <ArrowUp size={13} color={DIM} />
            <Text style={{ fontFamily: "Sora", fontSize: 11, color: DIM }}>Swipe up for the next post</Text>
          </View>
        )}
      </Pressable>

      {note ? (
        <View pointerEvents="none" style={{ position: "absolute", top: "45%", alignSelf: "center", backgroundColor: "rgba(0,0,0,0.75)", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 }}>
          <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: WHITE }}>{note}</Text>
        </View>
      ) : null}

      <Modal visible={shareMenu} transparent animationType="fade" onRequestClose={() => setShareMenu(false)}>
        <Pressable onPress={() => setShareMenu(false)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} />
        <View style={{ backgroundColor: SHEET_BG, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 28, gap: 14 }}>
          <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: WHITE }}>Share</Text>
          <View>
            <SheetRow Icon={ImageDown} label="Story image (Instagram, TikTok…)" onPress={story} />
            <SheetRow Icon={Type} label="Text" onPress={shareText} />
          </View>
        </View>
      </Modal>

      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => { setMenu(false); setConfirmDelete(false); }}>
        <Pressable onPress={() => { setMenu(false); setConfirmDelete(false); }} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} />
        <View style={{ backgroundColor: SHEET_BG, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 28, gap: 14 }}>
          {!post.mine ? (
            <>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: WHITE }}>{post.author.name}</Text>
              <View>
                <SheetRow Icon={Flag} label="Report post" onPress={() => { setMenu(false); setReporting(true); }} />
                <SheetRow Icon={Ban} label={`Block ${first}`} danger onPress={() => confirmBlock(post.author.name, () =>
                  block.mutate(post.author.id, { onSuccess: () => { setMenu(false); onClose(); } }))} />
              </View>
              {block.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: LIKE_RED }}>{(block.error as Error).message}</Text>}
            </>
          ) : confirmDelete ? (
            <>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 18, color: WHITE }}>Delete this post?</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 14, color: DIM, lineHeight: 20 }}>
                It's removed for everyone, with its likes and comments. {post.kind !== "manual" ? "Your workouts and badges aren't touched." : ""}
              </Text>
              {del.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: LIKE_RED }}>{(del.error as Error).message}</Text>}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Pressable onPress={() => setConfirmDelete(false)} style={{ flex: 1, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", paddingVertical: 13, alignItems: "center" }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: WHITE }}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => del.mutate()} disabled={del.isPending}
                  style={{ flex: 1, flexDirection: "row", gap: 8, justifyContent: "center", borderRadius: 999, backgroundColor: LIKE_RED, paddingVertical: 13, alignItems: "center" }}>
                  {del.isPending ? <ActivityIndicator color={WHITE} /> : <><Trash2 size={16} color={WHITE} /><Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: WHITE }}>Delete</Text></>}
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: WHITE }}>Who can see this</Text>
              <AudiencePicker value={post.audience} onChange={a => a !== post.audience && audience.mutate({ post, audience: a })} />
              {audience.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 13, color: LIKE_RED }}>{(audience.error as Error).message}</Text>}
              <Pressable onPress={() => setConfirmDelete(true)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14, marginTop: 4, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)", opacity: pressed ? 0.6 : 1 })}>
                <Trash2 size={18} color={LIKE_RED} />
                <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 15, color: LIKE_RED }}>Delete post</Text>
              </Pressable>
            </>
          )}
        </View>
      </Modal>
      {reporting && <ReportSheet target={{ postId: post.id }} what="post" onClose={() => setReporting(false)} onReported={reported} />}
    </View>
  );
}

const AUDIENCES: { key: Audience; label: string; sub: string; Icon: typeof Globe }[] = [
  { key: "everyone", label: "Everyone", sub: "Anyone on Balunce", Icon: Globe },
  { key: "followers", label: "Followers", sub: "Only people who follow you", Icon: Users },
];

function AudiencePicker({ value, onChange }: { value: Audience; onChange: (a: Audience) => void }) {
  return (
    <View style={{ gap: 8 }}>
      {AUDIENCES.map(({ key, label, sub, Icon }) => {
        const on = value === key;
        return (
          <Pressable key={key} onPress={() => onChange(key)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: on ? WHITE : "rgba(255,255,255,0.15)" }}>
            <Icon size={18} color={WHITE} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 14, color: WHITE }}>{label}</Text>
              <Text style={{ fontFamily: "Sora", fontSize: 12, color: DIM }}>{sub}</Text>
            </View>
            <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: WHITE, alignItems: "center", justifyContent: "center" }}>
              {on && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: WHITE }} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function SideButton({ onPress, label, count, children }: { onPress: () => void; label: string; count?: number; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityLabel={label} style={({ pressed }) => ({ alignItems: "center", gap: 4, opacity: pressed ? 0.6 : 1 })}>
      {children}
      {count !== undefined && (
        <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 12, color: WHITE }}>{count >= 1000 ? `${(count / 1000).toFixed(1)}K` : count}</Text>
      )}
    </Pressable>
  );
}

function CommentsSheet({ post, onClose }: { post: FeedPost; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const key = ["/api/posts", post.id, "comments"];
  const { data, isLoading } = useQuery<PostComment[]>({ queryKey: key, queryFn: () => apiRequest("GET", `/api/posts/${post.id}/comments`) });
  const [text, setText] = useState("");
  const [menuFor, setMenuFor] = useState<PostComment | null>(null);
  const [reportFor, setReportFor] = useState<PostComment | null>(null);
  const block = useBlock();
  const without = (keep: (c: PostComment) => boolean) => {
    const next = (qc.getQueryData<PostComment[]>(key) ?? []).filter(keep);
    qc.setQueryData(key, next);
    setCommentCount(qc, post.id, next.length);
  };
  const add = useMutation({
    mutationFn: () => apiRequest<PostComment[]>("POST", `/api/posts/${post.id}/comments`, { body: text }),
    onSuccess: (list) => { qc.setQueryData(key, list); setCommentCount(qc, post.id, list.length); setText(""); },
  });
  const remove = useMutation({
    mutationFn: (c: PostComment) => apiRequest("DELETE", `/api/post-comments/${c.id}`),
    onSuccess: (_r, c) => {
      const next = (data ?? []).filter(x => x.id !== c.id);
      qc.setQueryData(key, next);
      setCommentCount(qc, post.id, next.length);
    },
  });
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }} />
        <View style={{ maxHeight: "70%", backgroundColor: "#151515", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 16 }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingBottom: 12 }}>
            <Text style={{ flex: 1, fontFamily: "Sora-Bold", fontSize: 16, color: WHITE }}>Comments</Text>
            <Pressable onPress={onClose} hitSlop={10}><X size={20} color={DIM} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12, gap: 16 }}>
            {isLoading ? <ActivityIndicator color={WHITE} /> : !data?.length ? (
              <Text style={{ fontFamily: "Sora", fontSize: 13, color: DIM, textAlign: "center", paddingVertical: 24 }}>No comments yet. Say something nice.</Text>
            ) : data.map(c => (
              <View key={c.id} style={{ flexDirection: "row", gap: 10 }}>
                <PersonAvatar person={c.author} size={30} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: "Sora-SemiBold", fontSize: 13, color: WHITE }}>
                    {c.author.name} <Text style={{ fontFamily: "Sora", fontSize: 11, color: DIM }}>{timeAgo(c.createdAt)}</Text>
                  </Text>
                  <Text style={{ fontFamily: "Sora", fontSize: 14, color: WHITE, lineHeight: 20, marginTop: 2 }}><Mentioned text={c.body} /></Text>
                </View>
                {(c.mine || post.mine) && (
                  <Pressable onPress={() => remove.mutate(c)} hitSlop={8} accessibilityLabel="Delete comment"><Trash2 size={15} color={DIM} /></Pressable>
                )}
                {!c.mine && (
                  <Pressable onPress={() => setMenuFor(c)} hitSlop={8} accessibilityLabel="Comment options"><MoreHorizontal size={16} color={DIM} /></Pressable>
                )}
              </View>
            ))}
          </ScrollView>
          {add.isError && <Text style={{ fontFamily: "Sora-Medium", fontSize: 12, color: LIKE_RED, paddingHorizontal: 20 }}>{(add.error as Error).message}</Text>}
          <MentionSuggest text={text} onPick={setText} dark />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 14, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)" }}>
            <TextInput value={text} onChangeText={setText} placeholder="Add a comment…" placeholderTextColor={DIM} maxLength={MAX_COMMENT}
              onSubmitEditing={() => text.trim() && add.mutate()} returnKeyType="send"
              style={{ flex: 1, fontFamily: "Sora", fontSize: 14, color: WHITE, borderWidth: 1, borderColor: "rgba(255,255,255,0.2)", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 11 }} />
            <Pressable onPress={() => add.mutate()} disabled={!text.trim() || add.isPending} accessibilityLabel="Post comment"
              style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: text.trim() ? WHITE : "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" }}>
              {add.isPending ? <ActivityIndicator color="#000" /> : <ArrowUp size={18} color={text.trim() ? "#000" : DIM} />}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
      {menuFor && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setMenuFor(null)}>
          <Pressable onPress={() => setMenuFor(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }} />
          <View style={{ backgroundColor: SHEET_BG, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 28, gap: 14 }}>
            <Text style={{ fontFamily: "Sora-Bold", fontSize: 16, color: WHITE }} numberOfLines={2}>{menuFor.author.name}: "{menuFor.body}"</Text>
            <View>
              <SheetRow Icon={Flag} label="Report comment" onPress={() => { setReportFor(menuFor); setMenuFor(null); }} />
              <SheetRow Icon={Ban} label={`Block ${menuFor.author.name.split(" ")[0]}`} danger onPress={() => {
                const who = menuFor;
                confirmBlock(who.author.name, () => block.mutate(who.author.id, { onSuccess: () => { without(x => x.author.id !== who.author.id); setMenuFor(null); } }));
              }} />
            </View>
          </View>
        </Modal>
      )}
      {reportFor && (
        <ReportSheet target={{ postId: post.id, commentId: reportFor.id }} what="comment" onClose={() => setReportFor(null)}
          onReported={() => without(x => x.id !== reportFor.id)} />
      )}
    </Modal>
  );
}
