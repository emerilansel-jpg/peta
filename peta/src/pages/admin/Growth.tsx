import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  TrendingUp, Users, UserPlus, Filter, Download, Search, CheckCircle2,
  Copy, Plus, RefreshCw, BarChart2, Eye, Check, X, Phone,
  ChevronRight, Layers, MessageSquare, Award, Trash2, Pencil,
  ShieldCheck, Settings, Play
} from 'lucide-react';
import { Layout } from '../../components/Layout';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { CardSkeleton } from '../../components/Skeleton';
import { toast } from '../../components/Toast';
import {
  getGrowthOverview, getGrowthKpiSummary, getGrowthRollingKpiSummary, getUserActivityMonitoring, getRecruiterPerformance,
  getCampaigns, createCampaign, deleteCampaign, getInvitations, createInvitation,
  updateInvitation, getFollowupQueue, createFollowup, updateFollowup, getUserGrowthDetail,
  updateRecruiterInviteCode,
  getMonthlyGuaranteeConfig, updateMonthlyGuaranteeConfig,
  getMonthlyGuaranteeHistory, processMonthlyGuarantee,
  type MonthlyGuaranteeExecutionResult,
  type InvitationRow
} from '../../lib/api';

type TabKey = 'overview' | 'campaigns' | 'invitations' | 'users' | 'guarantee' | 'followups' | 'reports';

const formatDateTime = (iso: string | null | undefined) => {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const formatDate = (iso: string | null | undefined) => {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleDateString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  } catch {
    return iso;
  }
};

function exportToCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const escapeCsv = (val: any) => {
    if (val === null || val === undefined) return '""';
    const s = String(val).replace(/"/g, '""');
    return `"${s}"`;
  };
  const content = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => row.map(escapeCsv).join(',')),
  ].join('\r\n');

  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatRatePct(count: number, total: number): string {
  if (!total || total <= 0) return '0%';
  const pct = Math.round((count / total) * 1000) / 10;
  return `${pct}%`;
}

export function AdminGrowth() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  // Filters state
  const [dateRange, setDateRange] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [kpiPeriod, setKpiPeriod] = useState(() => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const year = parts.find((part) => part.type === 'year')?.value || '2026';
    const month = parts.find((part) => part.type === 'month')?.value || '01';
    return `${year}-${month}`;
  });
  const [activityKpiDays, setActivityKpiDays] = useState<7 | 14 | 30>(7);
  const [selectedCampaign, setSelectedCampaign] = useState<string>('all');
  const [selectedRecruiter, setSelectedRecruiter] = useState<string>('all');
  const [userSearch, setUserSearch] = useState('');
  const [userAcquisitionType, setUserAcquisitionType] = useState('all');
  const [userActivityStatus, setUserActivityStatus] = useState('all');
  const [userPage, setUserPage] = useState(0);

  // Invitation filters
  const [invStatus, setInvStatus] = useState('all');
  const [invSearch, setInvSearch] = useState('');

  // Modals state
  const [showCampaignModal, setShowCampaignModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showFollowupModal, setShowFollowupModal] = useState(false);
  const [selectedUserDetailId, setSelectedUserDetailId] = useState<string | null>(null);
  const [selectedInvitationDetail, setSelectedInvitationDetail] = useState<InvitationRow | null>(null);
  const [editingRecruiter, setEditingRecruiter] = useState<{ id: string; name: string; currentCode: string } | null>(null);
  const [newCodeInput, setNewCodeInput] = useState('');

  // Jaminan Bulanan state
  const defaultPrevPeriod = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }, []);
  const [guaranteePeriod, setGuaranteePeriod] = useState(defaultPrevPeriod);
  const [guaranteeResult, setGuaranteeResult] = useState<MonthlyGuaranteeExecutionResult | null>(null);
  const [showGuaranteeConfigModal, setShowGuaranteeConfigModal] = useState(false);
  const [guaranteeConfigForm, setGuaranteeConfigForm] = useState({
    amount: 20000,
    referralCode: 'INTERN',
    isActive: true,
  });

  // Forms state
  const [campaignForm, setCampaignForm] = useState({
    code: '', name: '', description: '', audience: '', recruiterId: '',
    startDate: '', endDate: '', status: 'active' as const,
  });

  const [inviteForm, setInviteForm] = useState({
    fullName: '', email: '', phone: '', campaignId: '', recruiterId: '',
    channel: 'whatsapp', source: '', notes: '', expiresInDays: 30,
  });

  const [followupForm, setFollowupForm] = useState({
    userId: '', invitationId: '', assignedTo: '', category: 'not_started' as const,
    notes: '', nextFollowupAt: '',
  });

  // Calculate start/end date filters
  const dateFilters = useMemo(() => {
    if (dateRange === 'all') return {};
    const end = new Date();
    const start = new Date();
    if (dateRange === '7d') start.setDate(start.getDate() - 7);
    if (dateRange === '30d') start.setDate(start.getDate() - 30);
    if (dateRange === '90d') start.setDate(start.getDate() - 90);
    return { startDate: start.toISOString(), endDate: end.toISOString() };
  }, [dateRange]);

  // Queries
  const { data: kpiSummary, isLoading: kpiLoading, isError: kpiError, refetch: refetchKpi } = useQuery({
    queryKey: ['growthKpiSummary', kpiPeriod],
    queryFn: () => getGrowthKpiSummary(kpiPeriod),
  });

  const { data: rollingKpi, isLoading: rollingKpiLoading, isError: rollingKpiError, refetch: refetchRollingKpi } = useQuery({
    queryKey: ['growthRollingKpi'],
    queryFn: getGrowthRollingKpiSummary,
  });

  const rollingKpiByDays = useMemo(
    () => new Map((rollingKpi?.periods || []).map((period) => [period.days, period])),
    [rollingKpi],
  );

  const { data: overview, isLoading: overviewLoading, isError: overviewError, refetch: refetchOverview } = useQuery({
    queryKey: ['growthOverview', dateFilters, selectedCampaign, selectedRecruiter],
    queryFn: () => getGrowthOverview({
      ...dateFilters,
      campaignId: selectedCampaign !== 'all' ? selectedCampaign : undefined,
      recruiterId: selectedRecruiter !== 'all' ? selectedRecruiter : undefined,
    }),
  });

  const { data: campaigns = [], isLoading: campaignsLoading, refetch: refetchCampaigns } = useQuery({
    queryKey: ['growthCampaigns'],
    queryFn: getCampaigns,
  });

  const { data: recruiters = [], refetch: refetchRecruiters } = useQuery({
    queryKey: ['growthRecruiters'],
    queryFn: getRecruiterPerformance,
  });

  const { data: userMonitoring, isLoading: usersLoading, refetch: refetchUsers } = useQuery({
    queryKey: ['growthUserMonitoring', userSearch, userAcquisitionType, userActivityStatus, selectedCampaign, selectedRecruiter, userPage],
    queryFn: () => getUserActivityMonitoring({
      search: userSearch,
      acquisitionType: userAcquisitionType !== 'all' ? userAcquisitionType : undefined,
      activityStatus: userActivityStatus !== 'all' ? userActivityStatus : undefined,
      campaignId: selectedCampaign !== 'all' ? selectedCampaign : undefined,
      recruiterId: selectedRecruiter !== 'all' ? selectedRecruiter : undefined,
      limit: 50,
      offset: userPage * 50,
    }),
    enabled: activeTab === 'users' || activeTab === 'reports',
  });

  const { data: invitationsData, isLoading: invLoading, refetch: refetchInvitations } = useQuery({
    queryKey: ['growthInvitations', selectedCampaign, selectedRecruiter, invStatus, invSearch],
    queryFn: () => getInvitations({
      campaignId: selectedCampaign !== 'all' ? selectedCampaign : undefined,
      recruiterId: selectedRecruiter !== 'all' ? selectedRecruiter : undefined,
      status: invStatus !== 'all' ? invStatus : undefined,
      search: invSearch,
    }),
    enabled: activeTab === 'invitations' || activeTab === 'reports',
  });

  const { data: followups = [], isLoading: followupsLoading, refetch: refetchFollowups } = useQuery({
    queryKey: ['growthFollowups'],
    queryFn: () => getFollowupQueue({}),
    enabled: activeTab === 'followups',
  });

  const { data: userDetail, isLoading: userDetailLoading } = useQuery({
    queryKey: ['growthUserDetail', selectedUserDetailId],
    queryFn: () => getUserGrowthDetail(selectedUserDetailId!),
    enabled: !!selectedUserDetailId,
  });

  const activityKpiPeriod = rollingKpiByDays.get(activityKpiDays);
  const activityKpiByUser = useMemo(
    () => new Map((activityKpiPeriod?.users || []).map((user) => [user.user_id, user])),
    [activityKpiPeriod],
  );
  // Mutations
  const createCampaignMutation = useMutation({
    mutationFn: () => createCampaign({
      campaignCode: campaignForm.code,
      campaignName: campaignForm.name,
      description: campaignForm.description,
      targetAudience: campaignForm.audience,
      assignedRecruiterId: campaignForm.recruiterId || undefined,
      startDate: campaignForm.startDate || undefined,
      endDate: campaignForm.endDate || undefined,
      status: campaignForm.status,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['growthCampaigns'] });
      toast.success('Campaign baru berhasil dibuat!');
      setShowCampaignModal(false);
      setCampaignForm({
        code: '', name: '', description: '', audience: '', recruiterId: '',
        startDate: '', endDate: '', status: 'active',
      });
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal membuat campaign'),
  });

  const deleteCampaignMutation = useMutation({
    mutationFn: (id: string) => deleteCampaign(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['growthCampaigns'] });
      queryClient.invalidateQueries({ queryKey: ['growthOverview'] });
      toast.success('Campaign berhasil dihapus');
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal menghapus campaign'),
  });

  const createInviteMutation = useMutation({
    mutationFn: () => createInvitation({
      fullName: inviteForm.fullName,
      email: inviteForm.email || undefined,
      phone: inviteForm.phone || undefined,
      campaignId: inviteForm.campaignId || undefined,
      recruiterId: inviteForm.recruiterId || undefined,
      channel: inviteForm.channel,
      source: inviteForm.source || undefined,
      notes: inviteForm.notes || undefined,
      expiresInDays: Number(inviteForm.expiresInDays || 30),
    }),
    onSuccess: (inv) => {
      queryClient.invalidateQueries({ queryKey: ['growthInvitations'] });
      queryClient.invalidateQueries({ queryKey: ['growthOverview'] });
      toast.success(`Undangan berhasil dibuat! ID: ${inv.invitation_code}`);
      setShowInviteModal(false);
      setInviteForm({
        fullName: '', email: '', phone: '', campaignId: '', recruiterId: '',
        channel: 'whatsapp', source: '', notes: '', expiresInDays: 30,
      });
      setSelectedInvitationDetail(inv);
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal membuat invitation'),
  });

  const updateInviteStatusMutation = useMutation({
    mutationFn: ({ id, status, sentAt }: { id: string; status: any; sentAt?: string }) =>
      updateInvitation(id, { status, ...(sentAt ? { sent_at: sentAt } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['growthInvitations'] });
      queryClient.invalidateQueries({ queryKey: ['growthOverview'] });
      toast.success('Status undangan diperbarui!');
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal update status'),
  });

  const createFollowupMutation = useMutation({
    mutationFn: () => createFollowup({
      userId: followupForm.userId || undefined,
      invitationId: followupForm.invitationId || undefined,
      assignedTo: followupForm.assignedTo,
      category: followupForm.category,
      notes: followupForm.notes,
      nextFollowupAt: followupForm.nextFollowupAt || undefined,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['growthFollowups'] });
      toast.success('Follow-up berhasil ditugaskan!');
      setShowFollowupModal(false);
      setFollowupForm({
        userId: '', invitationId: '', assignedTo: '', category: 'not_started',
        notes: '', nextFollowupAt: '',
      });
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal menambahkan follow-up'),
  });

  const updateFollowupMutation = useMutation({
    mutationFn: ({ id, status, notes }: { id: string; status: any; notes?: string }) =>
      updateFollowup(id, {
        followup_status: status,
        ...(notes ? { notes } : {}),
        contacted_at: status === 'contacted' ? new Date().toISOString() : undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['growthFollowups'] });
      toast.success('Status follow-up diperbarui!');
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal update follow-up'),
  });

  const updateCodeMutation = useMutation({
    mutationFn: ({ recruiterId, newCode }: { recruiterId: string; newCode: string }) =>
      updateRecruiterInviteCode(recruiterId, newCode),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['growthRecruiters'] });
      queryClient.invalidateQueries({ queryKey: ['growthOverview'] });
      toast.success(res.message || 'Kode undangan berhasil diubah!');
      setEditingRecruiter(null);
    },
    onError: (err: any) => {
      toast.error(err.message || 'Gagal mengubah kode undangan');
    },
  });

  const { data: guaranteeConfig, refetch: refetchGuaranteeConfig } = useQuery({
    queryKey: ['monthlyGuaranteeConfig'],
    queryFn: getMonthlyGuaranteeConfig,
  });

  const { data: guaranteeHistory, isLoading: guaranteeHistoryLoading, refetch: refetchGuaranteeHistory } = useQuery({
    queryKey: ['monthlyGuaranteeHistory', guaranteePeriod],
    queryFn: () => getMonthlyGuaranteeHistory(guaranteePeriod),
  });

  const executeGuaranteeMutation = useMutation({
    mutationFn: ({ period, dryRun }: { period: string; dryRun: boolean }) =>
      processMonthlyGuarantee(period, dryRun),
    onSuccess: (res, vars) => {
      setGuaranteeResult(res);
      queryClient.invalidateQueries({ queryKey: ['monthlyGuaranteeHistory'] });
      queryClient.invalidateQueries({ queryKey: ['growthOverview'] });
      if (vars.dryRun) {
        toast.success(`Simulasi Dry-Run periode ${res.period} selesai!`);
      } else {
        toast.success(`Jaminan Bulanan periode ${res.period} berhasil dieksekusi! ${res.summary.recipients_count} member menerima top-up.`);
      }
    },
    onError: (err: any) => toast.error(err.message || 'Gagal memproses jaminan bulanan'),
  });

  const updateGuaranteeConfigMutation = useMutation({
    mutationFn: (payload: { amount: number; referralCode: string; isActive: boolean }) =>
      updateMonthlyGuaranteeConfig(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monthlyGuaranteeConfig'] });
      toast.success('Konfigurasi Jaminan Bulanan berhasil diperbarui!');
      setShowGuaranteeConfigModal(false);
    },
    onError: (err: any) => toast.error(err.message || 'Gagal memperbarui konfigurasi'),
  });

  const ghinaRecruiter = useMemo(() => {
    return recruiters.find((r) =>
      (r.recruiter_name || '').toLowerCase().includes('ghina') ||
      (r.email || '').toLowerCase().includes('ghina')
    );
  }, [recruiters]);

  const adminRecruiter = useMemo(() => {
    return recruiters.find((r) =>
      r.role === 'admin' ||
      (r.recruiter_name || '').toLowerCase().includes('admin')
    );
  }, [recruiters]);

  const ghinaCode = ghinaRecruiter?.recruiter_code || 'GHINA';
  const adminCode = adminRecruiter?.recruiter_code || 'PETA';

  // Helpers
  const copyInviteLink = (token: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com';
    const link = `${origin}/register?ref=${token}`;
    navigator.clipboard.writeText(link);
    toast.success('Link undangan disalin ke clipboard!');
  };

  const openWhatsAppInvite = (inv: InvitationRow) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com';
    const link = `${origin}/register?ref=${inv.secure_token}`;
    const cleanPhone = (inv.phone || '').replace(/\D/g, '').replace(/^0/, '62');
    const msg = encodeURIComponent(
      `Halo ${inv.full_name}! 👋\n\nKamu diundang untuk bergabung dengan *PeTa (PenghasilanTambahan.com)* untuk menyelesaikan berbagai tugas berbayar (review, komentar, dll) dengan reward langsung cair ke saldo kamu.\n\nKlik tautan undangan khusus ini untuk mendaftar:\n${link}\n\nKode Undangan: ${inv.invitation_code}`
    );
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, '_blank');
  };

  // Status Badge Component
  const ActivityStatusBadge = ({ status }: { status: string }) => {
    switch (status) {
      case 'active':
        return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">● Active</span>;
      case 'at_risk':
        return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">▲ At Risk</span>;
      case 'inactive':
        return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">■ Inactive</span>;
      case 'logged_in_no_task':
        return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">○ No Task</span>;
      default:
        return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">◌ Not Started</span>;
    }
  };

  const OverviewKpiCards = () => (
    <Card className="p-4 bg-white border border-border">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">KPI Keaktifan Army</h3>
          <p className="text-[11px] text-muted mt-1">Rolling 7/14/30 hari · target 90% task weekday · semua akuisisi</p>
        </div>
        <span className="text-[10px] font-bold text-muted">Live</span>
      </div>
      {rollingKpiLoading ? (
        <p className="text-xs text-muted">Memuat KPI...</p>
      ) : rollingKpiError ? (
        <div className="flex items-center justify-between text-xs text-danger"><span>Gagal memuat KPI.</span><Button size="sm" variant="outline" onClick={() => refetchRollingKpi()}>Coba lagi</Button></div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[7, 14, 30].map((days) => {
            const period = rollingKpiByDays.get(days);
            const activeCount = period?.members_with_activity ?? 0;
            const totalCount = period?.total_members ?? 0;
            return (
              <div key={days} className="rounded-xl bg-light/70 border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-bold uppercase text-muted">{days} hari</p>
                  <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full">
                    Partisipasi {formatRatePct(activeCount, totalCount)}
                  </span>
                </div>
                <p className="text-xl font-black text-primary mt-1">{period?.average_kpi_percentage ?? 0}%</p>
                <p className="text-[10px] text-dark font-semibold">
                  {activeCount}/{totalCount} Army ikut · {period?.members_meeting_kpi ?? 0} capai ≥90%
                </p>
                <p className="text-[10px] text-muted mt-0.5">{period?.total_counted_tasks ?? 0} task dihitung</p>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );

  const AcquisitionBadge = ({ type }: { type: string }) => {
    switch (type) {
      case 'legacy':
        return <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-slate-200 text-slate-800">Legacy</span>;
      case 'invitation':
        return <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">Invitation</span>;
      default:
        return <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">Organic</span>;
    }
  };

  return (
    <Layout userRole="admin">
      <div className="max-w-7xl mx-auto pb-16">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="p-2 bg-primary/10 text-primary rounded-xl">
                <TrendingUp size={24} />
              </span>
              <h1 className="text-2xl font-black text-dark tracking-tight">Growth & User Performance</h1>
            </div>
            <p className="text-xs text-muted">
              Monitoring seluruh pengguna PeTa, performa recruitment Ghina & Admin, serta pipeline follow-up.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                refetchOverview();
                refetchKpi();
                refetchRollingKpi();
                refetchCampaigns();
                refetchRecruiters();
                refetchUsers();
                refetchInvitations();
                refetchFollowups();
                refetchGuaranteeConfig();
                refetchGuaranteeHistory();
              }}
              className="text-xs"
            >
              <RefreshCw size={14} className="mr-1.5" /> Refresh
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowCampaignModal(true)}
              className="text-xs"
            >
              <Plus size={14} className="mr-1.5" /> Campaign Baru
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowInviteModal(true)}
              className="text-xs"
            >
              <UserPlus size={14} className="mr-1.5" /> Undangan Khusus (VIP)
            </Button>
          </div>
        </div>

        {/* FAST RECRUITMENT CODES & BROADCAST SHARE */}
        <Card className="mb-6 p-4 bg-gradient-to-r from-purple-950 via-indigo-950 to-slate-900 text-white border-0 shadow-xl relative overflow-hidden rounded-3xl">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative z-10">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="px-2.5 py-0.5 rounded-full bg-purple-500/30 text-purple-200 text-[10px] font-black uppercase tracking-wider border border-purple-400/30">
                  ⚡ Rekrutmen Cepat (Tanpa Input Satu-Satu)
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-black tracking-tight text-white">
                Bagikan Kode atau Link Undangan
              </h3>
              <p className="text-xs text-purple-200/80 max-w-xl mt-1 leading-relaxed">
                Bagikan kode <b>{ghinaCode}</b> atau link di bawah ke grup WhatsApp / medsos. Siapapun yang mendaftar dengan kode ini otomatis tercatat di dashboard rekrutmen Ghina!
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Ghina Code Card */}
              <div className="bg-white/10 backdrop-blur-md p-3 rounded-2xl border border-white/20 flex items-center gap-3 shadow-md">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-purple-200 uppercase block tracking-wider">Kode Ghina</span>
                    {ghinaRecruiter && (
                      <button
                        onClick={() => {
                          setEditingRecruiter({ id: ghinaRecruiter.recruiter_id, name: 'Ghina', currentCode: ghinaCode });
                          setNewCodeInput(ghinaCode);
                        }}
                        className="text-purple-300 hover:text-white p-0.5 rounded hover:bg-white/10 transition-colors"
                        title="Ganti Kode Undangan Ghina"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                  </div>
                  <span className="text-base font-mono font-black tracking-wider text-yellow-300">{ghinaCode}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(ghinaCode);
                      toast.success(`Kode "${ghinaCode}" disalin!`);
                    }}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all"
                    title="Salin Kode"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    onClick={() => {
                      const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref=${ghinaCode}`;
                      navigator.clipboard.writeText(link);
                      toast.success('Link undangan Ghina disalin ke clipboard!');
                    }}
                    className="px-3 py-2 rounded-xl bg-white text-dark hover:bg-light text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all"
                    title="Salin Link"
                  >
                    <Copy size={13} /> Salin Link
                  </button>
                  <button
                    onClick={() => {
                      const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref=${ghinaCode}`;
                      const msg = encodeURIComponent(
                        `Halo teman-teman! 👋\n\nMau penghasilan tambahan modal HP? Yuk gabung ke *PeTa (PenghasilanTambahan.com)* untuk ngerjain tugas review & komentar berbayar.\n\nReward langsung cair ke saldo kamu!\n\nDaftar gratis lewat link khusus ini:\n${link}\n(atau masukkan Kode Undangan: *${ghinaCode}* saat daftar).\n\nAda bonus saldo pendaftaran langsung masuk! 💰`
                      );
                      window.open(`https://wa.me/?text=${msg}`, '_blank');
                    }}
                    className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition-all"
                    title="Share ke WhatsApp"
                  >
                    <Phone size={13} /> Share WA
                  </button>
                </div>
              </div>

              {/* Admin Code Card */}
              <div className="bg-white/5 p-3 rounded-2xl border border-white/10 flex items-center gap-2.5 text-xs">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-300 uppercase block">Kode Admin</span>
                    {adminRecruiter && (
                      <button
                        onClick={() => {
                          setEditingRecruiter({ id: adminRecruiter.recruiter_id, name: 'Admin', currentCode: adminCode });
                          setNewCodeInput(adminCode);
                        }}
                        className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-white/10 transition-colors"
                        title="Ganti Kode Undangan Admin"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                  </div>
                  <span className="text-sm font-mono font-bold text-white">{adminCode}</span>
                </div>
                <button
                  onClick={() => {
                    const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref=${adminCode}`;
                    navigator.clipboard.writeText(link);
                    toast.success('Link undangan Admin disalin!');
                  }}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold transition-all"
                  title="Salin Link Admin"
                >
                  <Copy size={13} />
                </button>
              </div>
            </div>
          </div>
        </Card>

        {/* Global Filter Bar */}
        <Card className="mb-6 p-3 bg-white border border-border shadow-sm">
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <span className="font-bold text-dark flex items-center gap-1 text-muted">
              <Filter size={13} /> Filter:
            </span>

            {/* Date Range */}
            <div className="flex items-center gap-1 bg-light p-1 rounded-lg">
              {(['all', '7d', '30d', '90d'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setDateRange(r)}
                  className={`px-2.5 py-1 rounded-md font-bold transition-all ${
                    dateRange === r ? 'bg-white text-primary shadow-xs' : 'text-muted hover:text-dark'
                  }`}
                >
                  {r === 'all' ? 'Semua Waktu' : r === '7d' ? '7 Hari' : r === '30d' ? '30 Hari' : '90 Hari'}
                </button>
              ))}
            </div>

            {/* Campaign Filter */}
            <select
              value={selectedCampaign}
              onChange={(e) => setSelectedCampaign(e.target.value)}
              className="bg-light border border-border rounded-lg px-2.5 py-1 text-xs font-semibold text-dark focus:ring-1 focus:ring-primary outline-none"
            >
              <option value="all">Semua Campaign</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.campaign_code} - {c.campaign_name}
                </option>
              ))}
            </select>

            {/* Recruiter Filter */}
            <select
              value={selectedRecruiter}
              onChange={(e) => setSelectedRecruiter(e.target.value)}
              className="bg-light border border-border rounded-lg px-2.5 py-1 text-xs font-semibold text-dark focus:ring-1 focus:ring-primary outline-none"
            >
              <option value="all">Semua Recruiter</option>
              {recruiters.map((r) => (
                <option key={r.recruiter_id} value={r.recruiter_id}>
                  {r.recruiter_name} ({r.role})
                </option>
              ))}
            </select>
          </div>
        </Card>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 border-b border-border mb-6 overflow-x-auto pb-1 text-xs font-extrabold scrollbar-none">
          {[
            { key: 'overview', label: 'Overview', icon: BarChart2 },
            { key: 'campaigns', label: `Campaigns (${campaigns.length})`, icon: Layers },
            { key: 'invitations', label: `Invitations (${invitationsData?.total ?? 0})`, icon: UserPlus },
            { key: 'users', label: `User Monitoring (${userMonitoring?.total ?? overview?.users.total ?? 0})`, icon: Users },
            { key: 'guarantee', label: 'Jaminan Bulanan', icon: ShieldCheck },
            { key: 'followups', label: `Follow-up Queue (${followups.filter((f) => f.followup_status === 'pending').length})`, icon: MessageSquare },
            { key: 'reports', label: 'Recruitment & Cohorts', icon: Award },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as TabKey)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-t-xl transition-all whitespace-nowrap border-b-2 ${
                  isActive
                    ? 'border-primary text-primary bg-primary/5'
                    : 'border-transparent text-muted hover:text-dark hover:bg-light/60'
                }`}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {overviewLoading ? (
              <CardSkeleton />
            ) : overview ? (
              <>
                {/* Total Army & Participation Rate Hero Summary */}
                {(() => {
                  const totalArmy = overview.participation?.total_army ?? overview.users.total ?? 0;
                  const p = overview.participation;
                  const active7d = p?.active_7d ?? rollingKpiByDays.get(7)?.members_with_activity ?? 0;
                  const active7dRate = p?.active_7d_rate ?? (totalArmy ? Math.round((active7d / totalArmy) * 1000) / 10 : 0);
                  const active14d = p?.active_14d ?? rollingKpiByDays.get(14)?.members_with_activity ?? overview.users.active ?? 0;
                  const active14dRate = p?.active_14d_rate ?? (totalArmy ? Math.round((active14d / totalArmy) * 1000) / 10 : 0);
                  const inactive14d = p?.inactive_14d ?? Math.max(0, totalArmy - active14d);
                  const inactive14dRate = p?.inactive_14d_rate ?? (totalArmy ? Math.round((inactive14d / totalArmy) * 1000) / 10 : 0);
                  const active30d = p?.active_30d ?? rollingKpiByDays.get(30)?.members_with_activity ?? 0;
                  const active30dRate = p?.active_30d_rate ?? (totalArmy ? Math.round((active30d / totalArmy) * 1000) / 10 : 0);
                  const activeMonth = p?.active_this_month ?? kpiSummary?.members_with_activity ?? 0;
                  const activeMonthRate = p?.active_this_month_rate ?? (totalArmy ? Math.round((activeMonth / totalArmy) * 1000) / 10 : 0);
                  const everAttempted = p?.ever_attempted ?? Math.max(0, totalArmy - overview.users.never_submitted_task);
                  const everAttemptedRate = p?.ever_attempted_rate ?? (totalArmy ? Math.round((everAttempted / totalArmy) * 1000) / 10 : 0);
                  const everSubmitted = p?.ever_submitted ?? everAttempted;
                  const everApproved = p?.ever_approved ?? 0;
                  const acq = p?.by_acquisition;

                  const rateCards = [
                    { label: 'Partisipasi 7 Hari', count: active7d, rate: active7dRate, sub: 'Kerjakan task 7h terakhir', barCls: 'bg-primary', cardCls: 'bg-light/70 border-border' },
                    { label: 'Partisipasi 14 Hari (Aktif)', count: active14d, rate: active14dRate, sub: 'Batas status aktif (≤14h)', barCls: 'bg-teal-500', cardCls: 'bg-teal-50/50 border-teal-200' },
                    { label: 'Partisipasi 30 Hari', count: active30d, rate: active30dRate, sub: 'Kerjakan task 30h terakhir', barCls: 'bg-emerald-500', cardCls: 'bg-light/70 border-border' },
                    { label: 'Partisipasi Bulan Ini', count: activeMonth, rate: activeMonthRate, sub: 'Bulan berjalan (WIB)', barCls: 'bg-blue-500', cardCls: 'bg-light/70 border-border' },
                    { label: 'Pernah Ikut Task', count: everAttempted, rate: everAttemptedRate, sub: `${everSubmitted} submit · ${everApproved} approve`, barCls: 'bg-purple-500', cardCls: 'bg-light/70 border-border' },
                  ];

                  const acqCards: Array<{ key: 'legacy' | 'invitation' | 'organic'; title: string; badgeCls: string; cardCls: string }> = [
                    { key: 'legacy', title: 'Legacy', badgeCls: 'bg-slate-200 text-slate-800', cardCls: 'bg-slate-50 border-slate-200' },
                    { key: 'invitation', title: 'Invitation (Ghina/Admin)', badgeCls: 'bg-purple-200 text-purple-900', cardCls: 'bg-purple-50/70 border-purple-200' },
                    { key: 'organic', title: 'Organic', badgeCls: 'bg-emerald-200 text-emerald-900', cardCls: 'bg-emerald-50/70 border-emerald-200' },
                  ];

                  return (
                    <Card className="p-4 sm:p-5 bg-white border border-border space-y-5">
                      {/* Top Hero Banner: Active Army vs Dynamic Total Army */}
                      <div className="rounded-2xl bg-gradient-to-br from-dark to-slate-800 text-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                              Army Aktif (≤14 Hari)
                            </p>
                            <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 tabular-nums">
                              {active14dRate}% aktif
                            </span>
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-400/25 tabular-nums">
                              {inactive14d} Tidak Aktif ({inactive14dRate}%)
                            </span>
                          </div>
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-4xl font-black tracking-tight text-emerald-300 tabular-nums">
                              {active14d}
                            </span>
                            <span className="text-xl font-extrabold text-white/75 tabular-nums">
                              / {totalArmy}
                            </span>
                            <span className="text-sm font-semibold text-white/80">
                              Total Army
                            </span>
                          </div>
                          <p className="text-xs text-white/70">
                            Hanya yang benar-benar kerjakan task ≤14 hari · Total bertambah otomatis saat Army baru join
                          </p>
                        </div>

                        <div className="lg:w-80 shrink-0 lg:border-l lg:border-white/10 lg:pl-5 pt-3 lg:pt-0 border-t border-white/10 lg:border-t-0 space-y-3">
                          <div>
                            <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums mb-1.5">
                              <span className="text-emerald-300">{active14d} Aktif (≤14h)</span>
                              <span className="text-rose-300">{inactive14d} Tidak Aktif (&gt;14h)</span>
                            </div>
                            <div className="w-full h-2 bg-rose-500/25 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-400 rounded-full transition-all"
                                style={{ width: `${Math.min(100, Math.max(0, active14dRate))}%` }}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                            <div className="rounded-lg bg-white/10 px-2 py-1.5">
                              <b className="block text-sm text-white tabular-nums">{overview.users.legacy}</b>
                              <span className="text-white/70">Legacy</span>
                            </div>
                            <div className="rounded-lg bg-white/10 px-2 py-1.5">
                              <b className="block text-sm text-white tabular-nums">{overview.users.invitation}</b>
                              <span className="text-white/70">Invited</span>
                            </div>
                            <div className="rounded-lg bg-white/10 px-2 py-1.5">
                              <b className="block text-sm text-white tabular-nums">{overview.users.organic}</b>
                              <span className="text-white/70">Organic</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Full-Width Participation Cards */}
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            Tingkat Partisipasi Army
                          </h3>
                          <span className="text-[11px] text-muted">
                            Dihitung dari task non auto-cancelled · tidak aktif &gt;14h otomatis keluar · basis {totalArmy} Army
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
                          {rateCards.map((item) => (
                            <div key={item.label} className={`rounded-xl border p-3.5 flex flex-col justify-between ${item.cardCls}`}>
                              <p className="text-[11px] font-bold uppercase tracking-wide text-muted leading-snug">
                                {item.label}
                              </p>
                              <div className="mt-2.5 flex items-baseline justify-between gap-2 flex-wrap">
                                <span className="text-2xl font-black text-dark tracking-tight tabular-nums leading-none">
                                  {item.rate}%
                                </span>
                                <span className="text-xs font-bold text-slate-700 bg-white border border-border rounded-md px-2 py-0.5 tabular-nums shrink-0">
                                  {item.count}/{totalArmy}
                                </span>
                              </div>
                              <div className="mt-3">
                                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${item.barCls}`}
                                    style={{ width: `${Math.min(100, Math.max(0, item.rate))}%` }}
                                  />
                                </div>
                                <p className="text-[11px] text-muted mt-2 leading-snug">{item.sub}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {acq && (
                        <div className="pt-4 border-t border-border">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-2.5">
                            Partisipasi per Jalur Akuisisi
                          </p>
                          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                            {acqCards.map(({ key, title, badgeCls, cardCls }) => {
                              const seg = acq[key];
                              const segTotal = seg?.total ?? overview.users[key] ?? 0;
                              return (
                                <div key={key} className={`rounded-xl border p-3.5 text-xs ${cardCls}`}>
                                  <div className="flex items-center justify-between gap-2 mb-2.5">
                                    <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded ${badgeCls}`}>
                                      {title}
                                    </span>
                                    <span className="font-black text-dark tabular-nums">{segTotal} Army</span>
                                  </div>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center">
                                    <div className="bg-white/85 rounded-lg py-2 px-1.5">
                                      <b className="block text-sm text-dark tabular-nums">{seg?.ever_submitted_rate ?? 0}%</b>
                                      <span className="text-[11px] text-muted tabular-nums">Pernah ({seg?.ever_submitted ?? 0})</span>
                                    </div>
                                    <div className="bg-white/85 rounded-lg py-2 px-1.5">
                                      <b className="block text-sm text-emerald-700 tabular-nums">{seg?.active_30d_rate ?? 0}%</b>
                                      <span className="text-[11px] text-muted tabular-nums">30h ({seg?.active_30d ?? 0})</span>
                                    </div>
                                    <div className="bg-white/95 rounded-lg py-2 px-1.5 ring-1 ring-teal-500/35">
                                      <b className="block text-sm text-teal-700 tabular-nums">{seg?.active_14d_rate ?? 0}%</b>
                                      <span className="text-[11px] text-muted tabular-nums">Aktif ({seg?.active_14d ?? 0})</span>
                                    </div>
                                    <div className="bg-white/85 rounded-lg py-2 px-1.5">
                                      <b className="block text-sm text-primary tabular-nums">{seg?.active_7d_rate ?? 0}%</b>
                                      <span className="text-[11px] text-muted tabular-nums">7h ({seg?.active_7d ?? 0})</span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </Card>
                  );
                })()}

                <OverviewKpiCards />

                {/* Global Army Statistics Grid */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">
                    Global Army Statistics ({overview.users.total} Total Army Terdaftar)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <Card className="p-4 bg-white border border-border flex flex-col justify-between">
                      <div>
                        <p className="text-[11px] font-bold text-muted uppercase">Total Army</p>
                        <p className="text-2xl font-black text-dark mt-1.5 tabular-nums">{overview.users.total}</p>
                      </div>
                      <div className="flex items-center gap-1.5 mt-3 text-[11px] text-muted flex-wrap tabular-nums">
                        <span className="font-bold text-slate-700">{overview.users.legacy} Legacy</span> •
                        <span className="font-bold text-purple-700">{overview.users.invitation} Invited</span> •
                        <span className="font-bold text-emerald-700">{overview.users.organic} Organic</span>
                      </div>
                    </Card>

                    <Card className="p-4 bg-emerald-50/60 border border-emerald-200 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-emerald-900 uppercase">Army Aktif (≤14h)</p>
                          <span className="text-[11px] font-extrabold text-emerald-800 bg-white/80 px-1.5 py-0.5 rounded tabular-nums shrink-0">{formatRatePct(overview.participation?.active_14d ?? overview.users.active, overview.users.total)}</span>
                        </div>
                        <p className="text-2xl font-black text-emerald-700 mt-1.5 tabular-nums">{overview.participation?.active_14d ?? overview.users.active}</p>
                      </div>
                      <p className="text-[11px] text-emerald-800/80 mt-3 tabular-nums">
                        {overview.participation?.active_7d ?? 0} dlm 7h · {overview.participation?.at_risk_8_14d ?? overview.users.at_risk} idle 8-14h
                      </p>
                    </Card>

                    <Card className="p-4 bg-rose-50/60 border border-rose-200 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-rose-900 uppercase">Tidak Aktif (&gt;14h)</p>
                          <span className="text-[11px] font-extrabold text-rose-800 bg-white/80 px-1.5 py-0.5 rounded tabular-nums shrink-0">{formatRatePct(overview.participation?.inactive_14d ?? overview.users.inactive, overview.users.total)}</span>
                        </div>
                        <p className="text-2xl font-black text-rose-700 mt-1.5 tabular-nums">{overview.participation?.inactive_14d ?? overview.users.inactive}</p>
                      </div>
                      <p className="text-[11px] text-rose-800/80 mt-3">Pasif &gt;14 hari / belum kerjakan task</p>
                    </Card>

                    <Card className="p-4 bg-amber-50/60 border border-amber-200 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-amber-900 uppercase">Berhenti &gt;14h</p>
                          <span className="text-[11px] font-extrabold text-amber-800 bg-white/80 px-1.5 py-0.5 rounded tabular-nums shrink-0">{formatRatePct(overview.participation?.lapsed_14d ?? 0, overview.users.total)}</span>
                        </div>
                        <p className="text-2xl font-black text-amber-700 mt-1.5 tabular-nums">{overview.participation?.lapsed_14d ?? 0}</p>
                      </div>
                      <p className="text-[11px] text-amber-800/80 mt-3">Pernah task, idle &gt;14 hari</p>
                    </Card>

                    <Card className="p-4 bg-slate-50 border border-slate-200 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-slate-700 uppercase">Belum Pernah Task</p>
                          <span className="text-[11px] font-extrabold text-slate-700 bg-white px-1.5 py-0.5 rounded tabular-nums shrink-0">{formatRatePct(overview.participation?.never_attempted ?? overview.users.never_submitted_task, overview.users.total)}</span>
                        </div>
                        <p className="text-2xl font-black text-slate-800 mt-1.5 tabular-nums">{overview.participation?.never_attempted ?? overview.users.never_submitted_task}</p>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-3">Belum selesaikan/ambil task valid</p>
                    </Card>
                  </div>
                </div>

                {/* Monthly activity KPI */}
                <Card className="p-4 bg-white border border-border">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-muted">KPI Aktivitas Bulanan</h3>
                      <p className="text-[11px] text-muted mt-1">
                        1 task diambil pada setiap hari kerja (Senin–Jumat). Semua status—in progress, submitted, approved, dan rejected—dihitung sebagai keaktifan. Weekend jadi bonus.
                      </p>
                    </div>
                    <input
                      type="month"
                      value={kpiPeriod}
                      onChange={(e) => setKpiPeriod(e.target.value)}
                      className="bg-light border border-border rounded-lg px-2.5 py-1.5 text-xs font-semibold text-dark outline-none"
                    />
                  </div>
                  {kpiLoading ? (
                    <div className="text-xs text-muted py-4">Memuat KPI...</div>
                  ) : kpiError ? (
                    <div className="flex items-center justify-between gap-3 text-xs text-danger py-4">
                      <span>Gagal memuat KPI bulanan.</span>
                      <Button size="sm" variant="outline" onClick={() => refetchKpi()}>Coba lagi</Button>
                    </div>
                  ) : !kpiSummary ? null : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                      {[
                        ['Target weekday', `${kpiSummary.target_weekdays} hari`, 'text-dark'],
                        ['Rata-rata KPI', `${kpiSummary.average_kpi_percentage}%`, 'text-primary'],
                        ['Capai ≥90%', `${kpiSummary.members_meeting_kpi}/${kpiSummary.total_members}`, 'text-emerald-700'],
                        ['Partisipasi', `${kpiSummary.members_with_activity}/${kpiSummary.total_members} (${formatRatePct(kpiSummary.members_with_activity, kpiSummary.total_members)})`, 'text-blue-700'],
                        ['Task dihitung', `${kpiSummary.total_counted_tasks}`, 'text-dark'],
                        ['Approved', `${kpiSummary.total_approved_tasks}`, 'text-emerald-700'],
                          ['In progress', `${kpiSummary.total_in_progress_tasks}`, 'text-blue-700'],
                        ['Rejected', `${kpiSummary.total_rejected_tasks}`, 'text-rose-700'],
                      ].map(([label, value, color]) => (
                        <div key={label} className="rounded-xl bg-light/70 border border-border p-3">
                          <p className="text-[10px] font-bold uppercase text-muted">{label}</p>
                          <p className={`text-lg font-black mt-1 ${color}`}>{value}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Rolling activity KPI windows */}
                <Card className="p-4 bg-white border border-border">
                  <div className="mb-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted">KPI Keaktifan Rolling</h3>
                    <p className="text-[11px] text-muted mt-1">
                      Tolak ukur 90% dari hari kerja pada 7, 14, dan 30 hari terakhir. Semua task yang diambil dihitung; weekend bonus.
                    </p>
                  </div>
                  {rollingKpiLoading ? (
                    <div className="text-xs text-muted py-4">Memuat KPI rolling...</div>
                  ) : rollingKpiError ? (
                    <div className="flex items-center justify-between gap-3 text-xs text-danger py-4">
                      <span>Gagal memuat KPI rolling.</span>
                      <Button size="sm" variant="outline" onClick={() => refetchRollingKpi()}>Coba lagi</Button>
                    </div>
                  ) : !rollingKpi ? null : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {[7, 14, 30].map((days) => {
                          const period = rollingKpiByDays.get(days);
                          if (!period) return null;
                          return (
                            <div key={days} className="rounded-2xl border border-border bg-light/50 p-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-black text-dark">{days} Hari</span>
                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${period.members_meeting_kpi > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
                                  {period.members_meeting_kpi}/{period.total_members} ≥90%
                                </span>
                              </div>
                              <p className="text-[10px] text-muted mt-1">
                                {period.target_weekdays} hari kerja · rata-rata {period.average_kpi_percentage}% · partisipasi {period.members_with_activity}/{period.total_members} ({formatRatePct(period.members_with_activity, period.total_members)})
                              </p>
                              <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                                <div><b className="block text-dark">{period.total_counted_tasks}</b><span className="text-[10px] text-muted">diambil</span></div>
                                <div><b className="block text-blue-700">{period.total_in_progress_tasks}</b><span className="text-[10px] text-muted">progress</span></div>
                                <div><b className="block text-rose-700">{period.total_rejected_tasks}</b><span className="text-[10px] text-muted">reject</span></div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-border text-[10px] font-extrabold uppercase text-muted">
                            <tr>
                              <th className="py-2 pr-3">User</th>
                              {[7, 14, 30].map((days) => <th key={days} className="py-2 px-3 text-center">{days} hari</th>)}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {Array.from(new Map((rollingKpi.periods || []).flatMap((period) => period.users.map((user) => [user.user_id, user]) )).values()).map((user) => (
                              <tr key={user.user_id}>
                                <td className="py-2 pr-3">
                                  <b className="text-dark">{user.full_name}</b>
                                  <span className="block text-[10px] text-muted">{user.email}</span>
                                  <span className="text-[9px] uppercase font-bold text-slate-500">{user.acquisition_type || 'legacy'}</span>
                                </td>
                                {[7, 14, 30].map((days) => {
                                  const row = rollingKpiByDays.get(days)?.users.find((item) => item.user_id === user.user_id);
                                  return <td key={days} className={`py-2 px-3 text-center font-black ${row?.meets_kpi ? 'text-emerald-700' : 'text-rose-700'}`}>{row ? `${row.kpi_percentage}%` : '-' }<span className="block text-[10px] font-normal text-muted">{row ? `${row.counted_tasks}/${row.target_weekdays} task` : ''}</span></td>;
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </Card>

                {/* Recruitment Statistics & Conversion Funnel */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Recruitment Stats */}
                  <Card className="p-4 bg-white border border-border lg:col-span-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted mb-3 flex items-center justify-between">
                      <span>Recruitment Stats</span>
                      <span className="text-[10px] bg-purple-100 text-purple-800 font-bold px-2 py-0.5 rounded-full">
                        Individual Tracking
                      </span>
                    </h3>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between py-1.5 border-b border-light text-xs">
                        <span className="text-muted">Undangan Dibuat</span>
                        <span className="font-extrabold text-dark">{overview.recruitment.created}</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-light text-xs">
                        <span className="text-muted">Undangan Terkirim</span>
                        <span className="font-extrabold text-dark">{overview.recruitment.sent}</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-light text-xs">
                        <span className="text-muted">Link Diklik</span>
                        <span className="font-extrabold text-primary">{overview.recruitment.clicked}</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-light text-xs">
                        <span className="text-muted">Berhasil Mendaftar</span>
                        <span className="font-extrabold text-emerald-700">{overview.recruitment.registered}</span>
                      </div>
                      <div className="flex items-center justify-between py-1.5 border-b border-light text-xs">
                        <span className="text-muted">Mengerjakan Task Pertama</span>
                        <span className="font-extrabold text-emerald-700">{overview.recruitment.first_task}</span>
                      </div>
                      <div className="flex items-center justify-between pt-1.5 text-xs">
                        <span className="text-muted">Member Aktif Saat Ini</span>
                        <span className="font-extrabold text-success">{overview.recruitment.active}</span>
                      </div>
                    </div>
                  </Card>

                  {/* Funnel Visualization */}
                  <Card className="p-4 bg-white border border-border lg:col-span-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted mb-3">
                      Performance Funnel (Actual Data)
                    </h3>

                    <div className="space-y-3">
                      {overview.funnel.map((step, idx) => {
                        const topVal = overview.funnel[0]?.count || 1;
                        const pct = Math.round((step.count / Math.max(topVal, 1)) * 100);
                        return (
                          <div key={step.step} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-dark flex items-center gap-1.5">
                                <span className="w-5 h-5 rounded-full bg-light text-muted grid place-items-center text-[10px]">
                                  {idx + 1}
                                </span>
                                {step.step}
                              </span>
                              <span className="font-extrabold text-dark">
                                {step.count}{' '}
                                <span className="text-[10px] text-muted font-normal">
                                  ({topVal > 0 ? `${pct}%` : '0%'})
                                </span>
                              </span>
                            </div>
                            <div className="h-2 w-full bg-light rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-primary to-secondary rounded-full transition-all duration-500"
                                style={{ width: `${topVal > 0 ? Math.max(pct, 2) : 0}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                </div>
              </>
            ) : (
              <div className="space-y-6">
                <OverviewKpiCards />
                {overviewError ? (
                  <Card className="p-5 text-center">
                    <p className="text-sm font-bold text-danger">Statistik Growth gagal dimuat.</p>
                    <p className="text-xs text-muted mt-1">KPI army tetap tampil di atas. Coba muat ulang statistik.</p>
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => refetchOverview()}>Coba lagi</Button>
                  </Card>
                ) : null}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CAMPAIGN MANAGEMENT */}
        {activeTab === 'campaigns' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-dark">Daftar Recruitment Campaign</h3>
                <p className="text-xs text-muted">Kelola inisiatif rekrutmen alumni, intern, dan database SF Group.</p>
              </div>
              <Button size="sm" variant="primary" onClick={() => setShowCampaignModal(true)} className="text-xs">
                <Plus size={14} className="mr-1" /> Buat Campaign Baru
              </Button>
            </div>

            {campaignsLoading ? (
              <CardSkeleton />
            ) : campaigns.length === 0 ? (
              <Card className="p-8 text-center text-muted">
                <Layers size={36} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm font-bold">Belum ada campaign</p>
                <p className="text-xs mt-1">Buat campaign pertama untuk mulai melacak rekrutmen.</p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {campaigns.map((c) => (
                  <Card key={c.id} className="p-4 border border-border hover:shadow-md transition-all">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="text-[10px] font-mono font-black uppercase px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                        {c.campaign_code}
                      </span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        c.status === 'active' ? 'bg-emerald-100 text-emerald-800' :
                        c.status === 'paused' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {c.status}
                      </span>
                    </div>

                    <h4 className="font-extrabold text-base text-dark leading-snug">{c.campaign_name}</h4>
                    {c.description && <p className="text-xs text-muted mt-1 line-clamp-2">{c.description}</p>}

                    <div className="mt-4 pt-3 border-t border-light space-y-1.5 text-[11px] text-muted">
                      <div className="flex justify-between">
                        <span>Target Audience:</span>
                        <span className="font-bold text-dark">{c.target_audience || 'Semua'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Assigned Recruiter:</span>
                        <span className="font-bold text-dark">{c.assigned_recruiter?.full_name || 'Admin'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Periode:</span>
                        <span className="font-bold text-dark">
                          {c.start_date ? formatDate(c.start_date) : '-'} s/d {c.end_date ? formatDate(c.end_date) : '-'}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-light flex items-center justify-between gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref=${c.campaign_code}`;
                          navigator.clipboard.writeText(link);
                          toast.success(`Link Campaign ${c.campaign_code} disalin!`);
                        }}
                        className="!text-[11px] !py-1"
                        title="Salin Link Pendaftaran untuk Campaign Ini"
                      >
                        <Copy size={12} className="mr-1" /> Salin Link
                      </Button>

                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setSelectedCampaign(c.id);
                            setActiveTab('invitations');
                          }}
                          className="!text-[11px] !py-1"
                        >
                          Lihat Data →
                        </Button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Hapus campaign ${c.campaign_code} - ${c.campaign_name}?`)) {
                              deleteCampaignMutation.mutate(c.id);
                            }
                          }}
                          className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                          title="Hapus campaign"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: INVITATION TRACKING */}
        {activeTab === 'invitations' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-dark">Data Pengguna Terundang (Invitations)</h3>
                <p className="text-xs text-muted">Daftar calon member yang diundang atau mendaftar menggunakan kode Ghina / Admin.</p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const rows = (invitationsData?.data || []).map((i) => [
                      i.invitation_code, i.full_name, i.email || '', i.phone || '',
                      i.campaign?.campaign_name || '', i.recruiter?.full_name || '',
                      i.status, i.click_count, i.created_at, i.registered_at || '',
                    ]);
                    exportToCsv('invitations-peta.csv', [
                      'Invitation ID', 'Name', 'Email', 'Phone', 'Campaign', 'Recruiter', 'Status', 'Clicks', 'Created At', 'Registered At'
                    ], rows);
                  }}
                  className="text-xs"
                >
                  <Download size={13} className="mr-1.5" /> Export CSV
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowInviteModal(true)} className="text-xs">
                  <UserPlus size={13} className="mr-1.5" /> Input Manual (VIP)
                </Button>
              </div>
            </div>

            {/* Tip rekrutmen via kode */}
            <div className="p-3 bg-purple-50 rounded-2xl border border-purple-200 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-purple-950">
              <div className="flex items-center gap-2">
                <span className="text-base shrink-0">💡</span>
                <span>
                  <b>Tanpa Repot Input Satu-Satu:</b> Cukup bagikan kode <b>GHINA</b> atau link undangan. Siapapun yang mendaftar otomatis langsung muncul di tabel ini dan terhubung ke akun Ghina!
                </span>
              </div>
              <button
                onClick={() => {
                  const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref=GHINA`;
                  navigator.clipboard.writeText(link);
                  toast.success('Link Ghina disalin!');
                }}
                className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-extrabold text-[11px] shrink-0"
              >
                Salin Link Ghina
              </button>
            </div>

            {/* Filter & Search Bar */}
            <Card className="p-3 bg-white border border-border">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-2.5 text-muted" />
                  <input
                    type="text"
                    placeholder="Cari ID undangan, nama, no HP..."
                    value={invSearch}
                    onChange={(e) => setInvSearch(e.target.value)}
                    className="w-full bg-light pl-9 pr-3 py-1.5 rounded-lg text-xs border border-border focus:ring-1 focus:ring-primary outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 bg-light p-1 rounded-lg text-xs overflow-x-auto">
                  {(['all', 'created', 'sent', 'clicked', 'registered', 'first_task_submitted', 'active'] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setInvStatus(s)}
                      className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap ${
                        invStatus === s ? 'bg-white text-primary shadow-xs' : 'text-muted hover:text-dark'
                      }`}
                    >
                      {s.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </Card>

            {/* Table */}
            {invLoading ? (
              <CardSkeleton />
            ) : !invitationsData || invitationsData.data.length === 0 ? (
              <Card className="p-8 text-center text-muted">
                <UserPlus size={36} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm font-bold">Tidak ada undangan yang cocok</p>
                <p className="text-xs mt-1">Coba sesuaikan kata kunci pencarian atau buat undangan baru.</p>
              </Card>
            ) : (
              <Card className="p-0 overflow-hidden border border-border">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-light/60 border-b border-border text-[11px] font-extrabold uppercase text-muted">
                      <tr>
                        <th className="py-3 px-4">Invitation ID</th>
                        <th className="py-3 px-4">Nama Calon</th>
                        <th className="py-3 px-4">Kontak</th>
                        <th className="py-3 px-4">Campaign</th>
                        <th className="py-3 px-4">Recruiter</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-center">Clicks</th>
                        <th className="py-3 px-4 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {invitationsData.data.map((inv) => (
                        <tr key={inv.id} className="hover:bg-light/30 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-primary">
                            {inv.invitation_code}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-extrabold text-dark block">{inv.full_name}</span>
                            <span className="text-[10px] text-muted">{formatDateTime(inv.created_at)}</span>
                          </td>
                          <td className="py-3 px-4">
                            {inv.phone && <span className="block text-dark font-medium">{inv.phone}</span>}
                            {inv.email && <span className="text-[10px] text-muted">{inv.email}</span>}
                          </td>
                          <td className="py-3 px-4 font-medium text-dark">
                            {inv.campaign?.campaign_name || '-'}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-dark">{inv.recruiter?.full_name || 'Admin'}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              inv.status === 'registered' || inv.status === 'first_task_submitted' || inv.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : inv.status === 'clicked'
                                ? 'bg-blue-100 text-blue-800'
                                : inv.status === 'sent'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}>
                              {inv.status.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center font-bold text-dark">
                            {inv.click_count}
                          </td>
                          <td className="py-3 px-4 text-right space-x-1">
                            <button
                              onClick={() => copyInviteLink(inv.secure_token)}
                              className="p-1.5 rounded-md hover:bg-light text-muted hover:text-dark"
                              title="Salin link undangan"
                            >
                              <Copy size={13} />
                            </button>
                            {inv.phone && (
                              <button
                                onClick={() => {
                                  openWhatsAppInvite(inv);
                                  if (inv.status === 'created') {
                                    updateInviteStatusMutation.mutate({
                                      id: inv.id, status: 'sent', sentAt: new Date().toISOString()
                                    });
                                  }
                                }}
                                className="p-1.5 rounded-md hover:bg-emerald-50 text-emerald-600 hover:text-emerald-700"
                                title="Kirim link via WhatsApp"
                              >
                                <Phone size={13} />
                              </button>
                            )}
                            <button
                              onClick={() => setSelectedInvitationDetail(inv)}
                              className="p-1.5 rounded-md hover:bg-light text-primary font-bold"
                              title="Detail undangan"
                            >
                              <Eye size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* TAB 4: GLOBAL USER ACTIVITY MONITORING */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                        <h3 className="text-sm font-extrabold text-dark">Global User Activity Monitoring</h3>
                        <p className="text-xs text-muted">
                          Memantau seluruh pengguna PeTa. KPI rolling {activityKpiDays} hari: target minimal 90% hari kerja; weekend dihitung sebagai bonus.
                        </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={activityKpiDays}
                  onChange={(e) => setActivityKpiDays(Number(e.target.value) as 7 | 14 | 30)}
                  className="bg-light border border-border rounded-lg px-2.5 py-1.5 text-xs font-semibold text-dark outline-none"
                >
                  <option value={7}>Rolling 7 hari</option>
                  <option value={14}>Rolling 14 hari</option>
                  <option value={30}>Rolling 30 hari</option>
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                  const rows = (userMonitoring?.users || []).map((u) => {
                    const kpi = activityKpiByUser.get(u.id);
                    return [
                      u.full_name, u.email, u.whatsapp || '', u.acquisition_type,
                      u.activity_status, kpi?.kpi_percentage ?? '', kpi ? `${kpi.weekday_active_days}/${kpi.target_weekdays}` : '',
                      kpi?.weekend_active_days ?? '', kpi?.counted_tasks ?? '', kpi?.in_progress_tasks ?? '',
                      kpi?.approved_tasks ?? '', kpi?.rejected_tasks ?? '', u.total_reward, u.last_login_at || '', u.last_task_activity_at || '',
                    ];
                  });
                  exportToCsv('peta-users-activity.csv', [
                    'Name', 'Email', 'WhatsApp', 'Acquisition', 'Activity Status', `Rolling ${activityKpiDays}d KPI %`, 'Weekday Active Days', 'Weekend Active Days', 'Counted Tasks', 'In Progress', 'Approved', 'Rejected', 'Total Reward', 'Last Login', 'Last Task Activity'
                  ], rows);
                }}
                className="text-xs"
              >
                <Download size={13} className="mr-1.5" /> Export User CSV
              </Button>
              </div>
            </div>

            {/* Filter Bar */}
            <Card className="p-3 bg-white border border-border">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-2.5 text-muted" />
                  <input
                    type="text"
                    placeholder="Cari user (nama, email, WA, invitation ID)..."
                    value={userSearch}
                    onChange={(e) => { setUserSearch(e.target.value); setUserPage(0); }}
                    className="w-full bg-light pl-9 pr-3 py-1.5 rounded-lg text-xs border border-border focus:ring-1 focus:ring-primary outline-none"
                  />
                </div>

                {/* Acquisition Type Filter */}
                <select
                  value={userAcquisitionType}
                  onChange={(e) => { setUserAcquisitionType(e.target.value); setUserPage(0); }}
                  className="bg-light border border-border rounded-lg px-2.5 py-1.5 text-xs font-semibold text-dark outline-none"
                >
                  <option value="all">Semua Akuisisi</option>
                  <option value="legacy">Legacy Users{overview?.users ? ` (${overview.users.legacy ?? 0})` : ''}</option>
                  <option value="invitation">Invitation Users{overview?.users ? ` (${overview.users.invitation ?? 0})` : ''}</option>
                  <option value="organic">Organic Users{overview?.users ? ` (${overview.users.organic ?? 0})` : ''}</option>
                </select>

                {/* Activity Status Filter */}
                <select
                  value={userActivityStatus}
                  onChange={(e) => { setUserActivityStatus(e.target.value); setUserPage(0); }}
                  className="bg-light border border-border rounded-lg px-2.5 py-1.5 text-xs font-semibold text-dark outline-none"
                >
                  <option value="all">Semua Status Aktivitas</option>
                  <option value="active">Aktif (Kerjakan Task &le; 14 hari)</option>
                  <option value="at_risk">Mulai Pasif (Idle 8-14 hari)</option>
                  <option value="inactive">Tidak Aktif (&gt; 14 hari pasif)</option>
                  <option value="logged_in_no_task">Logged In - Belum Pernah Task</option>
                  <option value="not_started">Not Started</option>
                </select>
              </div>
            </Card>

            {/* User Activity Table */}
            {usersLoading ? (
              <CardSkeleton />
            ) : !userMonitoring || userMonitoring.users.length === 0 ? (
              <Card className="p-8 text-center text-muted">
                <Users size={36} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm font-bold">Tidak ada pengguna yang cocok</p>
              </Card>
            ) : (
                <Card className="p-0 overflow-hidden border border-border">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-light/60 border-b border-border text-[11px] font-extrabold uppercase text-muted">
                      <tr>
                        <th className="py-3 px-4">Nama</th>
                        <th className="py-3 px-4">Akuisisi</th>
                        <th className="py-3 px-4">Login Terakhir</th>
                        <th className="py-3 px-4 text-center">KPI Rolling {activityKpiDays} Hari</th>
                        <th className="py-3 px-4 text-center">Task Dihitung ({activityKpiDays} Hari)</th>
                        <th className="py-3 px-4 text-right">Total Reward</th>
                        <th className="py-3 px-4 text-center">Status</th>
                        <th className="py-3 px-4 text-right">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {userMonitoring.users.map((u) => (
                        <tr
                          key={u.id}
                          onClick={() => setSelectedUserDetailId(u.id)}
                          className="hover:bg-light/30 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4">
                            <span className="font-extrabold text-dark block">{u.full_name}</span>
                            <span className="text-[10px] text-muted">{u.email}</span>
                          </td>
                          <td className="py-3 px-4">
                            <AcquisitionBadge type={u.acquisition_type} />
                            {u.invitation_code && (
                              <span className="block text-[10px] font-mono text-muted mt-0.5">
                                {u.invitation_code}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-muted">
                            {formatDateTime(u.last_login_at)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {(() => {
                              const kpi = activityKpiByUser.get(u.id);
                              if (!kpi) return <span className="text-muted">-</span>;
                              return (
                                <div>
                                  <span className={`font-black ${kpi.meets_kpi ? 'text-emerald-700' : 'text-rose-700'}`}>
                                    {kpi.kpi_percentage}%
                                  </span>
                                  <span className="block text-[10px] text-muted">
                                    {kpi.counted_tasks}/{kpi.target_weekdays} task
                                  </span>
                                  {kpi.weekend_active_days > 0 && (
                                    <span className="block text-[10px] text-blue-700">
                                      +{kpi.weekend_active_days} weekend
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-4 text-center font-bold text-dark">
                            {rollingKpiError ? '-' : activityKpiByUser.get(u.id)?.counted_tasks ?? '-'}
                            {!rollingKpiError && activityKpiByUser.get(u.id) && (
                              <span className="text-[10px] text-muted block">
                                ({activityKpiByUser.get(u.id)?.in_progress_tasks ?? 0} progress / {activityKpiByUser.get(u.id)?.approved_tasks ?? 0} app / {activityKpiByUser.get(u.id)?.rejected_tasks ?? 0} rej)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold text-primary money">
                            Rp{u.total_reward.toLocaleString('id-ID')}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <ActivityStatusBadge status={u.activity_status} />
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Button size="sm" variant="outline" className="!text-[11px] !py-1">
                              Lihat <ChevronRight size={12} className="ml-0.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="p-3 border-t border-border flex items-center justify-between text-xs text-muted">
                  <span>
                    Menampilkan {userPage * 50 + 1} - {Math.min((userPage + 1) * 50, userMonitoring.total)} dari {userMonitoring.total} user
                  </span>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={userPage === 0}
                      onClick={() => setUserPage((p) => Math.max(0, p - 1))}
                      className="!text-xs"
                    >
                      Prev
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={(userPage + 1) * 50 >= userMonitoring.total}
                      onClick={() => setUserPage((p) => p + 1)}
                      className="!text-xs"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </Card>
            )}
          </div>
        )}

        {/* TAB: JAMINAN BULANAN (MONTHLY GUARANTEE) */}
        {activeTab === 'guarantee' && (
          <div className="space-y-6">
            {/* Header Card */}
            <Card className="p-5 bg-gradient-to-r from-emerald-950 via-teal-950 to-slate-900 text-white border-0 shadow-xl rounded-3xl relative overflow-hidden">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 relative z-10">
                <div>
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase tracking-wider border border-emerald-400/30 flex items-center gap-1">
                      <ShieldCheck size={11} /> Program Jaminan Bulanan
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-slate-300 text-[10px] font-bold">
                      ⚡ Otomatis: Tgl 1, 00.05 WIB
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                      guaranteeConfig?.is_active ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'
                    }`}>
                      {guaranteeConfig?.is_active ? 'Status: Aktif' : 'Status: Non-Aktif'}
                    </span>
                  </div>

                  <h3 className="text-lg font-black text-white tracking-tight">
                    Jaminan Penghasilan Bulanan Member (ref={guaranteeConfig?.referral_code || 'INTERN'})
                  </h3>
                  <p className="text-xs text-emerald-100/80 max-w-2xl mt-1 leading-relaxed">
                    Member aktif yang terdaftar dengan kode <b>{guaranteeConfig?.referral_code || 'INTERN'}</b> dan telah menyelesaikan onboarding dijamin memperoleh penghasilan minimal <b>Rp{(guaranteeConfig?.guarantee_amount || 20000).toLocaleString('id-ID')}</b> dari task. Jika penghasilan task di bawah target, sistem otomatis mentop-up selisihnya ke saldo.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setGuaranteeConfigForm({
                        amount: guaranteeConfig?.guarantee_amount || 20000,
                        referralCode: guaranteeConfig?.referral_code || 'INTERN',
                        isActive: guaranteeConfig?.is_active ?? true,
                      });
                      setShowGuaranteeConfigModal(true);
                    }}
                    className="!bg-white/10 hover:!bg-white/20 !text-white !border-white/20 text-xs font-bold"
                  >
                    <Settings size={13} className="mr-1.5" /> Konfigurasi
                  </Button>
                </div>
              </div>
            </Card>

            {/* Action Bar & Controls */}
            <Card className="p-4 bg-white border border-border shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-xs font-bold text-dark flex items-center gap-1.5">
                    <Filter size={13} className="text-muted" /> Periode Evaluasi:
                  </span>
                  <input
                    type="month"
                    value={guaranteePeriod}
                    onChange={(e) => {
                      if (e.target.value) {
                        setGuaranteePeriod(e.target.value);
                        setGuaranteeResult(null);
                      }
                    }}
                    className="bg-light border border-border rounded-xl px-3 py-1.5 text-xs font-bold text-dark focus:ring-1 focus:ring-primary outline-none"
                  />
                  <span className="text-[11px] text-muted">
                    (Default: Bulan lalu. Task dihitung dari tgl 1 s/d akhir bulan periode ini)
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => executeGuaranteeMutation.mutate({ period: guaranteePeriod, dryRun: true })}
                    loading={executeGuaranteeMutation.isPending && executeGuaranteeMutation.variables?.dryRun}
                    className="text-xs font-bold"
                    title="Jalankan kalkulasi tanpa mengubah saldo member"
                  >
                    <Search size={13} className="mr-1.5" /> Jalankan Simulasi (Dry-Run)
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      if (window.confirm(`YAKIN jalankan Jaminan Bulanan untuk periode ${guaranteePeriod}?\n\nSaldo member eligible akan langsung di-top up secara live.`)) {
                        executeGuaranteeMutation.mutate({ period: guaranteePeriod, dryRun: false });
                      }
                    }}
                    loading={executeGuaranteeMutation.isPending && !executeGuaranteeMutation.variables?.dryRun}
                    className="text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 !border-0 text-white shadow-md"
                  >
                    <Play size={13} className="mr-1.5" /> Eksekusi Jaminan Sekarang
                  </Button>
                </div>
              </div>
            </Card>

            {/* Execution / Dry Run Result Box */}
            {guaranteeResult && (
              <Card className={`p-4 border-2 ${
                guaranteeResult.dry_run ? 'border-amber-400 bg-amber-50/40' : 'border-emerald-500 bg-emerald-50/40'
              } shadow-md`}>
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                      guaranteeResult.dry_run ? 'bg-amber-200 text-amber-900' : 'bg-emerald-200 text-emerald-950'
                    }`}>
                      {guaranteeResult.dry_run ? '🔍 Hasil Simulasi (Dry Run)' : '✅ Hasil Eksekusi Live Berhasil'}
                    </span>
                    <span className="text-xs font-bold text-dark">
                      Periode: {guaranteeResult.period} (Target: Rp{guaranteeResult.guarantee_amount.toLocaleString('id-ID')})
                    </span>
                  </div>
                  <button
                    onClick={() => setGuaranteeResult(null)}
                    className="text-muted hover:text-dark text-xs font-bold"
                  >
                    ✕ Tutup Hasil
                  </button>
                </div>

                {/* 4 Stat Boxes */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                  <div className="bg-white p-3 rounded-2xl border border-border shadow-xs">
                    <span className="text-[10px] font-bold text-muted uppercase block">Total Eligible</span>
                    <span className="text-lg font-black text-dark">{guaranteeResult.summary.total_eligible_members}</span>
                  </div>
                  <div className="bg-white p-3 rounded-2xl border border-border shadow-xs">
                    <span className="text-[10px] font-bold text-muted uppercase block">Diproses</span>
                    <span className="text-lg font-black text-dark">{guaranteeResult.summary.members_processed}</span>
                  </div>
                  <div className="bg-white p-3 rounded-2xl border border-border shadow-xs">
                    <span className="text-[10px] font-bold text-muted uppercase block">Penerima Top-Up</span>
                    <span className="text-lg font-black text-emerald-700">{guaranteeResult.summary.recipients_count}</span>
                  </div>
                  <div className="bg-white p-3 rounded-2xl border border-border shadow-xs">
                    <span className="text-[10px] font-bold text-muted uppercase block">Total Biaya Top-Up</span>
                    <span className="text-lg font-black text-emerald-600">
                      Rp{guaranteeResult.summary.total_topup_amount.toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>

                {/* Detail Table */}
                <div className="bg-white rounded-2xl border border-border overflow-hidden">
                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-light/70 border-b border-border text-[11px] font-extrabold uppercase text-muted sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3">Member</th>
                          <th className="py-2.5 px-3 text-right">Penghasilan Task Bulan Lalu</th>
                          <th className="py-2.5 px-3 text-right">Nominal Top-Up</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {guaranteeResult.details.map((d, i) => (
                          <tr key={i} className="hover:bg-light/40">
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-dark block">{d.full_name}</span>
                              <span className="text-[10px] text-muted">{d.email}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-dark">
                              Rp{(d.previous_task_earnings || 0).toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-600">
                              {d.top_up_amount > 0 ? `+Rp${d.top_up_amount.toLocaleString('id-ID')}` : 'Rp0'}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              {d.status === 'already_processed' ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                  Sudah Diproses
                                </span>
                              ) : d.status === 'skipped_task_was_available' ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                  Tidak Layak — Task Tersedia
                                </span>
                              ) : d.top_up_amount > 0 ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                  ✓ Top-Up {guaranteeResult.dry_run ? 'Layak' : 'Berhasil'}
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                                  Target Terpenuhi
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </Card>
            )}

            {/* Recapitulation of Past Months */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-dark">Rekapitulasi Riwayat Bulanan</h3>
                  <p className="text-xs text-muted">Daftar periode jaminan bulanan yang telah dieksekusi oleh sistem atau admin.</p>
                </div>
              </div>

              {guaranteeHistoryLoading ? (
                <CardSkeleton />
              ) : (guaranteeHistory?.periods || []).length === 0 ? (
                <Card className="p-8 text-center text-muted border border-border">
                  <ShieldCheck size={36} className="mx-auto mb-2 text-emerald-500 opacity-60" />
                  <p className="text-sm font-bold text-dark">Belum Ada Riwayat Eksekusi</p>
                  <p className="text-xs mt-1">Sistem akan otomatis mengeksekusi jaminan pada tanggal 1 setiap bulan jam 00.05 WIB.</p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
                  {guaranteeHistory?.periods.map((p) => (
                    <Card
                      key={p.period}
                      onClick={() => setGuaranteePeriod(p.period)}
                      className={`p-4 border transition-all cursor-pointer ${
                        guaranteePeriod === p.period ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'border-border hover:border-dark'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-mono font-black text-dark tracking-wide">{p.period}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          {p.recipients_count} Penerima
                        </span>
                      </div>
                      <div className="space-y-1 text-xs text-muted">
                        <div className="flex justify-between">
                          <span>Total Biaya:</span>
                          <span className="font-extrabold text-emerald-700">Rp{p.total_cost.toLocaleString('id-ID')}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Total Evaluasi:</span>
                          <span className="font-bold text-dark">{p.total_members} Member</span>
                        </div>
                        <div className="flex justify-between text-[11px]">
                          <span>Terakhir Dijalankan:</span>
                          <span>{formatDateTime(p.last_run_at)}</span>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {/* Recipient Details Table for Selected Period */}
            {(guaranteeHistory?.records || []).length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-dark">
                      Daftar Penerima Jaminan — Periode {guaranteePeriod}
                    </h3>
                    <p className="text-xs text-muted">Detail member yang diproses pada periode ini.</p>
                  </div>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const rows = (guaranteeHistory?.records || []).map((r) => [
                        r.period, r.full_name, r.email, r.whatsapp || '',
                        r.previous_task_earnings, r.top_up_amount, r.guarantee_target,
                        r.status, r.created_at
                      ]);
                      exportToCsv(`jaminan-bulanan-${guaranteePeriod}.csv`, [
                        'Periode', 'Nama', 'Email', 'WhatsApp', 'Penghasilan Task', 'Top-up', 'Target', 'Status', 'Waktu'
                      ], rows);
                    }}
                    className="text-xs"
                  >
                    <Download size={13} className="mr-1.5" /> Export CSV
                  </Button>
                </div>

                <Card className="p-0 overflow-hidden border border-border">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-light/60 border-b border-border text-[11px] font-extrabold uppercase text-muted">
                        <tr>
                          <th className="py-3 px-4">Member</th>
                          <th className="py-3 px-4">WhatsApp</th>
                          <th className="py-3 px-4 text-right">Penghasilan Task</th>
                          <th className="py-3 px-4 text-right">Top-up Jaminan</th>
                          <th className="py-3 px-4 text-center">Status</th>
                          <th className="py-3 px-4 text-right">Waktu Eksekusi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {guaranteeHistory?.records.map((r) => (
                          <tr key={r.id} className="hover:bg-light/30">
                            <td className="py-3 px-4">
                              <span className="font-extrabold text-dark block">{r.full_name}</span>
                              <span className="text-[10px] text-muted">{r.email}</span>
                            </td>
                            <td className="py-3 px-4 text-muted font-mono">{r.whatsapp || '-'}</td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-dark">
                              Rp{r.previous_task_earnings.toLocaleString('id-ID')}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-extrabold text-emerald-600">
                              {r.top_up_amount > 0 ? `+Rp${r.top_up_amount.toLocaleString('id-ID')}` : 'Rp0'}
                            </td>
                            <td className="py-3 px-4 text-center">
                              {r.top_up_amount > 0 ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                  ✓ Top-up Diterima
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                                  Target Terpenuhi
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right text-muted">{formatDateTime(r.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: FOLLOW-UP QUEUE */}
        {activeTab === 'followups' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-dark">Follow-up Queue (Ghina & Admin)</h3>
                <p className="text-xs text-muted">Daftar pengguna yang memerlukan dorongan aktivasi, retensi, atau follow-up berkala.</p>
              </div>

              <Button size="sm" variant="primary" onClick={() => setShowFollowupModal(true)} className="text-xs">
                <Plus size={13} className="mr-1.5" /> Tugas Follow-up Baru
              </Button>
            </div>

            {followupsLoading ? (
              <CardSkeleton />
            ) : followups.length === 0 ? (
              <Card className="p-8 text-center text-muted">
                <CheckCircle2 size={36} className="mx-auto mb-2 text-emerald-500 opacity-60" />
                <p className="text-sm font-bold text-dark">Antrean Follow-up Bersih!</p>
                <p className="text-xs mt-1">Belum ada tugas follow-up pending. Semua pengguna terpantau aktif.</p>
              </Card>
            ) : (
              <div className="space-y-3">
                {followups.map((f) => (
                  <Card key={f.id} className="p-4 border border-border">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-extrabold text-sm text-dark">
                            {f.user?.full_name || f.invitation?.full_name || 'User'}
                          </span>
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            f.category === 'not_started' ? 'bg-slate-100 text-slate-800' :
                            f.category === 'at_risk' ? 'bg-amber-100 text-amber-800' :
                            f.category === 'inactive' ? 'bg-rose-100 text-rose-800' : 'bg-blue-100 text-blue-800'
                          }`}>
                            {f.category.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-muted">
                          Assigned to: <strong className="text-dark">{f.assignee?.full_name || 'Admin'}</strong> •
                          Kontak: <strong className="text-dark">{f.user?.whatsapp || f.invitation?.phone || '-'}</strong>
                        </p>
                        {f.notes && (
                          <div className="mt-2 text-xs bg-light p-2 rounded-lg text-dark">
                            💡 {f.notes}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {(f.user?.whatsapp || f.invitation?.phone) && (
                          <a
                            href={`https://wa.me/${(f.user?.whatsapp || f.invitation?.phone || '').replace(/\D/g, '').replace(/^0/, '62')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm tap-shrink"
                          >
                            <Phone size={12} /> Hubungi WA
                          </a>
                        )}

                        {f.followup_status !== 'contacted' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => updateFollowupMutation.mutate({ id: f.id, status: 'contacted' })}
                            className="!text-xs"
                          >
                            Tandai Sudah Kontak
                          </Button>
                        )}

                        {f.followup_status !== 'resolved' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => updateFollowupMutation.mutate({ id: f.id, status: 'resolved' })}
                            className="!text-xs"
                          >
                            <Check size={12} className="mr-1" /> Selesai
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: RECRUITMENT REPORTS & COHORTS */}
        {activeTab === 'reports' && (
          <div className="space-y-6">
            {/* Recruiter Performance Table */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-dark">Performa Recruiter (Ghina & Tim Admin)</h3>
                  <p className="text-xs text-muted">Transparansi hasil rekrutmen: rasio registrasi, aktivasi task pertama, dan retensi aktif.</p>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const rows = recruiters.map((r) => [
                      r.recruiter_name, r.role, r.invitations_created, r.invitations_sent,
                      r.link_clicks, r.registrations, r.first_task_submissions, r.active_users,
                      r.reg_conversion_rate ? `${r.reg_conversion_rate}%` : 'N/A',
                      r.activation_rate ? `${r.activation_rate}%` : 'N/A',
                      r.active_user_rate ? `${r.active_user_rate}%` : 'N/A',
                    ]);
                    exportToCsv('recruiter-performance.csv', [
                      'Recruiter', 'Role', 'Created', 'Sent', 'Clicks', 'Registrations', 'First Task', 'Active', 'Reg %', 'Activation %', 'Active %'
                    ], rows);
                  }}
                  className="text-xs"
                >
                  <Download size={13} className="mr-1.5" /> Export Recruiter CSV
                </Button>
              </div>

              <Card className="p-0 overflow-hidden border border-border">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-light/60 border-b border-border text-[11px] font-extrabold uppercase text-muted">
                      <tr>
                        <th className="py-3 px-4">Recruiter</th>
                        <th className="py-3 px-4 text-center">Undangan Dibuat</th>
                        <th className="py-3 px-4 text-center">Terkirim</th>
                        <th className="py-3 px-4 text-center">Klik Link</th>
                        <th className="py-3 px-4 text-center">Registrasi</th>
                        <th className="py-3 px-4 text-center">Task 1 Selesai</th>
                        <th className="py-3 px-4 text-center">Aktif (&le;14h)</th>
                        <th className="py-3 px-4 text-center">Reg %</th>
                        <th className="py-3 px-4 text-center">Aktivasi %</th>
                        <th className="py-3 px-4 text-center">Retention %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {recruiters.map((r) => (
                        <tr key={r.recruiter_id} className="hover:bg-light/30">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5">
                              <span className="font-extrabold text-dark block">{r.recruiter_name}</span>
                              {r.recruiter_code && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">
                                  {r.recruiter_code}
                                  <button
                                    onClick={() => {
                                      setEditingRecruiter({ id: r.recruiter_id, name: r.recruiter_name, currentCode: r.recruiter_code || '' });
                                      setNewCodeInput(r.recruiter_code || '');
                                    }}
                                    className="text-purple-600 hover:text-purple-950 p-0.5"
                                    title="Ganti kode undangan"
                                  >
                                    <Pencil size={10} />
                                  </button>
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-muted">{r.email} ({r.role})</span>
                          </td>
                          <td className="py-3 px-4 text-center font-bold text-dark">{r.invitations_created}</td>
                          <td className="py-3 px-4 text-center font-bold text-dark">{r.invitations_sent}</td>
                          <td className="py-3 px-4 text-center font-bold text-primary">{r.link_clicks}</td>
                          <td className="py-3 px-4 text-center font-extrabold text-emerald-700">{r.registrations}</td>
                          <td className="py-3 px-4 text-center font-bold text-dark">{r.first_task_submissions}</td>
                          <td className="py-3 px-4 text-center font-extrabold text-success">{r.active_users}</td>
                          <td className="py-3 px-4 text-center font-bold">
                            {r.reg_conversion_rate !== null ? `${r.reg_conversion_rate}%` : 'N/A'}
                          </td>
                          <td className="py-3 px-4 text-center font-bold">
                            {r.activation_rate !== null ? `${r.activation_rate}%` : 'N/A'}
                          </td>
                          <td className="py-3 px-4 text-center font-bold">
                            {r.active_user_rate !== null ? `${r.active_user_rate}%` : 'N/A'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>

            {/* Cohort Comparison */}
            <div>
              <h3 className="text-sm font-extrabold text-dark mb-1">Analisis Kohort Akuisisi</h3>
              <p className="text-xs text-muted mb-3">
                Perbandingan jumlah Army dan tingkat partisipasi per jalur pendaftaran ({overview?.users.total ?? 0} total Army).
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="p-4 bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                    Legacy Cohort
                  </span>
                  <h4 className="font-extrabold text-base text-dark mt-2">Member Eksisting</h4>
                  <p className="text-xs text-muted mt-1">Terdaftar sebelum sistem invitation diaktifkan.</p>
                  <div className="mt-4 pt-3 border-t border-slate-200 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-muted">Total Army:</span>
                      <strong className="text-dark">{overview?.participation?.by_acquisition?.legacy?.total ?? overview?.users.legacy ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Pernah Submit:</span>
                      <strong className="text-slate-800">
                        {overview?.participation?.by_acquisition?.legacy?.ever_submitted ?? 0} ({overview?.participation?.by_acquisition?.legacy?.ever_submitted_rate ?? 0}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Aktif (&le;14 Hari):</span>
                      <strong className="text-teal-700">
                        {overview?.participation?.by_acquisition?.legacy?.active_14d ?? 0} ({overview?.participation?.by_acquisition?.legacy?.active_14d_rate ?? 0}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Partisipasi 30 Hari:</span>
                      <strong className="text-emerald-700">
                        {overview?.participation?.by_acquisition?.legacy?.active_30d ?? 0} ({overview?.participation?.by_acquisition?.legacy?.active_30d_rate ?? 0}%)
                      </strong>
                    </div>
                  </div>
                </Card>

                <Card className="p-4 bg-purple-50 border border-purple-200">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-purple-200 text-purple-900">
                    Invitation Cohort
                  </span>
                  <h4 className="font-extrabold text-base text-purple-950 mt-2">Hasil Rekrutmen</h4>
                  <p className="text-xs text-purple-800/80 mt-1">Direkrut secara personal oleh Ghina & Admin.</p>
                  <div className="mt-4 pt-3 border-t border-purple-200 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-muted">Total Army:</span>
                      <strong className="text-purple-950">{overview?.participation?.by_acquisition?.invitation?.total ?? overview?.users.invitation ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Pernah Submit:</span>
                      <strong className="text-purple-900">
                        {overview?.participation?.by_acquisition?.invitation?.ever_submitted ?? overview?.recruitment.first_task ?? 0} ({overview?.participation?.by_acquisition?.invitation?.ever_submitted_rate ?? 0}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Aktif (&le;14 Hari):</span>
                      <strong className="text-teal-700">
                        {overview?.participation?.by_acquisition?.invitation?.active_14d ?? 0} ({overview?.participation?.by_acquisition?.invitation?.active_14d_rate ?? 0}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Partisipasi 30 Hari:</span>
                      <strong className="text-emerald-700">
                        {overview?.participation?.by_acquisition?.invitation?.active_30d ?? 0} ({overview?.participation?.by_acquisition?.invitation?.active_30d_rate ?? 0}%)
                      </strong>
                    </div>
                  </div>
                </Card>

                <Card className="p-4 bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-200 text-emerald-900">
                    Organic Cohort
                  </span>
                  <h4 className="font-extrabold text-base text-emerald-950 mt-2">Pendaftaran Publik</h4>
                  <p className="text-xs text-emerald-800/80 mt-1">Mendaftar mandiri via Google / medsos / web.</p>
                  <div className="mt-4 pt-3 border-t border-emerald-200 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-muted">Total Army:</span>
                      <strong className="text-emerald-950">{overview?.participation?.by_acquisition?.organic?.total ?? overview?.users.organic ?? 0}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Pernah Submit:</span>
                      <strong className="text-emerald-900">
                        {overview?.participation?.by_acquisition?.organic?.ever_submitted ?? 0} ({overview?.participation?.by_acquisition?.organic?.ever_submitted_rate ?? 0}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Aktif (&le;14 Hari):</span>
                      <strong className="text-teal-700">
                        {overview?.participation?.by_acquisition?.organic?.active_14d ?? 0} ({overview?.participation?.by_acquisition?.organic?.active_14d_rate ?? 0}%)
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted">Partisipasi 30 Hari:</span>
                      <strong className="text-emerald-700">
                        {overview?.participation?.by_acquisition?.organic?.active_30d ?? 0} ({overview?.participation?.by_acquisition?.organic?.active_30d_rate ?? 0}%)
                      </strong>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: CREATE CAMPAIGN */}
        {showCampaignModal && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <h3 className="font-extrabold text-base text-dark">Buat Recruitment Campaign Baru</h3>
                <button onClick={() => setShowCampaignModal(false)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!campaignForm.code || !campaignForm.name) {
                    toast.error('Kode dan Nama Campaign wajib diisi');
                    return;
                  }
                  createCampaignMutation.mutate();
                }}
                className="space-y-3.5 text-xs"
              >
                <div>
                  <label className="block font-bold text-dark mb-1">Kode Campaign (Unik)</label>
                  <input
                    type="text"
                    placeholder="Contoh: CAM-2026-001"
                    value={campaignForm.code}
                    onChange={(e) => setCampaignForm({ ...campaignForm, code: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Nama Campaign</label>
                  <input
                    type="text"
                    placeholder="Contoh: SF Intern Recruitment November 2026"
                    value={campaignForm.name}
                    onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Target Audience</label>
                  <input
                    type="text"
                    placeholder="Contoh: Eks Intern SF Group / Alumni"
                    value={campaignForm.audience}
                    onChange={(e) => setCampaignForm({ ...campaignForm, audience: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Assigned Recruiter</label>
                  <select
                    value={campaignForm.recruiterId}
                    onChange={(e) => setCampaignForm({ ...campaignForm, recruiterId: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                  >
                    <option value="">Pilih Recruiter (Default: Admin)</option>
                    {recruiters.map((r) => (
                      <option key={r.recruiter_id} value={r.recruiter_id}>
                        {r.recruiter_name} ({r.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-dark mb-1">Tanggal Mulai</label>
                    <input
                      type="date"
                      value={campaignForm.startDate}
                      onChange={(e) => setCampaignForm({ ...campaignForm, startDate: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-dark mb-1">Tanggal Selesai</label>
                    <input
                      type="date"
                      value={campaignForm.endDate}
                      onChange={(e) => setCampaignForm({ ...campaignForm, endDate: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Deskripsi & Catatan</label>
                  <textarea
                    rows={2}
                    placeholder="Tujuan rekrutmen dan sasaran jumlah member..."
                    value={campaignForm.description}
                    onChange={(e) => setCampaignForm({ ...campaignForm, description: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl p-2.5 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="pt-3 border-t border-light flex justify-end gap-2">
                  <Button variant="outline" size="sm" type="button" onClick={() => setShowCampaignModal(false)}>
                    Batal
                  </Button>
                  <Button variant="primary" size="sm" type="submit" loading={createCampaignMutation.isPending}>
                    Simpan Campaign
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: CREATE INVITATION */}
        {showInviteModal && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <div>
                  <h3 className="font-extrabold text-base text-dark">Buat Undangan Rekrutmen Baru</h3>
                  <p className="text-xs text-muted">Akan di-generate token unik &amp; Invitation ID otomatis.</p>
                </div>
                <button onClick={() => setShowInviteModal(false)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inviteForm.fullName.trim()) {
                    toast.error('Nama lengkap calon member wajib diisi');
                    return;
                  }
                  createInviteMutation.mutate();
                }}
                className="space-y-3.5 text-xs"
              >
                <div>
                  <label className="block font-bold text-dark mb-1">Nama Lengkap Calon Member *</label>
                  <input
                    type="text"
                    placeholder="Contoh: Fulan Al-Batawi"
                    value={inviteForm.fullName}
                    onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-dark mb-1">No. WhatsApp</label>
                    <input
                      type="text"
                      placeholder="0812xxxx / 62812xxxx"
                      value={inviteForm.phone}
                      onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-dark mb-1">Email (Opsional)</label>
                    <input
                      type="email"
                      placeholder="fulan@example.com"
                      value={inviteForm.email}
                      onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-dark mb-1">Campaign</label>
                    <select
                      value={inviteForm.campaignId}
                      onChange={(e) => setInviteForm({ ...inviteForm, campaignId: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="">Pilih Campaign</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.campaign_code} - {c.campaign_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-dark mb-1">Recruiter Attribution</label>
                    <select
                      value={inviteForm.recruiterId}
                      onChange={(e) => setInviteForm({ ...inviteForm, recruiterId: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="">Pilih Recruiter (Ghina / Admin)</option>
                      {recruiters.map((r) => (
                        <option key={r.recruiter_id} value={r.recruiter_id}>
                          {r.recruiter_name} ({r.role})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-dark mb-1">Channel Undangan</label>
                    <select
                      value={inviteForm.channel}
                      onChange={(e) => setInviteForm({ ...inviteForm, channel: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="whatsapp">WhatsApp</option>
                      <option value="email">Email</option>
                      <option value="telegram">Telegram</option>
                      <option value="linkedin">LinkedIn</option>
                      <option value="direct">Direct</option>
                      <option value="other">Lainnya</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-dark mb-1">Target / Sumber Database</label>
                    <input
                      type="text"
                      placeholder="Contoh: Database Pelamar Graphic Designer"
                      value={inviteForm.source}
                      onChange={(e) => setInviteForm({ ...inviteForm, source: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Internal Notes</label>
                  <textarea
                    rows={2}
                    placeholder="Catatan tambahan untuk tim recruitment..."
                    value={inviteForm.notes}
                    onChange={(e) => setInviteForm({ ...inviteForm, notes: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl p-2.5 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="pt-3 border-t border-light flex justify-end gap-2">
                  <Button variant="outline" size="sm" type="button" onClick={() => setShowInviteModal(false)}>
                    Batal
                  </Button>
                  <Button variant="primary" size="sm" type="submit" loading={createInviteMutation.isPending}>
                    Generate Undangan
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: DETAIL INVITATION */}
        {selectedInvitationDetail && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <div>
                  <span className="text-[10px] font-mono font-bold text-primary block">
                    {selectedInvitationDetail.invitation_code}
                  </span>
                  <h3 className="font-extrabold text-base text-dark">{selectedInvitationDetail.full_name}</h3>
                </div>
                <button onClick={() => setSelectedInvitationDetail(null)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-4 text-xs">
                {/* Link Box */}
                <div className="bg-light p-3 rounded-2xl border border-border">
                  <p className="text-[10px] font-bold uppercase text-muted mb-1">Secure Invitation Link</p>
                  <div className="flex items-center justify-between gap-2 bg-white p-2 rounded-xl border border-border font-mono text-[11px] text-dark break-all">
                    <span>
                      {typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref={selectedInvitationDetail.secure_token}
                    </span>
                    <button
                      onClick={() => copyInviteLink(selectedInvitationDetail.secure_token)}
                      className="p-1.5 hover:bg-light rounded-lg text-primary font-bold shrink-0"
                      title="Salin"
                    >
                      <Copy size={14} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 bg-light/50 p-3 rounded-xl border border-border">
                  <div>
                    <span className="text-[10px] text-muted uppercase font-bold block">Status</span>
                    <span className="font-extrabold text-dark uppercase">{selectedInvitationDetail.status}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase font-bold block">Total Klik Link</span>
                    <span className="font-extrabold text-primary">{selectedInvitationDetail.click_count} kali</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase font-bold block">Dikirim Pada</span>
                    <span className="font-bold text-dark">{formatDateTime(selectedInvitationDetail.sent_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase font-bold block">Pertama Diklik</span>
                    <span className="font-bold text-dark">{formatDateTime(selectedInvitationDetail.clicked_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase font-bold block">Terdaftar Pada</span>
                    <span className="font-bold text-dark">{formatDateTime(selectedInvitationDetail.registered_at)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted uppercase font-bold block">Task Pertama Submit</span>
                    <span className="font-bold text-dark">{formatDateTime(selectedInvitationDetail.first_task_submitted_at)}</span>
                  </div>
                </div>

                {selectedInvitationDetail.internal_notes && (
                  <div className="p-2.5 bg-yellow-50 rounded-xl border border-yellow-200 text-yellow-950">
                    <p className="font-bold text-[11px]">Catatan:</p>
                    <p>{selectedInvitationDetail.internal_notes}</p>
                  </div>
                )}

                <div className="pt-3 border-t border-light flex justify-between gap-2">
                  {selectedInvitationDetail.phone && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openWhatsAppInvite(selectedInvitationDetail)}
                      className="!text-xs"
                    >
                      <Phone size={13} className="mr-1.5" /> Kirim via WhatsApp
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => copyInviteLink(selectedInvitationDetail.secure_token)}
                    className="!text-xs"
                  >
                    <Copy size={13} className="mr-1.5" /> Salin Link
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: USER DETAIL (Profile, History, Timeline) */}
        {selectedUserDetailId && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl max-h-[90dvh] overflow-y-auto animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <div>
                  <h3 className="font-extrabold text-base text-dark">
                    {userDetail?.profile?.full_name || 'Detail User'}
                  </h3>
                  <p className="text-xs text-muted">
                    {userDetail?.profile?.email} • {userDetail?.profile?.whatsapp || 'No WA'}
                  </p>
                </div>
                <button onClick={() => setSelectedUserDetailId(null)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              {userDetailLoading ? (
                <CardSkeleton />
              ) : userDetail?.profile ? (
                <div className="space-y-5 text-xs">
                  {/* Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-light p-2.5 rounded-xl border border-border">
                      <span className="text-[10px] text-muted font-bold block uppercase">Akuisisi</span>
                      <AcquisitionBadge type={userDetail.profile.acquisition_type} />
                    </div>
                    <div className="bg-light p-2.5 rounded-xl border border-border">
                      <span className="text-[10px] text-muted font-bold block uppercase">Login Terakhir</span>
                      <strong className="text-dark block">{formatDateTime(userDetail.profile.last_login_at)}</strong>
                    </div>
                    <div className="bg-light p-2.5 rounded-xl border border-border">
                      <span className="text-[10px] text-muted font-bold block uppercase">Task Terakhir</span>
                      <strong className="text-dark block">{formatDateTime(userDetail.profile.last_task_activity_at)}</strong>
                    </div>
                    <div className="bg-light p-2.5 rounded-xl border border-border">
                      <span className="text-[10px] text-muted font-bold block uppercase">Total Saldo Reward</span>
                      <strong className="text-primary money block">Rp{(userDetail.profile.credit_balance || 0).toLocaleString('id-ID')}</strong>
                    </div>
                  </div>

                  {/* Acquisition Info if invited */}
                  {userDetail.profile.invitation && (
                    <div className="bg-purple-50 p-3 rounded-2xl border border-purple-200 text-purple-950">
                      <p className="font-extrabold text-xs mb-1">Informasi Undangan</p>
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>ID: <b>{userDetail.profile.invitation.invitation_code}</b></div>
                        <div>Recruiter: <b>{userDetail.profile.recruiter?.full_name || 'Admin'}</b></div>
                        <div>Campaign: <b>{userDetail.profile.campaign?.campaign_name || '-'}</b></div>
                        <div>Terdaftar: <b>{formatDateTime(userDetail.profile.invitation.registered_at)}</b></div>
                      </div>
                    </div>
                  )}

                  {/* Task History Table */}
                  <div>
                    <h4 className="font-extrabold text-dark uppercase tracking-wider text-[11px] mb-2">
                      Riwayat Aktivitas Task ({userDetail.assignments.length})
                    </h4>
                    {userDetail.assignments.length === 0 ? (
                      <p className="text-muted text-xs italic bg-light p-3 rounded-xl text-center">
                        Pengguna ini belum pernah mengambil atau mengerjakan task.
                      </p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto border border-border rounded-xl">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-light font-bold text-muted border-b border-border">
                            <tr>
                              <th className="p-2">Task</th>
                              <th className="p-2">Waktu Ambil</th>
                              <th className="p-2">Status</th>
                              <th className="p-2 text-right">Reward</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {userDetail.assignments.map((a: any) => (
                              <tr key={a.id}>
                                <td className="p-2 font-medium text-dark line-clamp-1">{a.task?.title || a.task_id}</td>
                                <td className="p-2 text-muted">{formatDateTime(a.created_at)}</td>
                                <td className="p-2">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    a.status === 'approved' ? 'bg-emerald-100 text-emerald-800' :
                                    a.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-blue-100 text-blue-800'
                                  }`}>
                                    {a.status}
                                  </span>
                                </td>
                                <td className="p-2 text-right font-bold text-primary money">
                                  Rp{(a.task?.reward_amount || 0).toLocaleString('id-ID')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Login Logs */}
                  <div>
                    <h4 className="font-extrabold text-dark uppercase tracking-wider text-[11px] mb-2">
                      Riwayat Login ({userDetail.loginLogs.length})
                    </h4>
                    {userDetail.loginLogs.length === 0 ? (
                      <p className="text-muted text-xs italic bg-light p-3 rounded-xl text-center">
                        Belum ada riwayat login tercatat.
                      </p>
                    ) : (
                      <div className="max-h-36 overflow-y-auto border border-border rounded-xl">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-light font-bold text-muted border-b border-border">
                            <tr>
                              <th className="p-2">Waktu</th>
                              <th className="p-2">Device</th>
                              <th className="p-2">Browser / OS</th>
                              <th className="p-2">Metode</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {userDetail.loginLogs.map((l: any) => (
                              <tr key={l.id}>
                                <td className="p-2 text-dark font-medium">{formatDateTime(l.created_at)}</td>
                                <td className="p-2 uppercase font-bold text-[10px] text-muted">{l.device_type || 'desktop'}</td>
                                <td className="p-2 text-muted">{l.browser || '-'} / {l.operating_system || '-'}</td>
                                <td className="p-2 text-muted">{l.login_method || 'password'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* MODAL: CREATE FOLLOW-UP */}
        {showFollowupModal && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <h3 className="font-extrabold text-base text-dark">Tugaskan Follow-up Pengguna</h3>
                <button onClick={() => setShowFollowupModal(false)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!followupForm.assignedTo) {
                    toast.error('Pilih recruiter / admin yang ditugaskan');
                    return;
                  }
                  createFollowupMutation.mutate();
                }}
                className="space-y-3.5 text-xs"
              >
                <div>
                  <label className="block font-bold text-dark mb-1">Pilih Member / Calon</label>
                  <select
                    value={followupForm.userId}
                    onChange={(e) => setFollowupForm({ ...followupForm, userId: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                  >
                    <option value="">Pilih dari User Terdaftar</option>
                    {(userMonitoring?.users || []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.activity_status}) - {u.email}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-dark mb-1">Ditugaskan Kepada *</label>
                    <select
                      value={followupForm.assignedTo}
                      onChange={(e) => setFollowupForm({ ...followupForm, assignedTo: e.target.value })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="">Pilih Recruiter (Ghina / Admin)</option>
                      {recruiters.map((r) => (
                        <option key={r.recruiter_id} value={r.recruiter_id}>
                          {r.recruiter_name} ({r.role})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-dark mb-1">Kategori Masalah</label>
                    <select
                      value={followupForm.category}
                      onChange={(e) => setFollowupForm({ ...followupForm, category: e.target.value as any })}
                      className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="not_started">Not Started (Belum Login)</option>
                      <option value="logged_in_no_task">Logged In - No Task</option>
                      <option value="at_risk">Mulai Pasif (Idle 8-14 Hari)</option>
                      <option value="inactive">Tidak Aktif (&gt; 14 Hari Pasif)</option>
                      <option value="new_registration">New Registration</option>
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Instruksi & Catatan Follow-up</label>
                  <textarea
                    rows={2}
                    placeholder="Contoh: Chat via WA, tanyakan kendala kenapa belum mengerjakan task pertama..."
                    value={followupForm.notes}
                    onChange={(e) => setFollowupForm({ ...followupForm, notes: e.target.value })}
                    className="w-full bg-light border border-border rounded-xl p-2.5 outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                <div className="pt-3 border-t border-light flex justify-end gap-2">
                  <Button variant="outline" size="sm" type="button" onClick={() => setShowFollowupModal(false)}>
                    Batal
                  </Button>
                  <Button variant="primary" size="sm" type="submit" loading={createFollowupMutation.isPending}>
                    Tugaskan Follow-up
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: EDIT INVITATION CODE */}
        {editingRecruiter && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <div>
                  <h3 className="font-extrabold text-base text-dark">Ganti Kode Undangan</h3>
                  <p className="text-xs text-muted">Untuk recruiter: <b className="text-dark">{editingRecruiter.name}</b></p>
                </div>
                <button onClick={() => setEditingRecruiter(null)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newCodeInput.trim().toUpperCase();
                  if (clean.length < 3) {
                    toast.error('Kode minimal 3 karakter');
                    return;
                  }
                  updateCodeMutation.mutate({
                    recruiterId: editingRecruiter.id,
                    newCode: clean,
                  });
                }}
                className="space-y-4 text-xs"
              >
                <div>
                  <label className="block font-bold text-dark mb-1.5">Kode Undangan Baru</label>
                  <input
                    type="text"
                    value={newCodeInput}
                    onChange={(e) => setNewCodeInput(e.target.value.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase())}
                    placeholder="Contoh: GHINA-SF"
                    className="w-full bg-light border-2 border-transparent focus:border-primary focus:bg-white rounded-xl px-3 py-2.5 outline-none font-mono font-bold text-base tracking-wider uppercase text-dark transition-all"
                    maxLength={24}
                    autoFocus
                  />
                  <p className="text-[11px] text-muted mt-1">
                    Huruf kapital, angka, strip (-), atau underscore (_). Min 3 karakter, maks 24 karakter.
                  </p>
                </div>

                <div className="bg-light p-3 rounded-2xl border border-border">
                  <span className="text-[10px] font-bold text-muted uppercase block mb-1">Preview Link Undangan</span>
                  <p className="font-mono text-xs text-primary font-bold break-all">
                    {typeof window !== 'undefined' ? window.location.origin : 'https://penghasilantambahan.com'}/register?ref={newCodeInput.trim() || editingRecruiter.currentCode}
                  </p>
                </div>

                <div className="pt-2 flex justify-end gap-2 border-t border-light">
                  <Button variant="outline" size="sm" type="button" onClick={() => setEditingRecruiter(null)}>
                    Batal
                  </Button>
                  <Button variant="primary" size="sm" type="submit" loading={updateCodeMutation.isPending}>
                    Simpan Kode Baru
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: GUARANTEE CONFIG */}
        {showGuaranteeConfigModal && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl animate-scale-in">
              <div className="flex items-center justify-between pb-3 border-b border-light mb-4">
                <div>
                  <h3 className="font-extrabold text-base text-dark">Konfigurasi Jaminan Bulanan</h3>
                  <p className="text-xs text-muted">Sesuaikan target nominal dan kode referral yang dijamin.</p>
                </div>
                <button onClick={() => setShowGuaranteeConfigModal(false)} className="text-muted hover:text-dark">
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateGuaranteeConfigMutation.mutate(guaranteeConfigForm);
                }}
                className="space-y-4 text-xs"
              >
                <div>
                  <label className="block font-bold text-dark mb-1">Target Nominal Jaminan (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={guaranteeConfigForm.amount}
                    onChange={(e) => setGuaranteeConfigForm({ ...guaranteeConfigForm, amount: parseInt(e.target.value) || 0 })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none font-mono font-bold text-sm"
                    required
                  />
                  <p className="text-[11px] text-muted mt-1">Default: Rp20.000. Member akan di-top up jika penghasilan task di bawah angka ini.</p>
                </div>

                <div>
                  <label className="block font-bold text-dark mb-1">Kode Referral yang Dijamin</label>
                  <input
                    type="text"
                    value={guaranteeConfigForm.referralCode}
                    onChange={(e) => setGuaranteeConfigForm({ ...guaranteeConfigForm, referralCode: e.target.value.toUpperCase() })}
                    className="w-full bg-light border border-border rounded-xl px-3 py-2 outline-none font-mono font-bold text-sm uppercase"
                    required
                  />
                  <p className="text-[11px] text-muted mt-1">Default: INTERN. Berlaku untuk member yang mendaftar via kode ini.</p>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="checkbox"
                    id="cfgActive"
                    checked={guaranteeConfigForm.isActive}
                    onChange={(e) => setGuaranteeConfigForm({ ...guaranteeConfigForm, isActive: e.target.checked })}
                    className="rounded text-primary focus:ring-primary h-4 w-4"
                  />
                  <label htmlFor="cfgActive" className="font-bold text-dark cursor-pointer select-none">
                    Aktifkan Program Jaminan Bulanan Otomatis
                  </label>
                </div>

                <div className="pt-3 border-t border-light flex justify-end gap-2">
                  <Button variant="outline" size="sm" type="button" onClick={() => setShowGuaranteeConfigModal(false)}>
                    Batal
                  </Button>
                  <Button variant="primary" size="sm" type="submit" loading={updateGuaranteeConfigMutation.isPending}>
                    Simpan Konfigurasi
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
