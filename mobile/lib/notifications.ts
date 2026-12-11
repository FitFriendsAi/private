import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import type { Notice } from "@shared/notifications";

export const NOTICES_KEY = "/api/notifications";

/** Unread notification count, checked every minute. */
export function useUnreadNotices() {
  const { data } = useQuery<{ count: number }>({
    queryKey: [NOTICES_KEY, "unread"],
    queryFn: () => apiRequest("GET", "/api/notifications/unread"),
    refetchInterval: 60_000,
  });
  return data?.count ?? 0;
}

export function useNotices() {
  return useQuery<Notice[]>({ queryKey: [NOTICES_KEY], queryFn: () => apiRequest("GET", "/api/notifications") });
}

/** Marks everything read (the list keeps showing which were new this visit). */
export function useMarkNoticesRead() {
  const qc = useQueryClient();
  return async () => {
    await apiRequest("POST", "/api/notifications/read").catch(() => {});
    qc.setQueryData([NOTICES_KEY, "unread"], { count: 0 });
  };
}
