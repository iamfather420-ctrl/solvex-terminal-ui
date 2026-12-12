import { useEffect, useRef } from "react";
import { Bell, Check, Inbox, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

const statuses = ["NEW", "REVIEWING", "CLOSED", "SPAM"] as const;
type Inquiry = { id: string; name: string; email: string; inquiryType: string; message: string; status: typeof statuses[number]; readAt: string | null; createdAt: string };
type AdminNotification = { id: string; name: string; inquiryType: string; createdAt: string; readAt: string | null };

export function AdminInquiryInbox() {
  const me = trpc.auth.me.useQuery();
  const utils = trpc.useUtils();
  const query = trpc.adminInbox.list.useQuery(undefined, {
    refetchInterval: 15000,
    refetchIntervalInBackground: true,
    retry: 1,
  });
  const update = trpc.adminInbox.update.useMutation({
    onSuccess: async () => {
      await utils.adminInbox.list.invalidate();
      toast.success("Inquiry updated.");
    },
    onError: () => toast.error("The inquiry could not be updated."),
  });
  const previousUnread = useRef<number | null>(null);
  const unreadCount = query.data?.unreadCount ?? 0;

  useEffect(() => {
    if (previousUnread.current !== null && unreadCount > previousUnread.current) {
      const added = unreadCount - previousUnread.current;
      toast.info(added === 1 ? "New SOLVEX business inquiry received." : `${added} new SOLVEX business inquiries received.`);
    }
    previousUnread.current = unreadCount;
  }, [unreadCount]);

  if (me.data?.role !== "admin") return null;

  const inquiries = (query.data?.inquiries ?? []) as Inquiry[];
  const notifications = (query.data?.notifications ?? []) as AdminNotification[];

  return (
    <section className="panel admin-inquiry-inbox" aria-label="Owner business inquiry inbox">
      <div className="panel-topline">
        <div className="panel-title">
          <span className="panel-index">ADMIN</span>
          <Inbox size={16} />
          <span>BUSINESS INQUIRY INBOX</span>
        </div>
        <span className="admin-inbox-unread"><Bell size={13} /> {unreadCount} UNREAD</span>
      </div>
      <div className="admin-inbox-toolbar">
        <p>Private to the verified SOLVEX owner/admin account. Notifications are delivered inside this site; no email delivery is required.</p>
        <button type="button" className="uarefake-header-button" onClick={() => void query.refetch()} disabled={query.isFetching}>
          <RefreshCw size={13} /> {query.isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {query.isLoading && <p className="status-text">Loading private inquiry inbox…</p>}
      {query.error && <p className="status-text status-blocked" role="alert">Admin inbox is unavailable. Confirm the owner session and backend deployment.</p>}
      {!query.isLoading && !query.error && inquiries.length === 0 && (
        <div className="admin-inbox-empty"><Inbox size={22} /><strong>No business inquiries yet</strong><span>New public form submissions will appear here automatically.</span></div>
      )}

      <div className="admin-inquiry-list">
        {inquiries.map((inquiry) => (
          <article className="admin-inquiry-card" key={inquiry.id}>
            <div className="admin-inquiry-heading">
              <div>
                <strong>{inquiry.name}</strong>
                <span>{inquiry.email}</span>
              </div>
              <span className={inquiry.readAt ? "admin-inquiry-read" : "admin-inquiry-new"}>
                {inquiry.readAt ? "READ" : "NEW NOTIFICATION"}
              </span>
            </div>
            <div className="admin-inquiry-meta">
              <span>{inquiry.inquiryType}</span>
              <span>{new Date(inquiry.createdAt).toLocaleString()}</span>
            </div>
            <p className="admin-inquiry-message">{inquiry.message}</p>
            <div className="admin-inquiry-actions">
              <label>
                <span className="sr-only">Inquiry status</span>
                <select
                  value={inquiry.status}
                  disabled={update.isPending}
                  onChange={(event) => update.mutate({ id: inquiry.id, status: event.target.value as typeof statuses[number], markRead: true })}
                >
                  {statuses.map(status => <option key={status} value={status}>{status}</option>)}
                </select>
              </label>
              {!inquiry.readAt && (
                <button type="button" className="uarefake-header-button" disabled={update.isPending} onClick={() => update.mutate({ id: inquiry.id, markRead: true })}>
                  <Check size={13} /> Mark read
                </button>
              )}
            </div>
          </article>
        ))}
      </div>

      {notifications.length > 0 && (
        <details className="admin-notification-history">
          <summary>Notification history ({notifications.length})</summary>
          <ul>
            {notifications.map(notification => (
              <li key={notification.id}>
                <span>{notification.name} · {notification.inquiryType}</span>
                <time>{new Date(notification.createdAt).toLocaleString()}</time>
                <small>{notification.readAt ? "Read" : "Unread"}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
