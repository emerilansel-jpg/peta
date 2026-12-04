import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ExternalLink, Check, Camera, Link as LinkIcon, X,
  ArrowRight, MessageCircle, Target, Sparkles, Copy, Image as ImageIcon, Video, User, Flag, AlertTriangle, Download,
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { Card } from '../components/Card';
import { Button } from '../components/Button';
import { CardSkeleton } from '../components/Skeleton';
import { ConfettiBurst } from '../components/Confetti';
import { supabase } from '../lib/supabase';
import {
  createTaskAssignment,
  submitAssignmentProof,
  uploadTaskProofImage,
  getMyYouTubeAccounts,
  calculateFileSha256,
  verifyTaskUrl,
  reportBrokenTask,
  isInvalidOrSearchTaskUrl,
  getMyReviewImage,
  getReviewImageSignedUrl,
  getTaskSlotAssetSummary,
  downloadReviewImageFile,
} from '../lib/api';
import { AdminSlotAssetsPanel } from '../components/AdminSlotAssetsPanel';
import { stripClientSuppliedTexts } from '../lib/internalText';
import { WHATSAPP_GROUP_URL } from '../lib/config';
import { toast } from '../components/Toast';
import { TaskIdBadge } from '../components/TaskIdBadge';

type Stage = 'preview' | 'submit' | 'done';

export function TaskDetail() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [, setUser] = React.useState<any>(null);
  const [isAdminViewer, setIsAdminViewer] = React.useState(false);
  const [adminInspectOpen, setAdminInspectOpen] = React.useState(true);
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = React.useState('');
  const [draftComment, setDraftComment] = React.useState('');
  const [userNote, setUserNote] = React.useState('');
  const [proofUrl, setProofUrl] = React.useState('');
  const [submittedUsername, setSubmittedUsername] = React.useState('');
  const [proofImageUrl, setProofImageUrl] = React.useState<string | null>(null);
  const [proofImageHash, setProofImageHash] = React.useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = React.useState(false);
  const [stage, setStage] = React.useState<Stage>('preview');
  const [assignmentId, setAssignmentId] = React.useState<string>('');
  const [threadOpened, setThreadOpened] = React.useState(false);
  const [confetti, setConfetti] = React.useState(false);
  const [checkingExistingAssignment, setCheckingExistingAssignment] = React.useState(true);
  const [trustpilotConfirmed, setTrustpilotConfirmed] = React.useState(false);
  const [yelpConfirmed, setYelpConfirmed] = React.useState(false);
  const [clutchConfirmed, setClutchConfirmed] = React.useState(false);
  const [avvoVpnConfirmed, setAvvoVpnConfirmed] = React.useState(false);
  const [avvoEnglishNameConfirmed, setAvvoEnglishNameConfirmed] = React.useState(false);
  const [yelpVpnConfirmed, setYelpVpnConfirmed] = React.useState(false);
  const [yelpSearchFirstConfirmed, setYelpSearchFirstConfirmed] = React.useState(false);
  // Review categories only: worker confirms the post is STILL live (visible
  // to public, not hidden by platform filters) at the moment of submit.
  const [liveProofConfirmed, setLiveProofConfirmed] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { navigate('/login'); return; }
      setUser(data.user);
      const { data: userRow } = await supabase
        .from('users')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();
      setIsAdminViewer(userRow?.role === 'admin' || userRow?.role === 'lead');
      const { data: accs } = await supabase
        .from('reddit_accounts')
        .select('*')
        .eq('user_id', data.user.id)
        .eq('is_active', true)
        .order('created_at', { ascending: false });
      if (accs) {
        setAccounts(accs);
        setSelectedAccountId(accs[0]?.id || '');
      }
      const accountIds = (accs || []).map((a) => a.id);
      const accountFilter = accountIds.length
        ? `reddit_account_id.in.(${accountIds.join(',')})`
        : 'reddit_account_id.is.null';
      const { data: existing } = await supabase
        .from('task_assignments')
        .select('id, status, draft_comment, user_note, proof_url, submitted_username, proof_image_url, proof_image_hash')
        .eq('task_id', taskId)
        .or(`user_id.eq.${data.user.id},${accountFilter}`)
        .in('status', ['in_progress', 'submitted'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing?.id) {
        setAssignmentId(existing.id);
        setDraftComment(existing.draft_comment || '');
        setUserNote(existing.user_note || '');
        setProofUrl(existing.proof_url || '');
        setSubmittedUsername(existing.submitted_username || '');
        setProofImageUrl(existing.proof_image_url || null);
        setProofImageHash(existing.proof_image_hash || null);
        setLiveProofConfirmed((existing.user_note || '').includes('[LIVE-OK]'));
        setStage(existing.status === 'submitted' ? 'done' : 'submit');
      }
      setCheckingExistingAssignment(false);
    })();
  }, [navigate, taskId]);

  const { data: task, isLoading: taskLoading } = useQuery({
    queryKey: ['task', taskId],
    queryFn: async () => {
      // Strategy 1: Direct query (works for publicly active tasks)
      const { data: direct } = await supabase.from('tasks').select('*').eq('id', taskId).single();
      if (direct) return direct;

      // Strategy 2: If the user has a valid assignment, fetch via
      // SECURITY DEFINER RPC that bypasses RLS. This handles tasks
      // whose status was changed (paused/completed/hidden) after the
      // user claimed them.
      const { data: rpcTask, error: rpcError } = await supabase
        .rpc('get_task_for_assignment_holder', { p_task_id: taskId });
      if (rpcTask) return rpcTask;

      // Surface RPC errors for debugging, but don't leak to user
      if (rpcError) console.warn('get_task_for_assignment_holder RPC error:', rpcError);

      return null;
    },
    enabled: !!taskId,
  });
  const category = task?.task_category || task?.task_type;
  const isRedditTask = Boolean(
    category === 'reddit_upvote' ||
    category === 'reddit_comment' ||
    category === 'reddit_post_thread' ||
    category === 'reddit_challenge' ||
    category?.startsWith('reddit_') ||
    task?.platform?.toLowerCase() === 'reddit'
  );
  const isLinkedInLike = category === 'linkedin_like';
  const isLinkedInFollow = category === 'linkedin_follow';
  const isLinkedInComment = category === 'linkedin_comment';
  const isLinkedIn = isLinkedInLike || isLinkedInFollow || isLinkedInComment;
  const isTrustpilotReview = category === 'trustpilot_review';
  const isGoogleMapsReview = category === 'google_maps_review' || category === 'google_maps_review_targeted';
  const isYelpReview = category === 'yelp_review';
  const isClutchEnglish = category === 'clutch_review_english';
  const isClutchReview = category === 'clutch_review' || isClutchEnglish;
  const isFacebookGroupComment = category === 'facebook_group_comment';
  const isFacebookPageReview = category === 'facebook_page_review';
  const isAvvoComment = category === 'avvo_review' || category === 'avvo_comment';
  const isQuoraUpvote = category === 'quora_upvote';
  const isUpvote = (category === 'reddit_upvote' || isQuoraUpvote || task?.task_type === 'upvote') && !isLinkedIn && !isTrustpilotReview && !isGoogleMapsReview && !isYelpReview && !isClutchReview;
  const isForumComment = category === 'forum_comment' || (category === 'comment' && !isRedditTask);
  const isYouTubeUpload = category === 'youtube_upload';
  // Keep in sync with claim_task_assignment timeout (migration 20261118000000).
  const claimWindowLabel = isYouTubeUpload ? '4 Jam' : '3 Jam';
  const isPreferredSource = category === 'preferred_source';
  const isComment = isForumComment || category === 'reddit_comment' || isLinkedInComment || isTrustpilotReview || isGoogleMapsReview || isYelpReview || isClutchReview || isFacebookGroupComment || isFacebookPageReview || isAvvoComment || task?.task_type === 'comment';
  const isNoAccountNeeded = !isRedditTask;
  const platformLabel = task ? platformForTask(task) : 'Forum';

  // Google Maps review: client-supplied photo bound to MY assignment at claim
  // time (migration 20261120000000). Each reviewer gets a distinct photo.
  const [downloadingReviewPhoto, setDownloadingReviewPhoto] = React.useState(false);

  const { data: slotAssetSummary } = useQuery({
    queryKey: ['taskSlotAssetSummary', taskId],
    queryFn: () => getTaskSlotAssetSummary(taskId!),
    enabled: !!taskId,
  });

  const {
    data: reviewImage = null,
    isLoading: reviewImageLoading,
    isError: reviewImageQueryError,
    refetch: loadAssignedReviewImage,
  } = useQuery({
    queryKey: ['myReviewImage', taskId, assignmentId],
    queryFn: async () => {
      const path = await getMyReviewImage(taskId!);
      if (!path) return null;
      const url = await getReviewImageSignedUrl(path);
      if (!url) throw new Error('signed_url_failed');
      return { path, url };
    },
    enabled: Boolean(isGoogleMapsReview && assignmentId && taskId),
    retry: 1,
  });
  const reviewImageFailed = Boolean(
    isGoogleMapsReview &&
    assignmentId &&
    !reviewImageLoading &&
    !reviewImage &&
    (reviewImageQueryError || slotAssetSummary?.my_assignment_has_image),
  );

  const handleDownloadReviewPhoto = async (
    target?: { path: string; url?: string | null; prefix?: string },
  ) => {
    const path = target?.path || reviewImage?.path;
    const url = target?.url ?? reviewImage?.url;
    if (!path || downloadingReviewPhoto) return;
    setDownloadingReviewPhoto(true);
    try {
      const outcome = await downloadReviewImageFile(
        path,
        url,
        target?.prefix || 'google-maps-review-foto',
      );
      if (outcome === 'downloaded') {
        toast.success('Foto berhasil diunduh! Lampirkan pada ulasan Google Maps kamu.');
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengunduh foto review.');
    } finally {
      setDownloadingReviewPhoto(false);
    }
  };

  const [reportingBroken, setReportingBroken] = React.useState(false);
  const [showReportMenu, setShowReportMenu] = React.useState(false);

  const handleReportBroken = async (reason: 'no_link' | 'gone_410' | 'not_found_404' | 'closed_topic' | 'other') => {
    if (!taskId || reportingBroken) return;
    setReportingBroken(true);
    try {
      const check = task?.target_url
        ? await verifyTaskUrl(task.target_url)
        : { broken: true, reason: 'Task tidak memiliki target URL.' };
      const res = await reportBrokenTask({
        taskId,
        reason,
        detail: check.reason || `Dilaporkan member: ${reason}`,
        verifiedBroken: check.broken,
      });
      if (res.paused) {
        toast.success('Laporan terverifikasi! Task otomatis dinonaktifkan & slot dilepas. Terima kasih 🙏');
      } else {
        toast.success('Laporan terkirim ke admin & slot kamu sudah dilepas. Silakan kerjakan task lain 🙏');
      }
      navigate('/tasks', { replace: true });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengirim laporan');
    } finally {
      setReportingBroken(false);
      setShowReportMenu(false);
    }
  };

  const { data: myYtAccounts = [] } = useQuery({
    queryKey: ['myYouTubeAccounts'],
    queryFn: getMyYouTubeAccounts,
    enabled: isYouTubeUpload,
  });
  const approvedYtAccount = myYtAccounts.find((a) => a.verification_status === 'approved' && a.is_active);

  const startMutation = useMutation({
    mutationFn: () => createTaskAssignment(taskId!, isNoAccountNeeded ? null : (selectedAccountId || null)),
    onSuccess: (a: { id: string; draft_comment?: string | null }) => {
      setAssignmentId(a.id);
      if (a.draft_comment) setDraftComment(a.draft_comment);
      queryClient.invalidateQueries({ queryKey: ['taskSlotAssetSummary', taskId] });
      setStage('submit');
    },
    onError: (e: unknown) => {
      const message = e instanceof Error ? e.message : 'Gagal memulai task';
      toast.error(message);
      if (/quota|penuh|tidak aktif|sudah tidak aktif/i.test(message)) {
        setTimeout(() => navigate('/tasks'), 900);
      }
    },
  });

  // Explicit start: user clicks "Mulai Kerjakan Tugas" in preview stage.
  // Auto-start is disabled to prevent accidental slot claims on simple page view.

  const submitMutation = useMutation({
    mutationFn: async () => {
      await submitAssignmentProof(assignmentId, {
        proof_url: proofUrl || proofImageUrl || '',
        submitted_url: proofUrl || undefined,
        submitted_username: submittedUsername || undefined,
        draft_comment: !isForumComment ? (draftComment || undefined) : undefined,
        proof_urls: proofImageUrl ? [proofImageUrl] : [],
        // [LIVE-OK] = worker confirmed the post is still publicly visible at
        // submit time. Admin sees this marker in the approval queue.
        user_note: [
          userNote.trim(),
          liveProofConfirmed && isReviewCategory ? '[LIVE-OK]' : '',
          isAvvoComment && avvoVpnConfirmed ? '[VPN-WINDSCRIBE]' : '',
          isAvvoComment && avvoEnglishNameConfirmed ? '[BULE-ACCOUNT]' : '',
          isYelpReview && yelpVpnConfirmed ? '[VPN-ACTIVE]' : '',
          isYelpReview && yelpSearchFirstConfirmed ? '[SEARCH-FIRST]' : '',
          isYelpReview ? '[BULE-ACCOUNT]' : '',
        ].filter(Boolean).join(' ') || null,
        proof_image_url: proofImageUrl || null,
        proof_image_hash: proofImageHash || null,
      });
    },
    onSuccess: () => {
      setStage('done');
      setConfetti(true);
      toast.success('Tersubmit! Admin verifikasi kelayakan & bukti tayang max 3 hari (72 jam).');
    },
    onError: (e: any) => toast.error(e?.message || 'Gagal submit task'),
  });

  const handleProofFile = async (file: File | null | undefined) => {
    if (!file) return;
    if (file.size > 5_000_000) {
      toast.error('Foto > 5MB. Kompres dulu atau pilih yang lebih kecil.');
      return;
    }
    setUploadingProof(true);
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (authError || !data?.user) {
        throw new Error('Sesi belum aktif. Coba refresh halaman dan login ulang.');
      }
      try {
        const hash = await calculateFileSha256(file);
        setProofImageHash(hash);
      } catch (hashErr) {
        console.warn('Hash computation skipped/failed', hashErr);
      }
      const url = await uploadTaskProofImage({ userId: data.user.id, taskId: taskId!, file });
      setProofImageUrl(url);
      toast.success('Screenshot ter-upload');
    } catch (e: any) {
      const message = e?.message || String(e);
      // Surface uuid-syntax errors in a human way; usually means the storage
      // policy/bucket is missing or the auth token was not supplied.
      if (/invalid input syntax for type uuid/i.test(message)) {
        toast.error('Upload gagal: konfigurasi storage belum siap atau sesi expired. Coba refresh dan login ulang.');
      } else {
        toast.error(`Upload gagal: ${message}`);
      }
    } finally {
      setUploadingProof(false);
    }
  };

  if (taskLoading) {
    return <Layout userRole="army"><CardSkeleton /></Layout>;
  }
  if (!task) {
    return (
      <Layout userRole="army">
        <div className="max-w-md mx-auto text-center py-12">
          <h2 className="text-2xl font-extrabold mb-2">Task tidak ditemukan</h2>
          <Button onClick={() => navigate('/tasks')} variant="primary" fullWidth>Kembali ke daftar</Button>
        </div>
      </Layout>
    );
  }

  const minutes = task.reward_amount > 15000 ? '5-10' : '3-5';
  // Comment text the member is expected to post. For forum tasks the brief holds
  // the comment; fall back to description when the admin left brief empty
  // (QA3: empty-brief forum tasks could never be submitted — submit stayed disabled).
  // Standard-brief descriptions (marker-only) yield an empty commentPost, so the
  // final fallback is the raw description — never block the member.
  const isReviewCategory = isGoogleMapsReview || isTrustpilotReview || isYelpReview || isClutchReview || isFacebookPageReview || isAvvoComment;
  const hasPerSlotDraftIsolation = Boolean(
    slotAssetSummary?.is_per_slot_allocation ||
    Number(task.max_assignments || 1) > 1 ||
    isReviewCategory ||
    draftComment?.trim(),
  );
  const cleanedRawBrief = stripClientSuppliedTexts(
    stripInternalBriefMarkers(task.brief),
    { stripSingular: hasPerSlotDraftIsolation },
  );
  const generalBriefGuide = (cleanedRawBrief || task.description || '').trim();
  const parsedBriefPreview = splitForumBrief(cleanedRawBrief || task.description || '');
  const commentPost =
    parsedBriefPreview.commentPost.trim() ||
    (task.description || '').trim();
  // Comment tasks must have a non-empty comment text before submit.
  const hasCommentText = isComment
    ? (isForumComment || category === 'reddit_comment'
        ? !!(draftComment?.trim() || commentPost || userNote.trim())
        : !!draftComment?.trim())
    : true;
  const canSubmit = isGoogleMapsReview
    ? !!proofImageUrl && !!submittedUsername.trim() && liveProofConfirmed && !!assignmentId
    : isTrustpilotReview
    ? !!proofImageUrl && !!submittedUsername.trim() && trustpilotConfirmed && liveProofConfirmed && !!assignmentId
    : isYelpReview
    ? !!proofImageUrl && !!submittedUsername.trim() && yelpConfirmed && yelpVpnConfirmed && yelpSearchFirstConfirmed && liveProofConfirmed && !!assignmentId
    : isAvvoComment
    ? !!proofImageUrl && !!proofUrl.trim() && !!submittedUsername.trim() && avvoVpnConfirmed && avvoEnglishNameConfirmed && liveProofConfirmed && !!assignmentId
    : isClutchReview
    ? !!proofImageUrl && !!submittedUsername.trim() && clutchConfirmed && liveProofConfirmed && !!assignmentId
    : isFacebookPageReview
    ? !!proofImageUrl && !!proofUrl.trim() && !!submittedUsername.trim() && liveProofConfirmed && !!assignmentId && hasCommentText
    : (isLinkedInLike || isLinkedInFollow)
    ? !!proofImageUrl && !!submittedUsername.trim() && !!assignmentId
    : isLinkedInComment
    ? !!proofImageUrl && !!proofUrl.trim() && !!submittedUsername.trim() && !!assignmentId && (hasCommentText || !!userNote.trim() || !!draftComment?.trim())
    : (isUpvote || isPreferredSource)
    ? !!proofImageUrl && !!assignmentId
    : isYouTubeUpload
    ? !!proofUrl.trim() && !!assignmentId
    : !!proofUrl.trim() && !!submittedUsername.trim() && !!assignmentId && hasCommentText;

  // ----- DONE STAGE — celebrate + nudge to the next high-value action -----
  if (stage === 'done') {
    return (
      <Layout userRole="army">
        <ConfettiBurst active={confetti} onDone={() => setConfetti(false)} />
        <div className="max-w-2xl mx-auto pb-8">
          <Card className="bg-gradient-to-br from-success/15 via-success/5 to-secondary/10 ring-success/30 text-center py-7">
            <div className="mb-2 flex justify-center">
              <TaskIdBadge task={task} showLabel />
            </div>
            <h1 className="text-3xl font-extrabold text-success mb-2">Tersubmit!</h1>
            <p className="text-base text-dark/85 mb-4">
              Admin lagi verify screenshot kamu sekarang.
            </p>

            <div className="bg-white rounded-2xl p-4 mb-5 ring-1 ring-success/30 max-w-sm mx-auto">
              <p className="text-xs uppercase font-bold tracking-wide text-muted mb-1">
                Estimasi approval
              </p>
              <p className="text-xl font-extrabold text-success leading-tight">
                Max 3 hari kerja
              </p>
              <p className="text-sm text-muted mt-1">
                Biasanya jauh lebih cepat - <b className="text-success">rata-rata 24 jam</b>.
                Kalau approved, reward <b className="money">Rp{task.reward_amount.toLocaleString('id-ID')}</b> otomatis masuk saldo.
              </p>
            </div>

            <p className="text-sm font-bold mb-3 text-dark">
              Sambil nunggu, jangan diem aja
            </p>
          </Card>

          {/* 3 Next-action CTAs — ordered by earning leverage */}
          <div className="space-y-2 mt-3">
            <button
              onClick={() => navigate('/tasks')}
              className="w-full bg-primary hover:brightness-110 text-white rounded-2xl p-4 flex items-center gap-3 tap-shrink shadow-sm"
            >
              <div className="w-11 h-11 bg-white/20 rounded-xl grid place-items-center shrink-0">
                <Target size={22} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <p className="font-extrabold text-base leading-tight">Lakuin task lain dulu</p>
                <p className="text-xs opacity-90 mt-0.5">
                  Cuan dobel - bisa kerjain task aktif lain selagi nunggu approval.
                </p>
              </div>
              <ArrowRight size={20} className="shrink-0" />
            </button>

            <button
              onClick={() => navigate('/reddit-army')}
              className="w-full bg-white hover:bg-light text-dark rounded-2xl p-4 flex items-center gap-3 tap-shrink ring-1 ring-yellow-300"
            >
              <div className="w-11 h-11 bg-yellow-100 text-yellow-700 rounded-xl grid place-items-center shrink-0">
                <Sparkles size={22} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <p className="font-extrabold text-base leading-tight">🎖️ Reddit Army Program</p>
                <p className="text-xs text-muted mt-0.5">
                  Bonus Rp100K + passive income harian. Cek challenge &amp; progress kamu.
                </p>
              </div>
              <ArrowRight size={20} className="shrink-0 text-muted" />
            </button>

            <button
              onClick={() => window.open(WHATSAPP_GROUP_URL, '_blank')}
              className="w-full bg-white hover:bg-light text-dark rounded-2xl p-4 flex items-center gap-3 tap-shrink ring-1 ring-success/40"
            >
              <div className="w-11 h-11 bg-success/15 text-success rounded-xl grid place-items-center shrink-0">
                <MessageCircle size={22} />
              </div>
              <div className="flex-1 text-left min-w-0">
                <p className="font-extrabold text-base leading-tight">Join grup WhatsApp</p>
                <p className="text-xs text-muted mt-0.5">
                  Task baru di-broadcast di sana real-time. Yang ga gabung = ketinggalan slot.
                </p>
              </div>
              <ArrowRight size={20} className="shrink-0 text-muted" />
            </button>
          </div>

          <button
            onClick={() => navigate('/tasks')}
            className="w-full mt-5 text-sm text-muted font-semibold hover:text-dark tap-shrink py-2"
          >
            Kembali ke daftar task
          </button>
        </div>
      </Layout>
    );
  }

  // Loading state
  if (taskLoading || checkingExistingAssignment) {
    return (
      <Layout userRole="army">
        <div className="max-w-2xl mx-auto pb-24 sm:pb-0">
          <button
            onClick={() => navigate('/tasks')}
            className="text-muted hover:text-dark flex items-center gap-1 text-sm font-semibold mb-3"
          >
            <ArrowLeft size={16} /> Semua Tugas
          </button>
          <CardSkeleton />
        </div>
      </Layout>
    );
  }

  if (!task) {
    return (
      <Layout userRole="army">
        <div className="max-w-2xl mx-auto pb-8">
          <button
            onClick={() => navigate('/tasks')}
            className="text-muted hover:text-dark flex items-center gap-1 text-sm font-semibold mb-3"
          >
            <ArrowLeft size={16} /> Semua Tugas
          </button>
          <Card>
            <p className="text-sm text-muted">Task tidak ditemukan atau sudah tidak aktif.</p>
          </Card>
        </div>
      </Layout>
    );
  }

  // ----- NO REDDIT ACCOUNT: only block Reddit-specific tasks. Forum / YouTube
  // / Preferred Source / LinkedIn tasks can be completed without a Reddit account.
  if (accounts.length === 0 && !isNoAccountNeeded) {
    return (
      <Layout userRole="army">
        <div className="max-w-2xl mx-auto pb-8">
          <button
            onClick={() => navigate('/tasks')}
            className="text-muted hover:text-dark flex items-center gap-1 text-sm font-semibold mb-3"
          >
            <ArrowLeft size={16} /> Semua Tugas
          </button>
          <Card>
            <p className="text-sm text-muted">
              {isForumComment ? 'Belum ada profil task terhubung.' : 'Belum ada akun Reddit terhubung.'}{' '}
              <button onClick={() => navigate('/onboarding')} className="text-primary font-bold underline">
                Selesaikan setup dulu
              </button>.
            </p>
          </Card>
        </div>
      </Layout>
    );
  }

  // ----- PREVIEW STAGE — manual explicit start flow -----
  if (stage === 'preview') {
    return (
      <Layout userRole="army">
        <div className="max-w-2xl mx-auto pb-24 sm:pb-0">
          <button
            onClick={() => navigate('/tasks')}
            className="text-muted hover:text-dark flex items-center gap-1 text-sm font-semibold mb-3"
          >
            <ArrowLeft size={16} /> Semua Tugas
          </button>

          {/* Reward header */}
          <Card className="mb-4 bg-gradient-to-br from-primary/10 via-yellow-50 to-secondary/10 ring-primary/20">
            <div className="flex items-start gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <TaskIdBadge task={task} showLabel />
                  <span className="text-[10px] font-bold uppercase tracking-wide bg-primary/15 text-primary px-2 py-0.5 rounded-full">
                    {isQuoraUpvote ? 'Quora Up Vote' : isUpvote ? 'Upvote' : isPreferredSource ? 'Preferred Source' : isTrustpilotReview ? 'Trustpilot Review' : isGoogleMapsReview ? 'Google Maps Review' : isComment ? `${platformLabel} Comment` : isYouTubeUpload ? 'YouTube Upload' : `${platformLabel} Task`}
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-extrabold mb-2 leading-tight">{task.title}</h1>
                <p className="text-sm text-muted line-clamp-2">{task.description}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted">
                  <span>{minutes} min</span>
                  <span>{task.current_assignments}/{task.max_assignments} dikerjakan</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[10px] text-muted uppercase font-bold tracking-wide">Reward</p>
                <p className="text-2xl sm:text-3xl font-extrabold text-primary money leading-none">
                  Rp{task.reward_amount.toLocaleString('id-ID')}
                </p>
              </div>
            </div>
          </Card>

          {/* Brief / Persyaratan Preview */}
          <Card className="mb-4">
            <h2 className="text-sm font-bold uppercase tracking-wide text-muted mb-2">Instruksi & Brief Tugas</h2>

            {/* Target URL Preview — members can inspect the link BEFORE locking their slot */}
            {task.target_url && !isInvalidOrSearchTaskUrl(task.target_url) ? (
              <a
                href={task.target_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-3 flex items-center justify-between bg-light/70 rounded-xl px-3.5 py-2.5 ring-1 ring-border hover:ring-primary/50 transition tap-shrink"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] text-muted uppercase font-bold tracking-wide">Target Link</p>
                  <p className="text-xs font-bold truncate text-primary">{task.target_url}</p>
                </div>
                <span className="ml-2 shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-primary bg-primary/10 px-2.5 py-1 rounded-lg">
                  Cek Link <ExternalLink size={12} />
                </span>
              </a>
            ) : (
              <div className="mb-3 p-3 rounded-xl bg-amber-50 ring-1 ring-amber-300 text-xs text-amber-950 flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <p className="font-bold">Target link tidak tersedia / belum valid</p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {category === 'reddit_challenge'
                      ? 'Misi Reddit Army dikerjakan melalui halaman Program Reddit Army.'
                      : 'Jika tugas ini tidak memiliki link diskusi yang bisa dibuka, laporkan agar tim langsung memperbaikinya.'}
                  </p>
                </div>
              </div>
            )}

            <div className="bg-light/60 p-3 rounded-xl ring-1 ring-border mb-3 text-xs leading-relaxed whitespace-pre-line text-dark">
              {task.description || 'Ikuti instruksi sesuai brief task saat pengerjaan.'}
            </div>
            {cleanedRawBrief && (() => {
              const parsed = splitForumBrief(cleanedRawBrief);
              const draftText = parsed.commentPost?.trim();
              const guideText = parsed.standardBrief?.trim();
              if (!draftText && !guideText) return null;
              return (
                <div className="space-y-2 mb-3">
                  {draftText && (
                    <div className="bg-yellow-50 ring-1 ring-yellow-300 rounded-xl p-3 text-xs leading-relaxed text-yellow-950">
                      <p className="text-[10px] font-bold uppercase text-yellow-900 mb-1">
                        {slotAssetSummary?.is_per_slot_allocation
                          ? 'Brief Panduan Tugas'
                          : isTrustpilotReview || isYelpReview || isClutchReview || isGoogleMapsReview
                          ? 'Brief & Draft Ulasan'
                          : isComment
                          ? 'Draft Komentar'
                          : 'Panduan Tugas'}
                      </p>
                      <p className="whitespace-pre-line">{draftText}</p>
                    </div>
                  )}
                  {guideText && (
                    <div className="bg-blue-50 ring-1 ring-blue-200 rounded-xl p-3 text-xs leading-relaxed text-blue-950">
                      <p className="text-[10px] font-bold uppercase text-blue-900 mb-1">Panduan Posting</p>
                      <p className="whitespace-pre-line">{guideText}</p>
                    </div>
                  )}
                </div>
              );
            })()}

            {slotAssetSummary?.is_per_slot_allocation && (
              <div className="mb-3 p-3.5 rounded-xl bg-amber-50 ring-2 ring-amber-300 text-xs text-amber-950 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-extrabold text-amber-900 uppercase tracking-wide flex items-center gap-1.5">
                    📦 Jatah 1 Army = {slotAssetSummary.total_drafts > 0 ? '1 Draf' : ''}{slotAssetSummary.total_drafts > 0 && slotAssetSummary.total_images > 0 ? ' + ' : ''}{slotAssetSummary.total_images > 0 ? '1 Foto Unik' : ''}
                  </p>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {slotAssetSummary.total_drafts > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-white ring-1 ring-amber-300 text-[10px] font-bold text-amber-900">
                        Draf tersedia: {slotAssetSummary.available_drafts}/{slotAssetSummary.total_drafts}
                      </span>
                    )}
                    {slotAssetSummary.total_images > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-orange-100 ring-1 ring-orange-300 text-[10px] font-bold text-orange-900">
                        Foto tersedia: {slotAssetSummary.available_images}/{slotAssetSummary.total_images}
                      </span>
                    )}
                  </div>
                </div>
                <p className="leading-relaxed">
                  Supaya aman & gak bentrok dengan worker lain, setiap army hanya mendapat jatah{' '}
                  <b>
                    {slotAssetSummary.total_drafts > 0 ? '1 draf ulasan' : ''}
                    {slotAssetSummary.total_drafts > 0 && slotAssetSummary.total_images > 0 ? ' dan ' : ''}
                    {slotAssetSummary.total_images > 0 ? '1 foto khusus dari klien' : ''}
                  </b>{' '}
                  untuk slot yang diambil.
                </p>
                <p className="text-[11px] font-semibold text-amber-900">
                  👉 Klik <b>&ldquo;Mulai Kerjakan Tugas →&rdquo;</b> di bawah untuk mengunci slot kamu — 1 draf{slotAssetSummary.total_images > 0 ? ' & 1 foto yang bisa langsung di-download' : ''} khusus jatahmu akan terbuka di Step 2.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {slotAssetSummary.total_drafts > 0 && (
                    <div className="p-2.5 rounded-lg bg-white/80 ring-1 ring-amber-200 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-amber-900">📝 Jatah Draf Kamu</p>
                        <p className="text-[11px] text-muted">1 draf review (siap copy di Step 2)</p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 shrink-0">
                        🔒 Terkunci
                      </span>
                    </div>
                  )}
                  {slotAssetSummary.total_images > 0 && (
                    <div className="p-2.5 rounded-lg bg-white/80 ring-1 ring-orange-200 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-orange-900">📷 Jatah Foto Kamu</p>
                        <p className="text-[11px] text-muted">1 foto unik (siap download di Step 2)</p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 text-orange-900 shrink-0">
                        🔒 Terkunci
                      </span>
                    </div>
                  )}
                </div>

                {isAdminViewer && task.source_order_id && (
                  <div className="pt-2.5 border-t border-amber-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-extrabold text-amber-900">
                        🔐 Inspeksi Admin: Aset Per Slot ({slotAssetSummary.total_drafts} draf · {slotAssetSummary.total_images} foto)
                      </span>
                      <button
                        type="button"
                        onClick={() => setAdminInspectOpen((prev) => !prev)}
                        className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white ring-1 ring-amber-300 text-amber-900 hover:bg-amber-100"
                      >
                        {adminInspectOpen ? 'Sembunyikan' : 'Tampilkan Semua Slot'}
                      </button>
                    </div>
                    {adminInspectOpen && (
                      <AdminSlotAssetsPanel
                        orderId={task.source_order_id}
                        enabled={isAdminViewer}
                        tone="amber"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {isYouTubeUpload ? (
              !approvedYtAccount ? (
                <div className="p-4 bg-red-50 rounded-2xl border border-red-200 text-xs mb-4">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white grid place-items-center shrink-0">
                      <Video size={16} />
                    </div>
                    <div className="flex-1">
                      <h4 className="font-extrabold text-red-950 text-sm mb-1">Wajib Verifikasi YouTube Step 3</h4>
                      <p className="text-muted leading-relaxed mb-3">
                        Task ini mewajibkan channel YouTube yang sudah mengaktifkan <b>Fitur Lanjutan (Advanced Features)</b> di YouTube Studio agar link eksternal di deskripsi video bisa diklik penonton.
                      </p>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => navigate('/account')}
                        className="!text-xs"
                      >
                        Verifikasi Channel di Menu Akun →
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-900 mb-4 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-emerald-700 block">Channel Terverifikasi:</span>
                    <strong className="text-dark">{approvedYtAccount.channel_name}</strong>
                  </div>
                  <span className="font-bold text-emerald-700 flex items-center gap-1 text-[11px]">
                    <Check size={14} /> Tier 3 Aktif
                  </span>
                </div>
              )
            ) : isTrustpilotReview ? (
              <div className="space-y-3 mb-4">
                <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-300 text-xs">
                  <div className="flex items-start gap-2.5">
                    <span className="text-xl shrink-0">🛡️</span>
                    <div className="flex-1">
                      <h4 className="font-extrabold text-emerald-950 text-sm mb-1">Wajib Pakai VPN US / UK</h4>
                      <p className="text-emerald-900 leading-relaxed mb-2.5">
                        Sebelum membuka link Trustpilot dan menulis review, <b>wajib mengaktifkan VPN lokasi Amerika Serikat (US) atau UK</b> agar review tidak dianggap spam dan tidak disaring oleh Trustpilot.
                      </p>
                      <a
                        href="https://windscribe.com/id"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm tap-shrink"
                      >
                        Gunakan VPN Windscribe Gratis <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-light rounded-xl text-xs text-muted flex items-center justify-between">
                  <span>Akun pengerjaan:</span>
                  <strong className="text-dark">Akun Trustpilot Pribadi (Wajib Nama Bule)</strong>
                </div>
              </div>
            ) : isGoogleMapsReview ? (
              <div className="space-y-3 mb-4">
                <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-300 text-xs">
                  <div className="flex items-start gap-2.5">
                    <span className="text-xl shrink-0">📍</span>
                    <div className="flex-1">
                      <h4 className="font-extrabold text-emerald-950 text-sm mb-1">SOP Ulasan Google Maps (Anti-Drop)</h4>
                      <p className="text-emerald-900 leading-relaxed mb-1.5">
                        • <b>Wajib Akun Google Pribadi Berumur & Aktif:</b> Dilarang akun baru buat/ternak (Google langsung drop rating dari akun baru).
                      </p>
                      <p className="text-emerald-900 leading-relaxed mb-1.5">
                        • <b>Koneksi Normal (Tanpa VPN):</b> Gunakan koneksi seluler/Wi-Fi normal kamu. <b>Dilarang pakai VPN gratis/datacenter</b> agar ulasan tidak di-shadowban Google.
                      </p>
                      <p className="text-emerald-900 leading-relaxed">
                        • <b>Rating Bintang 5:</b> Beri rating 5 bintang dan tulis ulasan natural 2-4 kalimat sesuai brief.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-light rounded-xl text-xs text-muted flex items-center justify-between">
                  <span>Akun pengerjaan:</span>
                  <strong className="text-dark">Akun Google Pribadi Kamu</strong>
                </div>
              </div>
            ) : isNoAccountNeeded ? (
              <div className="p-3 bg-light rounded-xl text-xs text-muted mb-4">
                Tugas {platformLabel} ini tidak memerlukan akun Reddit terhubung.
              </div>
            ) : accounts.length > 1 ? (
              <div className="space-y-2 my-4">
                <p className="text-xs font-bold text-muted">Pilih Akun Reddit:</p>
                {accounts.map((acc) => (
                  <label
                    key={acc.id}
                    className={`flex items-center gap-3 p-2.5 rounded-xl ring-2 cursor-pointer tap-shrink ${
                      selectedAccountId === acc.id ? 'ring-primary bg-primary/5' : 'ring-border hover:ring-primary/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="account"
                      checked={selectedAccountId === acc.id}
                      onChange={() => setSelectedAccountId(acc.id)}
                      className="sr-only"
                    />
                    <div className={`w-4 h-4 rounded-full grid place-items-center ${
                      selectedAccountId === acc.id ? 'bg-primary' : 'ring-2 ring-border bg-white'
                    }`}>
                      {selectedAccountId === acc.id && <Check size={10} className="text-white" />}
                    </div>
                    <div className="flex-1">
                      <p className="font-bold text-sm">u/{acc.username}</p>
                      <p className="text-[11px] text-muted">Karma: {acc.karma}</p>
                    </div>
                  </label>
                ))}
              </div>
            ) : accounts.length === 1 ? (
              <div className="p-3 bg-light rounded-xl text-xs text-muted mb-4 flex items-center justify-between">
                <span>Mengerjakan dengan: <strong className="text-dark">u/{accounts[0].username}</strong></span>
                <span className="font-semibold text-primary">Karma {accounts[0].karma}</span>
              </div>
            ) : null}

            <div className="mb-3 p-2.5 bg-amber-50/70 rounded-xl border border-amber-200/80 text-[11px] text-amber-900 flex items-center justify-between">
              <span>⏱️ Batas waktu pengerjaan:</span>
              <span className="font-bold">{claimWindowLabel}</span>
            </div>

            <Button
              onClick={() => startMutation.mutate()}
              variant="primary"
              size="lg"
              loading={startMutation.isPending}
              disabled={(!isNoAccountNeeded && !selectedAccountId) || (isYouTubeUpload && !approvedYtAccount) || (!task.target_url && category !== 'reddit_challenge')}
              fullWidth
            >
              Mulai Kerjakan Tugas →
            </Button>

            {/* Report broken link / 410 / closed topic directly from preview */}
            <div className="mt-3 pt-3 border-t border-border/70">
              {!showReportMenu ? (
                <button
                  type="button"
                  onClick={() => setShowReportMenu(true)}
                  className="w-full text-center text-xs font-semibold text-muted hover:text-danger inline-flex items-center justify-center gap-1.5 py-1"
                >
                  <Flag size={12} /> Link 410/Error atau Komentar Ditutup? Laporkan
                </button>
              ) : (
                <div className="p-3 bg-rose-50 ring-1 ring-rose-200 rounded-xl space-y-2">
                  <p className="text-[11px] font-bold text-rose-900">Pilih kendala link tugas ini:</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" disabled={reportingBroken} onClick={() => handleReportBroken('gone_410')} className="px-2.5 py-1.5 rounded-lg bg-white ring-1 ring-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100">
                      Link 410 / 404 Mati
                    </button>
                    <button type="button" disabled={reportingBroken} onClick={() => handleReportBroken('closed_topic')} className="px-2.5 py-1.5 rounded-lg bg-white ring-1 ring-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100">
                      Topic / Komentar Ditutup
                    </button>
                    <button type="button" disabled={reportingBroken} onClick={() => handleReportBroken('no_link')} className="px-2.5 py-1.5 rounded-lg bg-white ring-1 ring-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100">
                      Link Tidak Ada / Halaman Search
                    </button>
                    <button type="button" disabled={reportingBroken} onClick={() => setShowReportMenu(false)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-muted hover:text-dark">
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      </Layout>
    );
  }

  // Defensive fallback if stage is neither done nor preview nor submit
  if (stage !== 'submit') {
    return (
      <Layout userRole="army">
        <div className="max-w-2xl mx-auto pb-24 sm:pb-0">
          <button
            onClick={() => navigate('/tasks')}
            className="text-muted hover:text-dark flex items-center gap-1 text-sm font-semibold mb-3"
          >
            <ArrowLeft size={16} /> Semua Tugas
          </button>
          <CardSkeleton />
        </div>
      </Layout>
    );
  }
  return (
    <Layout userRole="army">
      <div className="max-w-2xl mx-auto pb-24 sm:pb-0">
        <button
          onClick={() => navigate('/tasks')}
          className="text-muted hover:text-dark flex items-center gap-1 text-sm font-semibold mb-3"
        >
          <ArrowLeft size={16} /> Semua Tugas
        </button>

        {/* Reward header */}
        <Card className="mb-4 bg-gradient-to-br from-primary/10 via-yellow-50 to-secondary/10 ring-primary/20">
          <div className="flex items-start gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <TaskIdBadge task={task} showLabel />
                <span className="text-[10px] font-bold uppercase tracking-wide bg-primary/15 text-primary px-2 py-0.5 rounded-full">
                  {isQuoraUpvote ? 'Quora Up Vote' : isUpvote ? 'Upvote' : isPreferredSource ? 'Preferred Source' : isTrustpilotReview ? 'Trustpilot Review' : isGoogleMapsReview ? 'Google Maps Review' : isComment ? `${platformLabel} Comment` : isYouTubeUpload ? 'YouTube Upload' : `${platformLabel} Task`}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold mb-2 leading-tight">{task.title}</h1>
              <p className="text-sm text-muted line-clamp-2">{task.description}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-muted">
                <span>{minutes} min</span>
                <span>{task.current_assignments}/{task.max_assignments} dikerjakan</span>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[10px] text-muted uppercase font-bold tracking-wide">Reward</p>
              <p className="text-2xl sm:text-3xl font-extrabold text-primary money leading-none">
                Rp{task.reward_amount.toLocaleString('id-ID')}
              </p>
            </div>
          </div>
        </Card>

        {/* Batas waktu pengerjaan banner */}
        <div className="mb-4 p-3 bg-amber-50/80 rounded-2xl border border-amber-200 text-xs flex items-center justify-between gap-2 text-amber-950">
          <span className="flex items-center gap-1.5 font-bold">
            ⏱️ Batas Waktu: {claimWindowLabel}
          </span>
          <span className="text-[11px] text-amber-800">
            Submit bukti sebelum slot otomatis dilepas ke member lain.
          </span>
        </div>

        {/* Alert if task was paused/marked broken while member held an in_progress slot */}
        {(task.status !== 'active' || (category !== 'reddit_challenge' && (isInvalidOrSearchTaskUrl(task.target_url) || ['gone_410', 'not_found_404', 'closed_topic', 'search_page', 'invalid_url'].includes(task.url_status || '')))) && (
          <div className="mb-4 p-4 rounded-2xl bg-rose-50 ring-2 ring-rose-300 text-xs text-rose-950 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold text-rose-900">Link tugas ini bermasalah atau sudah ditutup</p>
                <p className="text-rose-800 mt-0.5 leading-relaxed">
                  {task.url_check_error || 'Thread tidak tersedia (410/404), kolom komentar sudah ditutup, atau task sudah di-pause. Lepas slot agar kuota kamu kembali bersih.'}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              loading={reportingBroken}
              onClick={() => handleReportBroken(task.url_status === 'closed_topic' ? 'closed_topic' : task.url_status === 'gone_410' ? 'gone_410' : 'other')}
              className="shrink-0 !border-rose-400 !text-rose-800 hover:!bg-rose-100"
            >
              Lepas Slot
            </Button>
          </div>
        )}

        {/* ============ STEP 1 — BUKA TARGET ============ */}
        <StepCard
          num={1}
          done={threadOpened}
          active={!threadOpened}
          title={`Buka halaman ${platformLabel}`}
          subtitle="Klik tombol di bawah. Target akan terbuka di tab baru."
        >
          {(isTrustpilotReview || isYelpReview) && (
            <div className="p-3 mb-2 rounded-xl bg-emerald-50 ring-1 ring-emerald-300 text-xs text-emerald-950 flex items-start gap-2.5">
              <span className="text-base shrink-0">🛡️</span>
              <div className="flex-1">
                <p className="font-extrabold text-emerald-900 mb-0.5">Wajib Aktifkan VPN US / UK Terlebih Dahulu!</p>
                <p className="leading-relaxed mb-1.5">
                  Sebelum klik tombol Buka di bawah, pastikan kamu sudah mengaktifkan <b>VPN ke lokasi Amerika Serikat (US) atau UK</b> agar review tidak diblokir atau disaring oleh {isTrustpilotReview ? 'Trustpilot' : 'Yelp'}.
                </p>
                <a
                  href="https://windscribe.com/id"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 underline hover:text-emerald-950"
                >
                  Download VPN Windscribe Gratis <ExternalLink size={11} />
                </a>
              </div>
            </div>
          )}
          {isClutchReview && (
            <div className="p-3 mb-2 rounded-xl bg-indigo-50 ring-1 ring-indigo-300 text-xs text-indigo-950 flex items-start gap-2.5">
              <span className="text-base shrink-0">{isClutchEnglish ? '🇺🇸' : '💼'}</span>
              <div className="flex-1">
                <p className="font-extrabold text-indigo-900 mb-0.5">
                  {isClutchEnglish
                    ? 'WAJIB Login Akun LinkedIn / Google Negara English-Speaking + VPN!'
                    : 'Login Akun LinkedIn / Google (Anonym / Random Diperbolehkan)'}
                </p>
                <p className="leading-relaxed">
                  {isClutchEnglish
                    ? 'Task khusus tier $15: wajib menggunakan akun LinkedIn/Google dengan profil dari negara English-speaking (US, UK, Canada, Australia, New Zealand, Ireland) dan aktifkan VPN negara yang sesuai sebelum membuka form review Clutch.'
                    : 'Clutch.co memverifikasi pengirim lewat LinkedIn atau Google. Untuk tier ini kamu boleh memakai akun bebas/random dan memilih opsi Remain Anonymous saat submit review.'}
                </p>
              </div>
            </div>
          )}
          {task.target_url ? (
            <a
              href={task.target_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setThreadOpened(true)}
              className="mt-1 flex items-center justify-between bg-white rounded-xl px-4 py-3 ring-2 ring-primary/30 hover:ring-primary/60 transition tap-shrink"
            >
              <div className="min-w-0">
                <p className="text-[10px] text-muted uppercase font-bold tracking-wide">Target URL</p>
                <p className="text-sm font-bold truncate text-primary">{task.target_url}</p>
              </div>
              <div className="ml-3 shrink-0 flex items-center gap-1.5 bg-primary text-white px-3 py-2 rounded-lg font-bold text-sm">
                Buka <ExternalLink size={14} />
              </div>
            </a>
          ) : (
            <div className="mt-1 p-3 rounded-xl bg-amber-50 ring-1 ring-amber-300 text-xs text-amber-950">
              Task ini tidak memiliki target URL eksternal. Laporkan kendala di bawah untuk melepas slot tanpa penalti.
            </div>
          )}
          {threadOpened && (
            <p className="text-xs text-success font-semibold mt-2 flex items-center gap-1">
              <Check size={12} /> Target terbuka. Lanjut Step 2 di bawah.
            </p>
          )}
          <div className="mt-2.5">
            {!showReportMenu ? (
              <button
                type="button"
                onClick={() => setShowReportMenu(true)}
                className="text-[11px] font-semibold text-muted hover:text-danger inline-flex items-center gap-1"
              >
                <Flag size={11} /> Link 410/404 atau Komentar Ditutup? Laporkan &amp; Lepas Slot
              </button>
            ) : (
              <div className="p-2.5 bg-rose-50 ring-1 ring-rose-200 rounded-xl space-y-2">
                <p className="text-[11px] font-bold text-rose-900">Laporkan masalah link (slot otomatis dilepas):</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={reportingBroken} onClick={() => handleReportBroken('gone_410')} className="px-2.5 py-1 rounded-lg bg-white ring-1 ring-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100">
                    410 / 404 Mati
                  </button>
                  <button type="button" disabled={reportingBroken} onClick={() => handleReportBroken('closed_topic')} className="px-2.5 py-1 rounded-lg bg-white ring-1 ring-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100">
                    Komentar Ditutup
                  </button>
                  <button type="button" disabled={reportingBroken} onClick={() => handleReportBroken('no_link')} className="px-2.5 py-1 rounded-lg bg-white ring-1 ring-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100">
                    Bukan Link Thread
                  </button>
                  <button type="button" disabled={reportingBroken} onClick={() => setShowReportMenu(false)} className="px-2 py-1 text-[11px] text-muted">
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        </StepCard>

        {/* ============ STEP 2 — LAKUKAN TASK + EXAMPLE SCREENSHOT ============ */}
        <StepCard
          num={2}
          done={false}
          active={threadOpened}
          title={isTrustpilotReview
            ? 'Tulis review di Trustpilot'
            : isGoogleMapsReview
            ? 'Tulis review di Google Maps (⭐⭐⭐⭐⭐)'
            : isQuoraUpvote
            ? 'Klik tombol Upvote (▲) di Quora'
            : isLinkedInLike
            ? 'Beri Like pada post LinkedIn'
            : isLinkedInFollow
            ? 'Follow Company Page di LinkedIn'
            : isLinkedInComment
            ? 'Tulis komentar di post LinkedIn'
            : isUpvote
            ? 'Klik tombol upvote'
            : isPreferredSource
            ? 'Pilih Preferred Source di Google'
            : isYouTubeUpload
            ? 'Upload video ke YouTube'
            : `Post komentar di ${platformLabel}`}
          subtitle={isTrustpilotReview
            ? 'Beri rating bintang 5 dan tulis ulasan sesuai brief atau draft di bawah.'
            : isGoogleMapsReview
            ? 'Beri rating bintang 5 dan tulis ulasan natural sesuai brief atau draft di bawah.'
            : isQuoraUpvote
            ? 'Pastikan panah upvote berubah jadi warna merah/aktif. Itu tanda upvote sukses.'
            : isLinkedInLike
            ? 'Pastikan tombol Like berubah jadi warna biru aktif. Itu tanda Like sukses.'
            : isLinkedInFollow
            ? 'Pastikan tombol berubah jadi Following. Itu tanda Follow sukses.'
            : isLinkedInComment
            ? 'Tulis komentar relevan di post tersebut atau gunakan draft yang disediakan.'
            : isUpvote
            ? 'Pastikan panah upvote berubah jadi warna terang. Itu tanda upvote sukses.'
            : isPreferredSource
            ? 'Klik tombol Preferred Source di halamannya, konfirmasi di Google, terus screenshot hasilnya.'
            : isYouTubeUpload
            ? 'Upload video ke channel YouTube-mu sendiri. Pastikan judul, deskripsi, dan tags sesuai brief.'
            : 'Copy komentar yang sudah disediakan. Brief biru hanya untuk cara posting yang aman.'
          }
        >
          {/* Brief from admin — comment (copyable) + posting instructions.
              New model: comment lives in task.brief, instructions in task.description.
              Legacy tasks packed both into brief — splitForumBrief() still handles them. */}
          {(() => {
            if (isFacebookPageReview) {
              const guide = generalBriefGuide;
              return (
                <div className="space-y-3 mb-3">
                  <div className="bg-blue-50 ring-2 ring-blue-400 rounded-xl p-4 border-l-4 border-blue-600 shadow-sm">
                    <p className="text-xs uppercase font-extrabold tracking-wide text-blue-900 mb-1.5">Facebook Review (Fb page customer feedback)</p>
                    <ul className="text-xs text-blue-950 space-y-1.5 font-medium list-disc pl-4 leading-relaxed">
                      <li>Kerjakan hanya jika kamu benar-benar pernah menjadi pelanggan bisnis ini.</li>
                      <li>Tulis feedback jujur berdasarkan pengalaman sendiri. Jangan mengarang pengalaman atau hasil.</li>
                      <li>Tidak ada kewajiban rating/bintang tertentu dan jangan memakai teks testimonial palsu.</li>
                      <li>Screenshot, URL publik review, username, dan konfirmasi masih tayang wajib saat submit.</li>
                    </ul>
                  </div>
                  {draftComment?.trim() && (
                    <div className="bg-yellow-50 ring-1 ring-yellow-300 rounded-xl p-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-[10px] uppercase font-bold tracking-wide text-yellow-900">Customer review text to publish</p>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(draftComment);
                              toast.success('Review text copied.');
                            } catch {
                              toast.error('Copy failed. Select and copy manually.');
                            }
                          }}
                          className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-yellow-900 bg-yellow-200 hover:bg-yellow-300 rounded-lg px-2.5 py-1.5 tap-shrink"
                        >
                          <Copy className="w-3.5 h-3.5" /> Copy text
                        </button>
                      </div>
                      <p className="text-sm text-yellow-950 whitespace-pre-line leading-relaxed">{draftComment}</p>
                    </div>
                  )}
                  {guide && <p className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3 text-sm text-sky-950 whitespace-pre-line">{guide}</p>}
                </div>
              );
            }

            // Trustpilot and Yelp review tasks: show draft or guidelines
            if (isTrustpilotReview || isYelpReview) {
              const platformName = isTrustpilotReview ? 'Trustpilot' : 'Yelp';
              const comment = draftComment?.trim();
              const guide = generalBriefGuide;
              return (
                <div className="space-y-3 mb-3">
                  <div className="bg-rose-50 ring-2 ring-rose-400 rounded-xl p-4 border-l-4 border-rose-600 shadow-sm">
                    <p className="text-xs uppercase font-extrabold tracking-wide text-rose-900 flex items-center gap-1.5 mb-1.5">
                      🚨 ATURAN MUTLAK VPN, NAMA AKUN & BAHASA REVIEW
                    </p>
                    <ul className="text-xs text-rose-950 space-y-1.5 font-medium list-disc pl-4 leading-relaxed">
                      <li><b>WAJIB AKTIFKAN VPN US / UK</b>: Sebelum membuka link {platformName} dan menulis review, kamu wajib mengaktifkan VPN lokasi Amerika Serikat (US) atau UK (Gunakan <a href="https://windscribe.com/id" target="_blank" rel="noopener noreferrer" className="font-bold underline text-rose-900">Windscribe</a> gratis). Dilarang keras submit dengan IP Indonesia!</li>
                      <li><b>WAJIB MENGGUNAKAN NAMA BULE / AMERIKA / ENGLISH</b> (Contoh: Alex Miller, Sarah Jenkins, David Clark, Emily Watson, Michael Brown). <b>DILARANG KERAS</b> memakai nama Indonesia / lokal!</li>
                      <li>Jika akun {platformName} kamu saat ini masih nama Indonesia, buka profil {platformName} kamu lalu <b>ganti Display Name menjadi nama Bule</b> sebelum menulis review.{isYelpReview ? ' Pasang juga foto profil avatar di akun Yelp kamu.' : ''}</li>
                      <li>Ulasan / review <b>WAJIB 100% dalam BAHASA INGGRIS</b> (English only).</li>
                      <li>Review dengan nama Indonesia atau tanpa VPN akan <b>LANGSUNG DI-REJECT</b> tanpa bayaran!</li>
                    </ul>
                  </div>

                  {comment && (
                    <div className="bg-emerald-50 ring-1 ring-emerald-300 rounded-xl p-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-[10px] uppercase font-bold tracking-wide text-emerald-900">
                          Draft review yang harus diposting
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(comment);
                              toast.success(`Review disalin! Tinggal paste di ${platformName}.`);
                            } catch {
                              toast.error('Gagal menyalin otomatis. Copy manual ya.');
                            }
                          }}
                          className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 bg-emerald-200 hover:bg-emerald-300 active:bg-emerald-300 rounded-lg px-2.5 py-1.5 tap-shrink"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy review
                        </button>
                      </div>
                      <p className="text-sm text-emerald-950 whitespace-pre-line leading-relaxed">
                        {comment}
                      </p>
                    </div>
                  )}
                  {guide && (
                    <div className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3">
                      <p className="text-[10px] uppercase font-bold tracking-wide text-sky-900 mb-1">
                        Petunjuk review {platformName}
                      </p>
                      <p className="text-sm text-sky-950 whitespace-pre-line leading-relaxed">
                        {guide}
                      </p>
                    </div>
                  )}
                </div>
              );
            }

            // Clutch review tasks: show draft or guidelines with B2B verification rules
            if (isClutchReview) {
              const comment = draftComment?.trim();
              const guide = generalBriefGuide;
              return (
                <div className="space-y-3 mb-3">
                  <div className="bg-indigo-50 ring-2 ring-indigo-400 rounded-xl p-4 border-l-4 border-indigo-600 shadow-sm">
                    <p className="text-xs uppercase font-extrabold tracking-wide text-indigo-900 flex items-center gap-1.5 mb-1.5">
                      {isClutchEnglish
                        ? '🇺🇸 SOP CLUTCH.CO (TIER AKUN NEGARA ENGLISH-SPEAKING)'
                        : '💼 SOP REVIEW CLUTCH.CO (TIER ANONYM / RANDOM)'}
                    </p>
                    <ul className="text-xs text-indigo-950 space-y-1.5 font-medium list-disc pl-4 leading-relaxed">
                      {isClutchEnglish ? (
                        <>
                          <li><b>WAJIB AKUN NEGARA ENGLISH-SPEAKING</b>: Login LinkedIn atau Google dengan profil/origin negara English-speaking (US, UK, Canada, Australia, New Zealand, Ireland).</li>
                          <li><b>AKTIFKAN VPN NEGARA SESUAI PROFIL</b>: Nyalakan VPN (US/UK/CA/AU) sebelum membuka dan mengisi form review Clutch.</li>
                          <li><b>JANGAN PILIH REMAIN ANONYMOUS</b>: Tampilkan profil reviewer English-speaking kamu kecuali brief klien meminta sebaliknya.</li>
                        </>
                      ) : (
                        <>
                          <li><b>LOGIN LINKEDIN ATAU GOOGLE (BEBAS/RANDOM)</b>: Buka form review Clutch dan login menggunakan akun LinkedIn atau Google apa saja (akun Indonesia/random boleh).</li>
                          <li><b>BOLEH PILIH "REMAIN ANONYMOUS"</b>: Kamu dapat mencentang opsi <b>Remain Anonymous</b> di formulir Clutch bila diperlukan.</li>
                        </>
                      )}
                      <li><b>LENGKAPI 5 BAGIAN FORMULIR</b>: Isi Background, Challenge, Solution, Results, dan Ratings dalam <b>Bahasa Inggris</b> secara realistis sesuai brief di bawah.</li>
                      <li><b>RATING 5 BINTANG PENUH</b>: Berikan bintang 5 di seluruh kriteria penilaian Clutch.</li>
                      <li><b>UPLOAD BUKTI SUBMIT</b>: Ambil screenshot halaman sukses konfirmasi review Clutch telah disubmit.</li>
                    </ul>
                  </div>

                  {comment && (
                    <div className="bg-indigo-50 ring-1 ring-indigo-300 rounded-xl p-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-[10px] uppercase font-bold tracking-wide text-indigo-900">
                          Draft review yang harus disubmit di Clutch
                        </p>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(comment);
                              toast.success('Review disalin! Tinggal paste di Clutch.');
                            } catch {
                              toast.error('Gagal menyalin otomatis. Copy manual ya.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 hover:text-indigo-950 underline"
                        >
                          <Copy size={11} /> Salin teks
                        </button>
                      </div>
                      <p className="text-xs text-indigo-950 whitespace-pre-line leading-relaxed font-mono">
                        {comment}
                      </p>
                    </div>
                  )}

                  {guide && (
                    <div className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3">
                      <p className="text-[10px] uppercase font-bold tracking-wide text-sky-900 mb-1">
                        Scope Proyek & Petunjuk Review Clutch
                      </p>
                      <p className="text-sm text-sky-950 whitespace-pre-line leading-relaxed">
                        {guide}
                      </p>
                    </div>
                  )}
                </div>
              );
            }

                // Google Maps review tasks: show draft or guidelines with Anti-Drop rules
                if (isGoogleMapsReview) {
                  const comment = draftComment?.trim();
                  const guide = generalBriefGuide;
                  return (
                    <div className="space-y-3 mb-3">
                      <div className="bg-emerald-50 ring-2 ring-emerald-400 rounded-xl p-4 border-l-4 border-emerald-600 shadow-sm">
                        <p className="text-xs uppercase font-extrabold tracking-wide text-emerald-900 flex items-center gap-1.5 mb-1.5">
                          📍 SOP REVIEW GOOGLE MAPS AGAR RATING TIDAK HILANG
                        </p>
                        <ul className="text-xs text-emerald-950 space-y-1.5 font-medium list-disc pl-4 leading-relaxed">
                          <li><b>AKUN GOOGLE ASLI & BERUMUR</b>: Wajib gunakan akun Google pribadi kamu yang sudah aktif lama. Dilarang keras akun ternak baru buat (Google otomatis memfilter ulasan dari akun baru).</li>
                          <li><b>JANGAN GUNAKAN VPN GRATISAN / DATACENTER</b>: Gunakan koneksi seluler atau Wi-Fi asli kamu. IP VPN murah akan langsung ditandai oleh Google dan rating akan di-drop.</li>
                          <li><b>RATING 5 BINTANG</b>: Beri rating bintang 5 penuh pada bisnis target.</li>
                          <li><b>ULASAN NATURAL</b>: Tulis ulasan 2-4 kalimat yang positif, ramah, dan spesifik. Jika tersedia draft di bawah, kamu bisa langsung copy draft tersebut.</li>
                          <li><b>PASTIKAN SUDAH TAYANG</b>: Cek apakah ulasanmu sudah terbit dan berstatus Publik di Google Maps sebelum mengambil screenshot.</li>
                        </ul>
                      </div>

                      {comment && (
                        <div className="bg-emerald-50 ring-1 ring-emerald-300 rounded-xl p-3">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <div>
                              <p className="text-[10px] uppercase font-bold tracking-wide text-emerald-900">
                                Draft review yang harus diposting
                              </p>
                              <p className="text-[10px] text-emerald-800">
                                Jatah 1 draf khusus untuk slot kamu (tidak dipakai worker lain).
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(comment);
                                  toast.success('Review disalin! Tinggal paste di Google Maps.');
                                } catch {
                                  toast.error('Gagal menyalin otomatis. Copy manual ya.');
                                }
                              }}
                              className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 bg-emerald-200 hover:bg-emerald-300 active:bg-emerald-300 rounded-lg px-2.5 py-1.5 tap-shrink"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Copy review
                            </button>
                          </div>
                          <p className="text-sm text-emerald-950 whitespace-pre-line leading-relaxed">
                            {comment}
                          </p>
                        </div>
                      )}
                      {guide && (
                        <div className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3">
                          <p className="text-[10px] uppercase font-bold tracking-wide text-sky-900 mb-1">
                            Petunjuk review Google Maps
                          </p>
                          <p className="text-sm text-sky-950 whitespace-pre-line leading-relaxed">
                            {guide}
                          </p>
                        </div>
                      )}
                      {reviewImageLoading && slotAssetSummary && slotAssetSummary.total_images > 0 && (
                        <div className="p-3.5 rounded-xl bg-orange-50 ring-1 ring-orange-200 text-xs text-orange-900">
                          ⏳ Memuat foto khusus jatah slot kamu...
                        </div>
                      )}
                      {reviewImage && (
                        <div className="p-3.5 rounded-xl bg-orange-50 ring-2 ring-orange-300 text-xs text-orange-950">
                          <p className="font-extrabold text-orange-900 mb-1.5 flex items-center gap-1">
                            📷 FOTO DARI KLIEN — WAJIB DIPAKAI DI ULASAN
                          </p>
                          <img
                            src={reviewImage.url}
                            alt="Foto produk dari klien"
                            className="w-full max-h-56 object-contain bg-white rounded-lg ring-1 ring-orange-200 mb-2"
                          />
                          <p className="leading-relaxed mb-2">
                            Unduh dan lampirkan <b>foto ini</b> saat memposting ulasan Google Maps kamu. Jatah 1 army = 1 foto unik — worker lain mendapat foto berbeda sehingga aman dari duplikasi.
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleDownloadReviewPhoto()}
                              disabled={downloadingReviewPhoto}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-[11px] font-bold"
                            >
                              <Download size={12} /> {downloadingReviewPhoto ? 'Mengunduh...' : 'Unduh foto'}
                            </button>
                            <a
                              href={reviewImage.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white ring-1 ring-orange-300 text-orange-900 text-[11px] font-bold hover:bg-orange-100/60"
                            >
                              <ExternalLink size={12} /> Buka ukuran penuh
                            </a>
                          </div>
                        </div>
                      )}
                      {!reviewImageLoading && !reviewImage && reviewImageFailed && (
                        <div className="p-3.5 rounded-xl bg-rose-50 ring-1 ring-rose-300 text-xs text-rose-950 flex items-center justify-between gap-2 flex-wrap">
                          <span>⚠️ Foto khusus slot kamu gagal dimuat.</span>
                          <button
                            type="button"
                            onClick={() => loadAssignedReviewImage()}
                            className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
                          >
                            Muat ulang foto
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }

            // LinkedIn Like / Follow tasks: show brief/instructions guide
            if (isLinkedInLike || isLinkedInFollow) {
              const guide = (task.brief || task.description || '').trim();
              if (!guide) return null;
              return (
                <div className="bg-blue-50 ring-1 ring-blue-300 rounded-xl p-3 mb-3">
                  <p className="text-[10px] uppercase font-bold tracking-wide text-blue-900 mb-1">
                    Panduan tugas LinkedIn
                  </p>
                  <p className="text-sm text-blue-950 whitespace-pre-line leading-relaxed">
                    {guide}
                  </p>
                  <p className="text-[11px] text-blue-800 mt-2 font-semibold">
                    Gunakan akun LinkedIn publik kamu sendiri. Screenshot bukti dan cantumkan URL profil LinkedIn kamu di Step 3.
                  </p>
                </div>
              );
            }

            // YouTube upload tasks: show the metadata guide from the brief with quick copy.
            if (isYouTubeUpload) {
              const guide = (task.brief || task.description || '').trim();
              if (!guide) return null;
              return (
                <div className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3 mb-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-[10px] uppercase font-bold tracking-wide text-sky-900">
                      Brief & Metadata Upload Klien
                    </p>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(guide);
                        toast.success('Brief & metadata video berhasil dicopy! 📋');
                      }}
                      className="tap-shrink px-2 py-0.5 rounded-lg bg-sky-200/70 hover:bg-sky-200 text-sky-900 text-[10px] font-bold flex items-center gap-1"
                    >
                      <Copy size={11} /> Copy Metadata
                    </button>
                  </div>
                  <p className="text-xs text-sky-950 whitespace-pre-line leading-relaxed bg-white/70 p-2.5 rounded-lg border border-sky-200 font-mono">
                    {guide}
                  </p>
                  <p className="text-[11px] text-sky-900 font-semibold mt-2">
                    ⚠️ Pastikan link eksternal di kolom deskripsi video YouTube kamu benar-benar berwarna biru & bisa diklik penonton!
                  </p>
                </div>
              );
            }

            // Upvote / Preferred Source tasks never require a text comment.
            // Show the raw guide (brief/description) as a neutral instruction
            // card so users don't mistake it for a comment they must paste
            // into a text box.
            if (isUpvote || isPreferredSource) {
              const guide = (task.brief || task.description || '').trim();
              if (!guide) return null;
              return (
                <div className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3 mb-3">
                  <p className="text-[10px] uppercase font-bold tracking-wide text-sky-900 mb-1">
                    Panduan tugas
                  </p>
                  <p className="text-sm text-sky-950 whitespace-pre-line leading-relaxed">
                    {guide}
                  </p>
                  <p className="text-[11px] text-sky-800 mt-2 font-semibold">
                    Task ini cuma upvote — gak perlu tulis komentar. Cukup ikuti langkah di atas dan screenshot bukti.
                  </p>
                </div>
              );
            }

            const comment = (isForumComment || isLinkedInComment || isFacebookGroupComment || isFacebookPageReview || isAvvoComment || category === 'reddit_comment')
              ? (draftComment?.trim() || ((isForumComment || category === 'reddit_comment') ? commentPost : ''))
              : draftComment?.trim();
            const legacyStd = isForumComment ? splitForumBrief(stripInternalBriefMarkers(task.brief)).standardBrief : '';
            const instructions = isLinkedInComment || isFacebookGroupComment || isFacebookPageReview || isAvvoComment
              ? generalBriefGuide
              : memberSafePostingBrief(legacyStd || task.description || '').trim();
            if (!comment && !instructions) return null;
            return (
              <div className="space-y-3 mb-3">
                {comment && (
                  <div className="bg-yellow-50 ring-1 ring-yellow-300 rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <p className="text-[10px] uppercase font-bold tracking-wide text-yellow-900">
                        Komentar yang harus diposting
                      </p>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(comment);
                            toast.success('Komentar disalin! Tinggal paste — jangan diedit.');
                          } catch {
                            toast.error('Gagal menyalin otomatis. Copy manual ya.');
                          }
                        }}
                        className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-yellow-900 bg-yellow-200 hover:bg-yellow-300 active:bg-yellow-300 rounded-lg px-2.5 py-1.5 tap-shrink"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy komentar
                      </button>
                    </div>
                    <p className="text-sm text-yellow-950 whitespace-pre-line leading-relaxed">
                      {comment}
                    </p>
                  </div>
                )}
                {instructions && (
                  <div className="bg-sky-50 ring-1 ring-sky-300 rounded-xl p-3">
                    <p className="text-[10px] uppercase font-bold tracking-wide text-sky-900 mb-1">
                      {isLinkedInComment || isFacebookGroupComment || isFacebookPageReview || isAvvoComment ? 'Petunjuk Komentar' : 'Cara posting aman'}
                    </p>
                    <p className="text-sm text-sky-950 whitespace-pre-line leading-relaxed">
                      {instructions}
                    </p>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Example screenshot reference — visual mock so users know
              what counts as valid proof. CSS-only, no asset weight. */}
          <ExampleScreenshot category={task.task_category || (isUpvote ? 'upvote' : 'comment')} />
        </StepCard>

        {/* ============ STEP 3 — UPLOAD BUKTI ============ */}
        <StepCard
          num={3}
          done={false}
          active={threadOpened}
          title="Submit URL, username, dan bukti"
          subtitle={
            isTrustpilotReview
              ? 'Screenshot ulasan terbit dan nama/URL akun Trustpilot wajib.'
              : isGoogleMapsReview
              ? 'Screenshot ulasan terbit dan nama akun Google Reviewer wajib.'
              : isLinkedInLike || isLinkedInFollow
              ? 'URL profil LinkedIn publik dan screenshot wajib.'
              : isLinkedInComment
              ? 'URL profil, link komentar, dan screenshot wajib.'
              : isUpvote
              ? 'Screenshot wajib untuk upvote.'
              : isYouTubeUpload
              ? 'URL video YouTube wajib. Screenshot optional tapi disarankan.'
              : isFacebookPageReview
              ? 'Screenshot review terbit, URL review publik, dan username wajib.'
              : 'URL komentar dan username wajib. Screenshot optional tapi disarankan.'
          }
        >
          {/* SCREENSHOT UPLOAD */}
          {proofImageUrl ? (
            <div className="relative mb-3">
              <img
                src={proofImageUrl}
                alt="Bukti task"
                className="w-full max-h-[300px] object-contain rounded-xl ring-1 ring-success/40 bg-light"
              />
              <button
                onClick={() => setProofImageUrl(null)}
                className="absolute top-2 right-2 bg-white/95 text-danger rounded-full p-1.5 shadow hover:bg-white"
                aria-label="Hapus screenshot"
              >
                <X size={16} />
              </button>
              <span className="absolute bottom-2 left-2 text-[10px] font-bold bg-success text-white px-2 py-0.5 rounded-full">
                Terupload
              </span>
            </div>
          ) : (
            <>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <label className="cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleProofFile(e.target.files?.[0])}
                  disabled={uploadingProof}
                  className="sr-only"
                />
                <div className={`flex flex-col items-center gap-1 px-3 py-5 rounded-xl border-2 border-dashed transition ${
                  uploadingProof ? 'border-primary/50 bg-primary/5' : 'border-primary/40 bg-primary/5 hover:bg-primary/10'
                }`}>
                  <Camera size={24} className="text-primary" />
                  <span className="text-xs font-bold text-dark">Ambil Foto</span>
                  <span className="text-[10px] text-muted">Kamera belakang</span>
                </div>
              </label>
              <label className="cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleProofFile(e.target.files?.[0])}
                  disabled={uploadingProof}
                  className="sr-only"
                />
                <div className={`flex flex-col items-center gap-1 px-3 py-5 rounded-xl border-2 border-dashed transition ${
                  uploadingProof ? 'border-secondary/50 bg-secondary/5' : 'border-secondary/40 bg-secondary/5 hover:bg-secondary/10'
                }`}>
                  <ImageIcon size={24} className="text-secondary" />
                  <span className="text-xs font-bold text-dark">Pilih dari Galeri</span>
                  <span className="text-[10px] text-muted">Screenshot / foto</span>
                </div>
              </label>
            </div>
            <p className="text-[10px] text-muted text-center mb-2">JPG, PNG, WEBP - max 5 MB</p>
            </>
          )}

          {/* For Google Maps review tasks */}
          {isGoogleMapsReview ? (
            <div className="mt-3">
              {reviewImage && (
                <div className="p-3 mb-3 rounded-xl bg-orange-50 ring-1 ring-orange-300 text-xs text-orange-950 flex items-center justify-between gap-3">
                  <span>
                    📷 <b>Foto klien di Step 2</b> wajib sudah terlihat terlampir pada screenshot ulasan Google Maps kamu.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDownloadReviewPhoto()}
                    disabled={downloadingReviewPhoto}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-bold text-[11px]"
                  >
                    {downloadingReviewPhoto ? '...' : 'Unduh'}
                  </button>
                </div>
              )}
              <div className="p-3.5 mb-3 rounded-xl bg-emerald-50 ring-2 ring-emerald-300 text-xs text-emerald-950">
                <p className="font-extrabold text-emerald-900 mb-1 flex items-center gap-1">
                  📍 NAMA AKUN GOOGLE & SCREENSHOT ULASAN
                </p>
                <p className="leading-relaxed">
                  Pastikan ulasan kamu sudah terbit dan berstatus <b>Public di Google Maps</b> sebelum submit. Masukkan <b>Nama Akun Google</b> yang kamu gunakan untuk menulis ulasan.
                </p>
              </div>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Nama Akun Google Reviewer Kamu <span className="text-danger">*</span>
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={submittedUsername}
                  onChange={(e) => setSubmittedUsername(e.target.value)}
                  placeholder="Contoh: Budi Santoso / Sarah Jenkins"
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm font-medium"
                  required
                />
              </div>
              <p className="text-[11px] text-muted mb-3 -mt-2">
                Nama profil Google kamu yang terlihat pada ulasan publik.
              </p>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Link ulasan kamu di Google Maps (opsional)
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://maps.app.goo.gl/... (opsional)"
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
                />
              </div>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Catatan untuk admin (opsional)
              </p>
              <textarea
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="Catatan tambahan (opsional)..."
                className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm mb-3"
                rows={2}
              />

              <p className="text-xs text-primary bg-primary/10 px-3 py-2 rounded-lg mt-2">
                Google Maps task: <b>screenshot bukti ulasan terbit & rating bintang 5 wajib</b> di-upload di atas.
              </p>
            </div>
          ) : isTrustpilotReview ? (
            <div className="mt-3">
              <div className="p-3.5 mb-3 rounded-xl bg-rose-50 ring-2 ring-rose-400 text-xs text-rose-950">
                <p className="font-extrabold text-rose-900 mb-1 flex items-center gap-1">
                  🚨 WAJIB NAMA BULE / ENGLISH
                </p>
                <p className="leading-relaxed">
                  Nama akun Trustpilot kamu <b>wajib nama Bule / English</b> (contoh: Alex Miller, Sarah Jenkins). <b>Dilarang keras memakai nama Indonesia</b>. Submission dengan nama lokal akan langsung di-reject!
                </p>
              </div>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Nama Akun Trustpilot Kamu (Wajib Nama Bule / English) <span className="text-danger">*</span>
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={submittedUsername}
                  onChange={(e) => setSubmittedUsername(e.target.value)}
                  placeholder="Contoh: Alex Miller / Sarah Jenkins"
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm font-medium"
                  required
                />
              </div>
              <p className="text-[11px] text-muted mb-3 -mt-2">
                Nama display akun Trustpilot kamu yang terlihat pada review. Wajib nama Western/English.
              </p>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Link ulasan kamu di Trustpilot (opsional)
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://www.trustpilot.com/reviews/..."
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 ring-1 ring-amber-300 cursor-pointer mb-3 select-none">
                <input
                  type="checkbox"
                  checked={trustpilotConfirmed}
                  onChange={(e) => setTrustpilotConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-primary focus:ring-primary h-4 w-4 shrink-0"
                />
                <span className="text-xs text-amber-950 font-semibold leading-snug">
                  Saya menyatakan bahwa saya sudah mengaktifkan <b>VPN US / UK (Windscribe)</b>, akun Trustpilot saya menggunakan <b>nama Bule / English</b> (bukan nama lokal), dan review ditulis dalam <b>Bahasa Inggris</b>.
                </span>
              </label>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Catatan untuk admin (opsional)
              </p>
              <textarea
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="Catatan tambahan (opsional)..."
                className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm mb-3"
                rows={2}
              />

              <p className="text-xs text-primary bg-primary/10 px-3 py-2 rounded-lg mt-2">
                Trustpilot task: <b>screenshot bukti ulasan terbit & rating bintang 5 wajib</b> di-upload di atas.
              </p>
            </div>
          ) : isYelpReview ? (
            <div className="mt-3">
              <div className="p-3.5 mb-3 rounded-xl bg-rose-50 ring-2 ring-rose-400 text-xs text-rose-950">
                <p className="font-extrabold text-rose-900 mb-1 flex items-center gap-1">
                  🚨 WAJIB NAMA BULE / ENGLISH & FOTO AVATAR
                </p>
                <p className="leading-relaxed">
                  Yelp menerapkan filter ulasan yang sangat ketat. <b>Wajib aktifkan VPN US / UK (Windscribe)</b> sebelum membuka Yelp. Akun Yelp kamu <b>wajib nama Western/English</b> dan <b>memiliki foto profil avatar</b>. Ulasan dengan nama lokal atau tanpa foto akan langsung di-reject!
                </p>
              </div>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Nama Akun Yelp Kamu (Wajib Nama Bule / English) <span className="text-danger">*</span>
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={submittedUsername}
                  onChange={(e) => setSubmittedUsername(e.target.value)}
                  placeholder="Contoh: Alex Miller / Sarah Jenkins"
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm font-medium"
                  required
                />
              </div>
              <p className="text-[11px] text-muted mb-3 -mt-2">
                Nama display akun Yelp kamu yang terlihat pada review. Wajib nama Western/English dan ada foto profil.
              </p>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Link ulasan kamu di Yelp (opsional)
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://www.yelp.com/biz/..."
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 ring-1 ring-amber-300 cursor-pointer mb-3 select-none">
                <input
                  type="checkbox"
                  checked={yelpConfirmed}
                  onChange={(e) => setYelpConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400 text-primary focus:ring-primary h-4 w-4 shrink-0"
                />
                <span className="text-xs text-amber-950 font-semibold leading-snug">
                  Saya menyatakan bahwa saya sudah mengaktifkan <b>VPN US / UK (Windscribe)</b>, akun Yelp saya menggunakan <b>nama Bule / English dengan foto avatar</b>, saya membuka profil bisnis dari <b>hasil pencarian Yelp</b> (bukan link langsung), dan review ditulis dalam <b>Bahasa Inggris minimal 3 kalimat</b>.
                </span>
              </label>
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-orange-50 ring-1 ring-orange-300 cursor-pointer mb-3 select-none">
                <input
                  type="checkbox"
                  checked={yelpVpnConfirmed}
                  onChange={(e) => setYelpVpnConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-orange-400 text-primary focus:ring-primary h-4 w-4 shrink-0"
                />
                <span className="text-xs text-orange-950 font-semibold leading-snug">
                  Saya sudah menggunakan <b>VPN</b> sebelum membuka Yelp.
                </span>
              </label>
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-orange-50 ring-1 ring-orange-300 cursor-pointer mb-3 select-none">
                <input
                  type="checkbox"
                  checked={yelpSearchFirstConfirmed}
                  onChange={(e) => setYelpSearchFirstConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-orange-400 text-primary focus:ring-primary h-4 w-4 shrink-0"
                />
                <span className="text-xs text-orange-950 font-semibold leading-snug">
                  Saya sudah mencari <b>nama bisnis</b> di Yelp dan membuka profil dari hasil pencarian, bukan link langsung.
                </span>
              </label>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Catatan untuk admin (opsional)
              </p>
              <textarea
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="Catatan tambahan (opsional)..."
                className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm mb-3"
                rows={2}
              />

              <p className="text-xs text-primary bg-primary/10 px-3 py-2 rounded-lg mt-2">
                Yelp task: <b>screenshot bukti ulasan terbit & rating bintang 5 wajib</b> di-upload di atas.
              </p>
            </div>
          ) : isClutchReview ? (
            <div className="mt-3">
              <div className="p-3.5 mb-3 rounded-xl bg-indigo-50 ring-2 ring-indigo-400 text-xs text-indigo-950">
                <p className="font-extrabold text-indigo-900 mb-1 flex items-center gap-1">
                  {isClutchEnglish
                    ? '🇺🇸 FORM SUBMISSI CLUTCH.CO (AKUN ENGLISH-SPEAKING)'
                    : '💼 FORM SUBMISSI REVIEW CLUTCH.CO (ANONYM / RANDOM)'}
                </p>
                <p className="leading-relaxed">
                  {isClutchEnglish
                    ? 'Masukkan URL Profil LinkedIn / Nama Akun English-Speaking Country (US/UK/CA/AU/NZ/IE) yang kamu pakai saat login di Clutch. Upload screenshot bukti sukses konfirmasi submit review di atas.'
                    : 'Masukkan URL Profil LinkedIn atau Nama Akun Reviewer bebas/random yang kamu gunakan saat login di Clutch. Upload screenshot bukti sukses konfirmasi submit review di atas.'}
                </p>
              </div>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                {isClutchEnglish
                  ? 'URL LinkedIn / Nama Akun Negara English-Speaking'
                  : 'Nama Akun / URL LinkedIn Reviewer Kamu'} <span className="text-danger">*</span>
              </p>
              <div className="relative mb-3">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={submittedUsername}
                  onChange={(e) => setSubmittedUsername(e.target.value)}
                  placeholder={
                    isClutchEnglish
                      ? 'https://linkedin.com/in/... (Profil US/UK/CA/AU)'
                      : 'https://linkedin.com/in/... atau Nama Akun / Anonymous'
                  }
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm font-medium"
                  required
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50 ring-1 ring-indigo-300 cursor-pointer mb-3 select-none">
                <input
                  type="checkbox"
                  checked={clutchConfirmed}
                  onChange={(e) => setClutchConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-indigo-400 text-indigo-600 focus:ring-indigo-500 h-4 w-4 shrink-0"
                />
                <span className="text-xs text-indigo-950 font-semibold leading-snug">
                  {isClutchEnglish ? (
                    <>
                      Saya menyatakan bahwa saya sudah login dengan <b>akun LinkedIn / Google dari negara English-speaking (US/UK/CA/AU/NZ/IE)</b> + VPN yang sesuai, tidak memilih Remain Anonymous, mengisi kuesioner review Clutch dalam <b>Bahasa Inggris secara lengkap</b>, dan mengupload screenshot bukti submit.
                    </>
                  ) : (
                    <>
                      Saya menyatakan bahwa saya sudah login dengan <b>akun LinkedIn / Google</b> (atau Remain Anonymous), mengisi kuesioner review Clutch dalam <b>Bahasa Inggris secara lengkap</b>, dan mengupload screenshot bukti submit.
                    </>
                  )}
                </span>
              </label>

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Catatan untuk admin (opsional)
              </p>
              <textarea
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="Catatan tambahan seputar review Clutch (opsional)..."
                className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm mb-3"
                rows={2}
              />

              <p className="text-xs text-primary bg-primary/10 px-3 py-2 rounded-lg mt-2">
                Clutch task: <b>screenshot bukti konfirmasi submit ulasan bintang 5 wajib</b> di-upload di atas.
              </p>
            </div>
          ) : isLinkedIn ? (
            <div className="mt-3">
              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                URL Profil LinkedIn Publik Kamu <span className="text-danger">*</span>
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="url"
                  value={submittedUsername}
                  onChange={(e) => setSubmittedUsername(e.target.value)}
                  placeholder="https://www.linkedin.com/in/username-kamu"
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
                  required
                />
              </div>
              <p className="text-[11px] text-muted mb-3 -mt-2">
                Akun/profil LinkedIn kamu wajib berstatus publik agar dapat diverifikasi oleh admin dan klien.
              </p>

              {isLinkedInComment && (
                <>
                  <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                    URL / Permalink Komentar Kamu di LinkedIn <span className="text-danger">*</span>
                  </p>
                  <div className="relative mb-3">
                    <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                    <input
                      type="url"
                      value={proofUrl}
                      onChange={(e) => setProofUrl(e.target.value)}
                      placeholder="https://www.linkedin.com/feed/update/.../?commentUrn=..."
                      className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
                      required
                    />
                  </div>

                  <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                    Teks komentar yang kamu tulis
                  </p>
                  <textarea
                    value={userNote}
                    onChange={(e) => setUserNote(e.target.value)}
                    placeholder="Tuliskan teks komentar kamu di sini..."
                    className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm mb-3"
                    rows={2}
                  />
                </>
              )}

              {!isLinkedInComment && (
                <>
                  <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                    Catatan untuk admin (opsional)
                  </p>
                  <textarea
                    value={userNote}
                    onChange={(e) => setUserNote(e.target.value)}
                    placeholder="Catatan tambahan (opsional)..."
                    className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm mb-3"
                    rows={2}
                  />
                </>
              )}
            </div>
          ) : !isUpvote ? (
            <>
              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                {isYouTubeUpload ? 'URL video hasil upload di YouTube' : 'URL komentar / thread setelah komentar tampil'}
              </p>
              <div className="relative mb-3">
                <LinkIcon size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder={
                    isYouTubeUpload
                      ? 'https://youtube.com/watch?v=...'
                      : isFacebookPageReview
                      ? 'https://www.facebook.com/share/p/... atau link postingan review kamu'
                      : isForumComment
                      ? 'https://community.hubspot.com/...'
                      : 'https://reddit.com/r/.../comments/...'
                  }
                  className="w-full pl-10 pr-3 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm"
                />
              </div>

              {!isYouTubeUpload && (
                <>
                  <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                    Username yang kamu pakai di {platformLabel}
                  </p>
                  <input
                    type="text"
                    value={submittedUsername}
                    onChange={(e) => setSubmittedUsername(e.target.value)}
                    placeholder={
                      isFacebookPageReview
                        ? 'Contoh: nama profile Facebook kamu'
                        : isForumComment
                        ? 'Contoh: nama profile HubSpot kamu'
                        : 'u/username'
                    }
                    className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition text-sm mb-3"
                  />
                </>
              )}

              {isAvvoComment && (
                <>
                  <div className="p-3.5 mb-3 rounded-xl bg-indigo-50 ring-2 ring-indigo-300 text-xs text-indigo-950">
                    <p className="font-extrabold text-indigo-900 mb-1">Avvo: wajib VPN Windscribe + nama bule</p>
                    <p className="leading-relaxed">Aktifkan Windscribe sebelum membuka Avvo. Gunakan akun dengan nama Bule / English. Jangan pakai akun nama lokal.</p>
                  </div>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 ring-1 ring-amber-300 cursor-pointer mb-3 select-none">
                    <input
                      type="checkbox"
                      checked={avvoVpnConfirmed}
                      onChange={(e) => setAvvoVpnConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400 text-primary focus:ring-primary h-4 w-4 shrink-0"
                    />
                    <span className="text-xs text-amber-950 font-semibold leading-snug">
                      Saya sudah menggunakan <b>Windscribe VPN</b> sebelum membuka Avvo.
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 ring-1 ring-amber-300 cursor-pointer mb-3 select-none">
                    <input
                      type="checkbox"
                      checked={avvoEnglishNameConfirmed}
                      onChange={(e) => setAvvoEnglishNameConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-amber-400 text-primary focus:ring-primary h-4 w-4 shrink-0"
                    />
                    <span className="text-xs text-amber-950 font-semibold leading-snug">
                      Akun Avvo yang saya pakai menggunakan <b>nama bule / English name</b>.
                    </span>
                  </label>
                </>
              )}

              <p className="block text-xs font-bold text-dark mb-1.5 uppercase tracking-wide">
                Catatan untuk admin (optional)
              </p>
              <textarea
                value={isForumComment ? userNote : draftComment}
                onChange={(e) => isForumComment ? setUserNote(e.target.value) : setDraftComment(e.target.value)}
                placeholder="Optional: cerita singkat tentang komentar kamu..."
                className="w-full px-4 py-3 bg-light rounded-xl border-2 border-transparent focus:outline-none focus:border-primary focus:bg-white transition resize-none text-sm"
                rows={3}
              />
            </>
          ) : null}

          {isUpvote && !isLinkedIn && (
            <p className="text-xs text-warning bg-warning/10 px-3 py-2 rounded-lg mt-2">
              Upvote task: <b>screenshot wajib</b>. Pastikan panah upvote berwarna terang/aktif.
            </p>
          )}

          {isLinkedIn && (
            <p className="text-xs text-primary bg-primary/10 px-3 py-2 rounded-lg mt-2">
              LinkedIn task: <b>screenshot bukti dan URL profil publik wajib</b> diisi dengan benar.
            </p>
          )}
          {isYouTubeUpload && (
            <p className="text-xs text-warning bg-warning/10 px-3 py-2 rounded-lg mt-2">
              YouTube Upload: <b>URL video hasil upload wajib</b>. Screenshot optional.
            </p>
          )}

          {isReviewCategory && (
            <label className="flex items-start gap-2.5 mt-4 p-3 bg-emerald-50/80 ring-1 ring-emerald-200 rounded-xl cursor-pointer select-none">
              <input
                type="checkbox"
                checked={liveProofConfirmed}
                onChange={(e) => setLiveProofConfirmed(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-600"
              />
              <span className="text-xs text-emerald-950 leading-snug">
                <b>Saya cek ulang sebelum submit:</b> post/komentar/review saya <b>MASIH TAYANG</b> dan terlihat publik saat ini — bukan kena filter, hidden, atau "Not Recommended". Kalau nanti ketahuan hilang, task ini bisa ditolak.
              </span>
            </label>
          )}

          {/* Submit button — desktop inline */}
          <div className="hidden sm:block mt-5">
            <Button
              onClick={() => submitMutation.mutate()}
              variant="success"
              size="lg"
              loading={submitMutation.isPending}
              disabled={!canSubmit}
              fullWidth
            >
              Submit untuk Approval
            </Button>
            {!canSubmit && (
              <p className="text-[11px] text-muted text-center mt-2">
                {isGoogleMapsReview && !proofImageUrl
                  ? 'Upload screenshot ulasan Google Maps kamu dulu.'
                  : isGoogleMapsReview && !submittedUsername.trim()
                  ? 'Masukkan nama akun Google reviewer kamu dulu.'
                  : isReviewCategory && !liveProofConfirmed
                  ? 'Centang konfirmasi "masih tayang" dulu ya.'
                  : isTrustpilotReview && !trustpilotConfirmed
                  ? 'Centang konfirmasi nama bule/English untuk submit.'
                  : isClutchEnglish && !clutchConfirmed
                  ? 'Centang konfirmasi akun negara English-speaking (US/UK/CA/AU) & form review Clutch.'
                  : isClutchEnglish && !submittedUsername.trim()
                  ? 'Masukkan nama atau link akun LinkedIn/Google negara English-speaking kamu dulu.'
                  : isClutchReview && !clutchConfirmed
                  ? 'Centang konfirmasi akun LinkedIn & form review Clutch.'
                  : isClutchReview && !submittedUsername.trim()
                  ? 'Masukkan nama atau link akun LinkedIn kamu dulu.'
                  : isUpvote
                  ? 'Upload screenshot dulu untuk submit.'
                  : isYouTubeUpload
                  ? 'Isi URL video YouTube hasil upload dulu.'
                  : 'Isi URL komentar/thread dan username yang kamu pakai dulu.'}
              </p>
            )}
          </div>
        </StepCard>

        {/* Sticky mobile submit */}
        <div className="sm:hidden fixed left-0 right-0 bottom-16 z-30 px-4 pb-2 pt-2 bg-light/80 backdrop-blur safe-bottom">
          <Button
            onClick={() => submitMutation.mutate()}
            variant="success"
            size="lg"
            loading={submitMutation.isPending}
            disabled={!canSubmit}
            fullWidth
          >
            Submit untuk Approval
          </Button>
        </div>
      </div>
    </Layout>
  );
}

// ============================================================
// StepCard — numbered step container with active / done states
// ============================================================
function StepCard({
  num, title, subtitle, active, done, children,
}: {
  num: number;
  title: string;
  subtitle?: string;
  active: boolean;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card
      className={`mb-3 transition ${
        done
          ? 'ring-success/40 bg-success/5'
          : active
            ? 'ring-primary/30'
            : 'ring-black/5 opacity-90'
      }`}
      padding="md"
    >
      <div className="flex items-start gap-3 mb-3">
        <div className={`w-9 h-9 rounded-full grid place-items-center shrink-0 font-extrabold text-base ${
          done
            ? 'bg-success text-white'
            : active
              ? 'bg-primary text-white'
              : 'bg-light text-muted'
        }`}>
          {done ? <Check size={18} /> : num}
        </div>
        <div className="flex-1 min-w-0 pt-0.5">
          <p className={`font-extrabold text-base leading-tight ${done ? 'text-success' : 'text-dark'}`}>
            {title}
          </p>
          {subtitle && (
            <p className="text-xs text-muted mt-0.5 leading-snug">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="pl-0 sm:pl-12">{children}</div>
    </Card>
  );
}

function platformForTask(task: any) {
  const category = task.task_category || task.task_type;
  if (category === 'youtube_upload' || task.task_category === 'youtube_upload') return 'YouTube';
  if (category === 'quora_upvote' || (category && String(category).startsWith('quora'))) return 'Quora';
  if (category === 'google_maps_review' || (category && String(category).startsWith('google_maps'))) return 'Google Maps';
  if (category === 'preferred_source' || task.task_category === 'preferred_source') return 'Google';
  if (category && String(category).startsWith('linkedin')) return 'LinkedIn';
  if (category === 'trustpilot_review' || (category && String(category).startsWith('trustpilot'))) return 'Trustpilot';
  if (category === 'yelp_review' || (category && String(category).startsWith('yelp'))) return 'Yelp';
  if (category === 'clutch_review' || (category && String(category).startsWith('clutch'))) return 'Clutch';
  if (category === 'facebook_group_comment' || category === 'facebook_page_review') return 'Facebook';
  if (category === 'avvo_review' || category === 'avvo_comment') return 'Avvo';
  if (category === 'reddit_upvote' || category === 'reddit_comment' || category === 'reddit_post_thread' || String(category).startsWith('reddit')) return 'Reddit';
  const text = `${task.title || ''} ${task.description || ''} ${task.target_url || ''}`.toLowerCase();
  if (text.includes('hubspot')) return 'HubSpot';
  if (text.includes('quora')) return 'Quora';
  if (text.includes('indiehackers')) return 'Indie Hackers';
  if (text.includes('stack')) return 'Stack Exchange';
  if (text.includes('producthunt')) return 'Product Hunt';
  return 'Forum';
}

function stripInternalBriefMarkers(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .split(/\r?\n/)
    .filter((line) => !/^(?:bulk_source|bulk_target_title|bulk_suggested|comment)=/i.test(line.trim()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitForumBrief(raw: string | null | undefined) {
  const text = raw || '';
  const commentMarker = 'COMMENT/POST YANG HARUS DIISI:';
  const detailMarker = 'DETAIL ORDER:';
  const stepsMarker = 'LANGKAH KERJA UNTUK NEWBIE:';
  const standardMarker = 'STANDARD BRIEF UNIVERSAL:';
  const platformMarker = 'Platform-specific';
  if (!text.includes(commentMarker) && !text.includes(standardMarker) && !text.includes(platformMarker)) {
    return { commentPost: text, standardBrief: '' };
  }
  const afterComment = text.includes(commentMarker) ? text.split(commentMarker)[1] : text;
  const nextMarkers = [detailMarker, stepsMarker, standardMarker, platformMarker]
    .map((marker) => ({ marker, index: afterComment.indexOf(marker) }))
    .filter((item) => item.index >= 0)
    .sort((a, b) => a.index - b.index);
  const commentPost = (nextMarkers.length ? afterComment.slice(0, nextMarkers[0].index) : afterComment).trim();
  const standardStart = text.indexOf(standardMarker);
  const platformStart = text.indexOf(platformMarker);
  const standardBrief = platformStart >= 0 ? text.slice(platformStart).trim() : standardStart >= 0 ? text.slice(standardStart).trim() : '';
  return { commentPost, standardBrief };
}

function memberSafePostingBrief(raw: string) {
  return raw
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => {
      const lower = line.toLowerCase();
      return ![
        'jawab seperti praktisi',
        'mention brand',
        'komentar harus menjawab',
        'tulis komentar',
        'tulis komentar/post',
        'tulis komentar natural',
      ].some((blocked) => lower.includes(blocked));
    })
    .join('\n')
    .trim();
}

// ============================================================
// ExampleScreenshot — CSS-only visual mock of what valid proof
// looks like across categories. Saves asset downloads + matches brand.
// ============================================================
function ExampleScreenshot({ category }: { category: string }) {
  const isUpvote = category === 'upvote' || category === 'reddit_upvote';
  const isPref = category === 'preferred_source';
  const isYT = category === 'youtube_upload';
  const isLI = category.startsWith('linkedin');
  const isTP = category.startsWith('trustpilot');
  const isYelp = category.startsWith('yelp');
  const isGM = category.startsWith('google_maps');
  const isQuora = category === 'quora_upvote';

  return (
    <div className="bg-light/60 rounded-xl p-3 ring-1 ring-black/5">
      <p className="text-[10px] uppercase font-bold tracking-wide text-muted mb-2">
        Contoh bukti yang valid
      </p>
      <div className="bg-white rounded-lg p-3 ring-1 ring-black/10 shadow-inner max-w-[280px] mx-auto">
        {isQuora ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-5 h-5 rounded bg-red-600 text-white text-[9px] grid place-items-center font-bold">▲</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">Upvote Aktif di Quora</div>
              <div className="text-[8px] text-gray-400">Tombol panah Upvote menyala</div>
            </div>
          </div>
        ) : isGM ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-5 h-5 rounded bg-blue-600 text-white text-[9px] grid place-items-center font-bold">📍</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">Review 5 Bintang di Google Maps</div>
              <div className="text-[8px] text-gray-400">Ulasan publik & nama reviewer</div>
            </div>
          </div>
        ) : isTP ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-5 h-5 rounded bg-emerald-600 text-white text-[9px] grid place-items-center font-bold">★</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">Review 5 Bintang di Trustpilot</div>
              <div className="text-[8px] text-gray-400">Ulasan & username terbit</div>
            </div>
          </div>
        ) : isYelp ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-5 h-5 rounded bg-red-600 text-white text-[9px] grid place-items-center font-bold">Y!</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">Review 5 Bintang di Yelp</div>
              <div className="text-[8px] text-gray-400">Ulasan publik & foto profil</div>
            </div>
          </div>
        ) : isPref ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-5 h-5 rounded-full bg-blue-500 text-white text-[10px] grid place-items-center font-bold">✓</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">Preferred Source Aktif</div>
              <div className="bg-gray-100 h-2 rounded w-4/5 mt-1" />
            </div>
          </div>
        ) : isYT ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-6 h-4 bg-red-600 rounded text-white text-[8px] grid place-items-center font-bold">▶</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">URL Video Publik</div>
              <div className="text-[8px] text-gray-400">youtube.com/watch?v=...</div>
            </div>
          </div>
        ) : isLI ? (
          <div className="flex items-center gap-2 py-1">
            <div className="w-5 h-5 bg-blue-700 rounded text-white text-[9px] grid place-items-center font-bold">in</div>
            <div className="flex-1">
              <div className="text-[10px] font-bold text-dark">Profil & Bukti Interaksi</div>
              <div className="text-[8px] text-gray-400">Like / Follow / Komen aktif</div>
            </div>
          </div>
        ) : isUpvote ? (
          <div className="flex items-start gap-2.5">
            <div className="flex flex-col items-center gap-1 shrink-0">
              <div className="text-orange-500 text-2xl leading-none font-black animate-pulse">▲</div>
              <div className="text-[10px] font-bold text-orange-500">142</div>
              <div className="text-gray-300 text-xl leading-none">▼</div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="bg-gray-200 h-2.5 rounded w-4/5 mb-1.5" />
              <div className="bg-gray-100 h-1.5 rounded w-3/5 mb-2" />
              <div className="bg-gray-100 h-1.5 rounded w-2/5" />
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2">
            <div className="w-6 h-6 bg-primary/20 rounded-full shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-[9px] font-bold text-primary mb-1">username kamu</div>
              <div className="bg-primary/10 ring-1 ring-primary/30 rounded-md p-2">
                <div className="bg-gray-300 h-1.5 rounded w-full mb-1" />
                <div className="bg-gray-300 h-1.5 rounded w-4/5 mb-1" />
                <div className="bg-gray-300 h-1.5 rounded w-2/3" />
              </div>
            </div>
          </div>
        )}
      </div>
      <p className="text-[11px] text-muted mt-2 text-center leading-snug">
        {isPref
          ? 'Tangkapan layar harus memperlihatkan tombol Preferred Source aktif dan URL target.'
          : isYT
          ? 'Video harus berstatus Public / Unlisted dan link dapat diakses oleh admin.'
          : isLI
          ? 'Sertakan URL profil LinkedIn kamu dan screenshot yang memperlihatkan tindakan telah selesai.'
          : isUpvote
          ? 'Panah upvote harus berwarna aktif (orange/merah). Sertakan URL bar agar admin mudah memverifikasi.'
          : 'Komentar dari username kamu harus terlihat jelas. Sertakan URL link postingan.'}
      </p>
    </div>
  );
}
