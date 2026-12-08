import React, { useEffect, useRef, useState } from 'react';
import { Bell, Check, Mail } from 'lucide-react';
import { NotificationDTO } from '../../shared/domain';

interface NotificationPopoverProps {
  role: 'OWNER' | 'FINDER';
  notifications: NotificationDTO[];
  onMarkRead: (id: string) => Promise<void>;
}

export const NotificationPopover: React.FC<NotificationPopoverProps> = ({
  role,
  notifications,
  onMarkRead,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Notifications (${unreadCount} unread)`}
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] transition hover:bg-[#F1F5F9]"
      >
        <Bell className="h-4 w-4 text-[#475569]" aria-hidden="true" />
        <span className="hidden sm:inline">Alerts</span>
        {unreadCount > 0 && (
          <span className="tabular-nums inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#1D4ED8] px-1.5 text-[11px] font-bold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`${role === 'OWNER' ? 'Owner' : 'Finder'} notifications`}
          className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] rounded-xl border border-[#CBD5E1] bg-white p-3 shadow-xl sm:w-96"
        >
          <div className="mb-2 flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#0F172A]">
              {role === 'OWNER' ? 'Owner Alerts' : 'Finder Alerts'}
            </span>
            <span className="tabular-nums text-xs text-[#475569]">
              {unreadCount} unread
            </span>
          </div>

          {notifications.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#475569]">
              No notifications for {role === 'OWNER' ? 'Owner' : 'Finder'} view yet.
            </p>
          ) : (
            <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={`rounded-lg border p-2.5 text-xs ${
                    n.read
                      ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                      : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#0F172A]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-[#0F172A]">{n.title}</div>
                    {n.channel === 'SIMULATED_EMAIL' && (
                      <span
                        title="Simulated external email/SMS dispatch"
                        className="inline-flex shrink-0 items-center gap-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#475569] ring-1 ring-[#E2E8F0]"
                      >
                        <Mail className="h-2.5 w-2.5" aria-hidden="true" />
                        Sim. Email
                      </span>
                    )}
                  </div>
                  <p className="mt-1 leading-relaxed text-[#475569]">{n.body}</p>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#475569]">
                    <span>{new Date(n.createdAt).toLocaleTimeString()}</span>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => void onMarkRead(n.id)}
                        className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Mark read
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
