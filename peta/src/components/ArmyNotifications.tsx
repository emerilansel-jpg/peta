import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, DollarSign, Info, Gift, Zap, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';

// Army-side notification surface. Rows live in public.notifications with
// target_role='user'; RLS scopes reads to the signed-in user. Writers:
// tg_notify_assignment_result (approve/reject/auto-cancel) and the monthly
// guarantee engine. Polling (no realtime hook) keeps this dependency-light.
interface ArmyNotification {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

const STYLE_BY_TYPE: Record<string, { icon: ComponentType<{ size?: number }>; cls: string }> = {
  credit: { icon: DollarSign, cls: 'bg-emerald-100 text-emerald-600' },
  payment: { icon: Wallet, cls: 'bg-emerald-100 text-emerald-600' },
  general: { icon: Info, cls: 'bg-slate-100 text-slate-600' },
  monthly_guarantee: { icon: Gift, cls: 'bg-amber-100 text-amber-600' },
  first_order_nudge: { icon: Zap, cls: 'bg-primary/10 text-primary' },
  reengagement: { icon: Zap, cls: 'bg-primary/10 text-primary' },
  balance_reminder: { icon: DollarSign, cls: 'bg-emerald-100 text-emerald-600' },
};

function formatRelative(iso: string): string {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  if (m < 1440) return `${Math.floor(m / 60)} jam lalu`;
  if (m < 10080) return `${Math.floor(m / 1440)} hari lalu`;
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

export function ArmyNotifications() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const { data: notifications = [] } = useQuery({
    queryKey: ['armyNotifications'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('id,type,title,body,link,is_read,created_at')
        .eq('target_role', 'user')
        .order('created_at', { ascending: false })
        .limit(15);
      if (error) throw error;
      return (data || []) as ArmyNotification[];
    },
    enabled: open, // fetch lazily — bell only matters once opened
    refetchInterval: 120_000,
  });

  const { data: unreadCount = 0 } = useQuery({
    queryKey: ['armyNotificationsUnread'],
    queryFn: async () => {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('target_role', 'user')
        .eq('is_read', false);
      if (error) return 0;
      return count || 0;
    },
    refetchInterval: 120_000,
  });

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const markRead = async (id: number) => {
    await supabase.rpc('fn_mark_notification_read', { p_notification_id: id });
    queryClient.invalidateQueries({ queryKey: ['armyNotificationsUnread'] });
    queryClient.invalidateQueries({ queryKey: ['armyNotifications'] });
  };

  const markAll = async () => {
    await supabase.rpc('fn_mark_all_notifications_read', { p_target_role: 'user' });
    queryClient.invalidateQueries({ queryKey: ['armyNotificationsUnread'] });
    queryClient.invalidateQueries({ queryKey: ['armyNotifications'] });
  };

  const item = (n: ArmyNotification) => {
    const s = STYLE_BY_TYPE[n.type] || STYLE_BY_TYPE.general;
    const Icon = s.icon;
    const inner = (
      <div className={`px-4 py-3 flex gap-3 hover:bg-light ${!n.is_read ? 'bg-primary/5' : ''}`}>
        <div className={`w-8 h-8 rounded-lg ${s.cls} flex items-center justify-center shrink-0`}>
          <Icon size={14} />
        </div>
        <div className="flex-1 min-w-0">
          <p className={`text-sm text-dark truncate ${!n.is_read ? 'font-extrabold' : 'font-semibold'}`}>
            {n.title}
          </p>
          {n.body && <p className="text-xs text-muted truncate mt-0.5">{n.body}</p>}
          <p className="text-[10px] text-muted/70 mt-1">{formatRelative(n.created_at)}</p>
        </div>
        {!n.is_read && <span className="w-2 h-2 rounded-full bg-primary mt-2 shrink-0" />}
      </div>
    );
    return n.link ? (
      <Link key={n.id} to={n.link} onClick={() => { if (!n.is_read) void markRead(n.id); setOpen(false); }}>
        {inner}
      </Link>
    ) : (
      <button key={n.id} className="w-full text-left" onClick={() => { if (!n.is_read) void markRead(n.id); }}>
        {inner}
      </button>
    );
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative p-2 rounded-lg text-muted hover:bg-light"
        aria-label="Notifikasi"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] grid place-items-center text-[9px] font-extrabold text-white rounded-full px-1 bg-danger">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-2xl ring-1 ring-border z-50 max-h-[70vh] flex flex-col">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h3 className="font-extrabold text-dark text-sm">Notifikasi</h3>
            {unreadCount > 0 && (
              <button onClick={() => void markAll()} className="text-xs font-bold text-primary hover:underline">
                Tandai semua dibaca
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="p-6 text-center">
                <Check size={22} className="mx-auto text-success mb-1" />
                <p className="text-sm font-bold text-dark">Udah lengkap!</p>
                <p className="text-xs text-muted mt-0.5">Belum ada notifikasi buat kamu.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">{notifications.map(item)}</ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
