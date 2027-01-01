import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import {
  notificationQueryKeys,
  notificationsQueryOptions,
  unreadNotificationCountQueryOptions,
} from "../lib/community/notificationQueries";
import { markNotificationsRead, type UserNotification } from "../lib/community/notifications";
import { getErrorMessage } from "../utils/errors";
import { useNotificationNavigation } from "./useNotificationNavigation";

export const useNotificationInbox = ({
  isAuthenticated,
  username,
  listOpen = true,
  pollUnread = false,
}: {
  isAuthenticated: boolean;
  username: string | undefined;
  listOpen?: boolean;
  pollUnread?: boolean;
}) => {
  const queryClient = useQueryClient();
  const navigateToNotification = useNotificationNavigation();
  const viewerKey = isAuthenticated ? (username ?? "authenticated") : "anonymous";
  const list = useQuery({
    ...notificationsQueryOptions(viewerKey),
    enabled: isAuthenticated && listOpen,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  const unread = useQuery({
    ...unreadNotificationCountQueryOptions(viewerKey),
    enabled: isAuthenticated && pollUnread,
  });
  const markReadMutation = useMutation({
    mutationFn: markNotificationsRead,
    onMutate: () =>
      queryClient.cancelQueries({ queryKey: notificationQueryKeys.unreadCount(viewerKey) }),
    onSuccess: (result) => {
      queryClient.setQueryData(notificationQueryKeys.list(viewerKey), result);
      queryClient.setQueryData(notificationQueryKeys.unreadCount(viewerKey), result.unreadCount);
    },
  });

  const openedFor = useRef<string | null>(null);
  const { mutate: markOnOpen } = markReadMutation;
  useEffect(() => {
    if (!isAuthenticated || !listOpen) {
      openedFor.current = null;
      return;
    }
    if (openedFor.current === viewerKey || list.isFetching || !list.data) return;
    // Only acknowledge the opening, never a later refresh while the inbox is visible.
    openedFor.current = viewerKey;
    if (list.data.unreadCount > 0) markOnOpen([]);
  }, [isAuthenticated, listOpen, viewerKey, list.isFetching, list.data, markOnOpen]);

  const markRead = async (ids: number[] = []): Promise<void> => {
    if (!isAuthenticated || markReadMutation.isPending) return;
    try {
      await markReadMutation.mutateAsync(ids);
    } catch {
      // The caller renders the mutation error from this hook.
    }
  };

  const openNotification = async (
    notification: UserNotification,
    beforeNavigate?: () => void,
  ): Promise<void> => {
    if (!notification.read_at) await markRead([notification.id]);
    beforeNavigate?.();
    navigateToNotification(notification);
  };

  const error = list.error ?? markReadMutation.error;
  return {
    notifications: list.data?.notifications ?? [],
    unreadCount: unread.data ?? list.data?.unreadCount ?? 0,
    loading: list.isFetching,
    marking: markReadMutation.isPending,
    error: error ? getErrorMessage(error, "Unable to update notifications.") : "",
    markRead,
    openNotification,
  };
};
