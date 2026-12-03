import { spath } from '../lib/path';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ElementType } from 'react';
import { useMemo, useState, useEffect } from 'react';
import {
  ArrowRight,
  AlertCircle,
  Check,
  Info,
  Loader2,
  Wallet,
  X,
  ArrowUp,
  MessageSquare,
  Share2,
  Plus,
  Sparkles,
  ArrowLeft,
  Send,
  Search,
  RefreshCcw,
  Edit3,
  Link as LinkIcon,
  PlayCircle,
  Star,
  ThumbsUp,
  UserPlus,
  MapPin,
  Gift,
  FileText,
  CheckSquare,
  TrendingUp,
  Users,
  MessageCircle,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { RedditLayout } from '../components/RedditLayout';
import { EmailWhitelistNotice } from '../components/EmailWhitelistNotice';
import { DynamicServiceOrderForm } from '../components/DynamicServiceOrderForm';
import {
  BulkReviewImagesToolbar,
  PoolReviewImagesPicker,
  SingleReviewImagePicker,
} from '../components/ReviewImagesField';
import { useOrderReviewImages } from '../hooks/useOrderReviewImages';
import { useRedditCredits } from '../hooks/useRedditCredits';
import { useRedditOrders } from '../hooks/useRedditOrders';
import {
  formatUSD,
  generateForumComment,
  isInvalidOrSearchForumUrl,
  submitFeatureRequest,
  straightPrice,
  straightEnabled,
  straightPlatformKey,
  LINKEDIN_FOLLOW_BASE_CENTS,
  getLinkedInFollowUnitCents,
  getStraightServices,
  verifyForumThreadUrl,
  type StraightServiceRecord,
} from '../lib/api';
import { useStraightPricing, useStraightRedditServiceEnabled } from '../hooks/useStraightPricing';

const PRESET_QUANTITIES = [25, 50, 100, 250, 500];
// Legacy fallbacks — only used until the pricing matrix loads (or before the
// migration is applied). The matrix (straight_pricing) is the source of truth.
const FALLBACK_UPVOTE_CENTS = 50;
const FALLBACK_COMMENT_PLAIN_CENTS = 500;
const FALLBACK_COMMENT_LINK_CENTS = 550;
const BULK_COMMENT_DRAFT_KEY = 'straight:forum-comment-bulk:v1';

function PlatformRiskDisclaimer({ platform = 'Third-party platforms' }: { platform?: string }) {
  return (
    <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-amber-950 flex items-start gap-2.5">
      <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
      <div className="leading-relaxed">
        <span className="font-bold text-amber-950">Platform Risk Notice:</span> Third-party platforms ({platform}) strictly regulate reviews, comments, and engagement. While all tasks are completed by real independent human accounts, platforms may moderate, filter content, or sanction accounts at their discretion. Straight Ltd does not bear responsibility for any platform enforcement, review filtering, or account suspensions.
      </div>
    </div>
  );
}

function DripFeedSelector({
  value,
  onChange,
  quantity,
  platform = 'reviews',
  themeColor = 'indigo',
}: {
  value: number;
  onChange: (hours: number) => void;
  quantity: number;
  platform?: string;
  themeColor?: 'red' | 'indigo' | 'emerald';
}) {
  const activeClass =
    themeColor === 'red'
      ? 'border-red-600 bg-red-50 text-red-950 ring-1 ring-red-500'
      : themeColor === 'emerald'
      ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500'
      : 'border-indigo-600 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-500';

  const badgeClass =
    themeColor === 'red'
      ? 'bg-red-600 text-white'
      : themeColor === 'emerald'
      ? 'bg-emerald-600 text-white'
      : 'bg-indigo-600 text-white';

  const options = [
    {
      hours: 0,
      label: '⚡ Instant / All at once',
      sub: 'All slots open immediately in worker queue',
      recommended: false,
    },
    {
      hours: 24,
      label: '🛡️ 1 per 24 hours',
      sub: 'Safest pacing. Avoids platform spam triggers',
      recommended: true,
    },
    {
      hours: 48,
      label: '🐢 1 per 48 hours',
      sub: 'Ultra-gradual pacing for organic long-term growth',
      recommended: false,
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Clock size={16} className="text-slate-500" />
          Delivery Pacing (Drip Feed)
        </label>
        {quantity > 1 && value > 0 && (
          <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
            ~{Math.ceil((quantity * value) / 24)} days total schedule
          </span>
        )}
      </div>

      {quantity <= 1 ? (
        <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200">
          Drip feed pacing applies when ordering 2 or more {platform}. Single {platform} order will dispatch immediately.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {options.map((opt) => {
            const isSelected = value === opt.hours;
            return (
              <button
                key={opt.hours}
                type="button"
                onClick={() => onChange(opt.hours)}
                className={`p-3 rounded-xl border text-left transition relative flex flex-col justify-between ${
                  isSelected
                    ? activeClass
                    : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-xs font-bold">{opt.label}</span>
                    {opt.recommended && (
                      <span className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded ${badgeClass}`}>
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">{opt.sub}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface Service {
  id: string;
  platform: string;
  name: string;
  icon: ElementType;
  description: string;
  status: 'active' | 'coming_soon' | 'request' | 'paused';
  badge?: string;
  iconBg: string;
  iconColor: string;
  serviceKey?: string;
  dynamicSlug?: string;
  serviceCategory?: string;
}

const SERVICES: Service[] = [
  {
    id: 'reddit-upvote',
    platform: 'Reddit',
    name: 'Upvotes',
    icon: ArrowUp,
    description: 'Paid Reddit upvotes are discontinued for platform compliance',
    status: 'paused',
    badge: 'Discontinued',
    iconBg: 'bg-slate-100',
    iconColor: 'text-slate-400',
  },
  {
    id: 'youtube-upload',
    platform: 'YouTube',
    name: 'Video Upload',
    icon: PlayCircle,
    description: 'Upload your video to a live YouTube channel with full metadata',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-red-100',
    iconColor: 'text-red-600',
  },
  {
    id: 'preferred-source',
    platform: 'Google',
    name: 'Preferred Source',
    icon: Star,
    description: 'Real people choose your site as their Preferred Source on Google',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-emerald-100',
    iconColor: 'text-emerald-600',
  },
  {
    id: 'google-maps-review',
    platform: 'Google',
    name: 'Maps Reviews',
    icon: MapPin,
    description: 'Real people write 5-star Google Maps reviews from $5.00/review',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-emerald-100',
    iconColor: 'text-emerald-600',
  },
  {
    id: 'google-maps-review-targeted',
    platform: 'Google',
    name: 'Maps Reviews (Location Targeted)',
    icon: MapPin,
    description: 'Google Maps reviews targeted to a specific city/state ($6.00/review)',
    status: 'active',
    badge: 'Targeted City/State',
    iconBg: 'bg-emerald-100',
    iconColor: 'text-emerald-700',
    dynamicSlug: 'google_maps_review_targeted',
  },
  {
    id: 'linkedin-like',
    platform: 'LinkedIn',
    name: 'Post Likes',
    icon: ThumbsUp,
    description: 'Real people like your LinkedIn post at a natural pace',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
  },
  {
    id: 'linkedin-follow',
    platform: 'LinkedIn',
    name: 'Company Followers',
    icon: UserPlus,
    description: 'Real people follow your LinkedIn company page · From $0.70/follower',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
  },
  {
    id: 'linkedin-comment',
    platform: 'LinkedIn',
    name: 'Post Comments',
    icon: MessageSquare,
    description: 'Helpful comments written from your brief or custom text',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
  },
  {
    id: 'trustpilot-review',
    platform: 'Trustpilot',
    name: 'Business Review',
    icon: Star,
    description: 'Real people write reviews on your Trustpilot profile ($5.00/review)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-emerald-100',
    iconColor: 'text-emerald-700',
  },
  {
    id: 'yelp-review',
    platform: 'Yelp',
    name: 'Business Review',
    icon: Star,
    description: 'Real people write reviews on your Yelp business page ($5.00/review)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-red-100',
    iconColor: 'text-red-700',
  },
  {
    id: 'clutch-review-english',
    platform: 'Clutch',
    name: 'English-Speaking Account ($15)',
    icon: Star,
    description: 'Verified B2B review using an account from English-speaking countries ($15.00/review)',
    status: 'active',
    badge: 'English-Speaking',
    iconBg: 'bg-indigo-100',
    iconColor: 'text-indigo-800',
  },
  {
    id: 'clutch-review',
    platform: 'Clutch',
    name: 'Anonymous / Random Account ($5)',
    icon: Star,
    description: 'Verified B2B review using an anonymous or random account ($5.00/review)',
    status: 'active',
    badge: 'Anonym / Random',
    iconBg: 'bg-slate-100',
    iconColor: 'text-slate-700',
  },
  {
    id: 'quora-upvote',
    platform: 'Quora',
    name: 'Quora Up Votes',
    icon: ArrowUp,
    description: 'Real people upvote your Quora post ($0.20/upvote)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-red-100',
    iconColor: 'text-red-700',
  },
  {
    id: 'facebook-page-review',
    platform: 'Facebook',
    name: 'Facebook Review',
    icon: Star,
    description: 'Customer feedback for your Facebook Page, written by real customers ($5.00/review)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
    dynamicSlug: 'facebook_page_review',
  },
  {
    id: 'facebook-group-comment',
    platform: 'Facebook',
    name: 'Facebook Group Comments',
    icon: MessageSquare,
    description: 'Direct helpful comments inside niche Facebook Groups ($5.00/comment)',
    status: 'active',
    badge: 'Direct Group Posts',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
    dynamicSlug: 'facebook_group_comment',
  },
  {
    id: 'avvo-comment',
    platform: 'Avvo',
    name: 'Avvo Review',
    icon: Star,
    description: 'Helpful, honest reviews on an Avvo profile ($5.00/review)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-indigo-100',
    iconColor: 'text-indigo-700',
    dynamicSlug: 'avvo_review',
  },
  {
    id: 'reddit-comment',
    platform: 'Forums',
    name: 'Comments',
    icon: MessageSquare,
    description: 'Helpful comments for Reddit, Quora, HubSpot, and niche forums',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-600',
  },
  {
    id: 'forum-comment',
    platform: 'Forums',
    name: 'Forum & Discussion Comments',
    icon: MessageSquare,
    description: 'Contextual comments on niche forums and discussion threads ($5.00/comment)',
    status: 'active',
    badge: 'Contextual Placement',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
    dynamicSlug: 'forum_comment',
  },
  {
    id: 'reddit-share',
    platform: 'Reddit',
    name: 'Shares',
    icon: Share2,
    description: 'Cross-post amplification to relevant subreddits',
    status: 'coming_soon',
    badge: 'Q3 2026',
    iconBg: 'bg-purple-100',
    iconColor: 'text-purple-600',
  },
  {
    id: 'reddit-thread',
    platform: 'Reddit',
    name: 'New Threads',
    icon: Plus,
    description: 'Original thread submissions to target subs',
    status: 'coming_soon',
    badge: 'Q4 2026',
    iconBg: 'bg-emerald-100',
    iconColor: 'text-emerald-600',
  },
  {
    id: 'facebook',
    platform: 'Facebook',
    name: 'Likes & Shares',
    icon: Share2,
    description: 'Native Facebook engagement at scale',
    status: 'coming_soon',
    badge: 'Q4 2026',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-700',
  },
  // Reseller Services (Partner network fulfillment, 2x markup)
  {
    id: 'sms-social-likes',
    platform: 'Social',
    name: 'Organic Likes & Shares',
    icon: ThumbsUp,
    description: 'Real people like and share your social media post (from $3.12 / 10 likes)',
    status: 'active',
    badge: 'Popular',
    iconBg: 'bg-rose-100',
    iconColor: 'text-rose-600',
    serviceKey: 'sms_social_likes',
  },
  {
    id: 'sms-comment-likes',
    platform: 'Social',
    name: 'Top Comment Likes',
    icon: ArrowUp,
    description: 'Boost your comment to top position with real upvotes (from $7.50 / 20 likes)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-amber-100',
    iconColor: 'text-amber-600',
    serviceKey: 'sms_comment_likes',
  },
  {
    id: 'sms-real-followers',
    platform: 'Social',
    name: 'Real Human Followers',
    icon: Users,
    description: 'Authentic human followers for branding and social proof (from $12.50 / 50 followers)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-indigo-100',
    iconColor: 'text-indigo-600',
    serviceKey: 'sms_real_followers',
  },
  {
    id: 'sms-giveaway-followers',
    platform: 'Growth',
    name: 'Giveaway Audience Growth',
    icon: Gift,
    description: 'Rapid audience expansion via managed giveaway campaigns (from $37.38 / 2k followers)',
    status: 'active',
    badge: 'High Volume',
    iconBg: 'bg-emerald-100',
    iconColor: 'text-emerald-600',
    serviceKey: 'sms_giveaway_followers',
  },
  {
    id: 'sms-real-comments',
    platform: 'Social',
    name: 'Custom Real Comments',
    icon: MessageSquare,
    description: 'Authentic, contextual comments from active human profiles (from $10.00 / 20 comments)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-blue-100',
    iconColor: 'text-blue-600',
    serviceKey: 'sms_real_comments',
  },
  {
    id: 'sms-reply-comments',
    platform: 'Social',
    name: 'Discussion Thread Replies',
    icon: MessageCircle,
    description: 'Natural reply comments to stimulate discussions and engagement (from $11.25 / 20 replies)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-sky-100',
    iconColor: 'text-sky-600',
    serviceKey: 'sms_reply_comments',
  },
  {
    id: 'sms-engagement-combo',
    platform: 'Social',
    name: 'Comment + Like Combo',
    icon: Sparkles,
    description: 'Balanced package of custom comments and post likes (from $12.50 / 20 pairs)',
    status: 'active',
    badge: 'Value Pack',
    iconBg: 'bg-violet-100',
    iconColor: 'text-violet-600',
    serviceKey: 'sms_engagement_combo',
  },
  {
    id: 'sms-video-views',
    platform: 'Short-Form Video',
    name: 'TikTok & Reels Views',
    icon: PlayCircle,
    description: 'High retention video views for TikTok and Instagram Reels (from $6.88 / 1k views)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-red-100',
    iconColor: 'text-red-600',
    serviceKey: 'sms_video_views',
  },
  {
    id: 'sms-survey-respondents',
    platform: 'Research',
    name: 'Survey & Form Respondents',
    icon: FileText,
    description: 'Real people fill out your questionnaire or survey form (from $17.50 / 20 responses)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-teal-100',
    iconColor: 'text-teal-600',
    serviceKey: 'sms_survey_respondents',
  },
  {
    id: 'sms-public-votes',
    platform: 'Competitions',
    name: 'Public Contest Votes & Polls',
    icon: CheckSquare,
    description: 'Real unique votes for public competitions, contests, and polls (from $12.50 / 20 votes)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-orange-100',
    iconColor: 'text-orange-600',
    serviceKey: 'sms_public_votes',
  },
  {
    id: 'sms-campaign-posts',
    platform: 'Amplification',
    name: 'Campaign Post Amplification',
    icon: Share2,
    description: 'Real users publish your ready-to-post material on their accounts (from $25.00 / 20 posts)',
    status: 'active',
    badge: 'New',
    iconBg: 'bg-cyan-100',
    iconColor: 'text-cyan-600',
    serviceKey: 'sms_campaign_posts',
  },
  {
    id: 'sms-twitter-trending',
    platform: 'X (Twitter)',
    name: 'Trending Topic Campaign',
    icon: TrendingUp,
    description: 'Guaranteed organic trending topic on X (Twitter) (from $1,000.00 / 1 hour)',
    status: 'active',
    badge: 'High Impact',
    iconBg: 'bg-slate-900',
    iconColor: 'text-slate-100',
    serviceKey: 'sms_twitter_trending',
  },
  {
    id: 'custom',
    platform: 'Custom',
    name: 'Request a service',
    icon: Sparkles,
    description: 'Twitter, Discord, custom integration?',
    status: 'request',
    iconBg: 'bg-amber-100',
    iconColor: 'text-amber-600',
  },
];

type ViewMode =
  | 'select'
  | 'reddit-upvote'
  | 'reddit-comment'
  | 'youtube-upload'
  | 'preferred-source'
  | 'linkedin-like'
  | 'linkedin-follow'
  | 'linkedin-comment'
  | 'trustpilot-review'
  | 'google-maps-review'
  | 'yelp-review'
  | 'clutch-review'
  | 'clutch-review-english'
  | 'quora-upvote'
  | 'reseller-order'
  | 'coming-soon'
  | 'feature-request'
  | 'dynamic-service';

type BulkForumTarget = {
  keyword: string;
  title: string;
  url: string;
  platform: string;
};

export function RedditNewOrder() {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const [searchParams] = useSearchParams();
  const serviceParam = searchParams.get('service');
  const normalizedServiceParam = serviceParam?.toLowerCase().replace(/_/g, '-') || '';
  const startsInComments = normalizedServiceParam === 'comments';
  const startsInYelp = normalizedServiceParam === 'yelp' || normalizedServiceParam === 'yelp-review';
  const startsInClutchEnglish = normalizedServiceParam === 'clutch-review-english' || normalizedServiceParam === 'clutch-english';
  const startsInClutch = startsInClutchEnglish || normalizedServiceParam === 'clutch' || normalizedServiceParam === 'clutch-review';
  const startsInTrustpilot = normalizedServiceParam === 'trustpilot' || normalizedServiceParam === 'trustpilot-review';
  const startsInGoogleMaps = normalizedServiceParam === 'gmaps' || normalizedServiceParam === 'google-maps' || normalizedServiceParam === 'google-maps-review';
  const startsInLinkedInLike = normalizedServiceParam === 'linkedin-like';
  const startsInLinkedInFollow = normalizedServiceParam === 'linkedin-follow';
  const startsInLinkedInComment = normalizedServiceParam === 'linkedin-comment';

  const [dynamicServices, setDynamicServices] = useState<StraightServiceRecord[]>([]);
  const [selectedDynamicService, setSelectedDynamicService] = useState<StraightServiceRecord | null>(null);

  const [view, setView] = useState<ViewMode>(() => {
    if (startsInComments) return 'reddit-comment';
    if (startsInYelp) return 'yelp-review';
    if (startsInClutchEnglish) return 'clutch-review-english';
    if (startsInClutch) return 'clutch-review';
    if (startsInTrustpilot) return 'trustpilot-review';
    if (startsInGoogleMaps) return 'google-maps-review';
    if (startsInLinkedInLike) return 'linkedin-like';
    if (startsInLinkedInFollow) return 'linkedin-follow';
    if (startsInLinkedInComment) return 'linkedin-comment';
    return 'select';
  });

  useEffect(() => {
    getStraightServices().then((list) => {
      setDynamicServices(list);
      if (serviceParam) {
        const cleanParam = serviceParam.toLowerCase().replace(/-/g, '_');
        const aliases: Record<string, string> = { avvo: 'avvo_review', avvo_comment: 'avvo_review', facebook: 'facebook_page_review', 'facebook-review': 'facebook_page_review' };
        const resolvedParam = aliases[serviceParam.toLowerCase()] || cleanParam;
        const match = list.find((s) => s.slug === resolvedParam || s.slug === cleanParam || s.slug === serviceParam);
        const dedicatedSlugs = new Set([
          'comments', 'yelp', 'yelp_review', 'clutch', 'clutch_review', 'clutch_review_english',
          'trustpilot', 'trustpilot_review', 'gmaps', 'google_maps', 'google_maps_review',
          'linkedin_like', 'linkedin_follow', 'linkedin_comment',
        ]);
        if (match && match.enabled && !dedicatedSlugs.has(cleanParam)) {
          setSelectedDynamicService(match);
          setView('dynamic-service');
        }
      }
    });
  }, [serviceParam]);
  const [activeService, setActiveService] = useState<Service | null>(() => {
    if (startsInComments) return SERVICES.find((s) => s.id === 'reddit-comment') || null;
    if (startsInYelp) return SERVICES.find((s) => s.id === 'yelp-review') || null;
    if (startsInClutchEnglish) return SERVICES.find((s) => s.id === 'clutch-review-english') || null;
    if (startsInClutch) return SERVICES.find((s) => s.id === 'clutch-review') || null;
    if (startsInTrustpilot) return SERVICES.find((s) => s.id === 'trustpilot-review') || null;
    if (startsInGoogleMaps) return SERVICES.find((s) => s.id === 'google-maps-review') || null;
    return null;
  });
  const sourceKeyword = searchParams.get('keyword') || '';
  const prefillUrl = searchParams.get('url') || '';
  const startsInBulk = searchParams.get('bulk') === 'ranking-forum';
  const [bulkTargets] = useState<BulkForumTarget[]>(() => {
    if (!startsInBulk) return [];
    try {
      const raw = window.localStorage.getItem(BULK_COMMENT_DRAFT_KEY);
      const parsed = raw ? JSON.parse(raw) as { targets?: BulkForumTarget[] } : null;
      return Array.isArray(parsed?.targets) ? parsed.targets : [];
    } catch {
      return [];
    }
  });

  const pricing = useStraightPricing();
  const redditServiceEnabled = useStraightRedditServiceEnabled();
  // Reflect admin on/off toggles: an "active" service whose matrix rows are all
  // OFF shows as paused (and can't be opened). The order RPCs enforce this too.
  const services = useMemo(() => SERVICES.map((s) => {
    // If Reddit master switch is disabled, pause all Reddit-platform cards
    if (s.platform === 'Reddit' && !redditServiceEnabled) {
      return { ...s, status: 'paused' as const };
    }
    if (s.id === 'reddit-upvote') {
      const redditOn = redditServiceEnabled && straightEnabled(pricing, 'reddit_upvote', false);
      return { ...s, status: redditOn ? ('active' as const) : ('paused' as const) };
    }
    if (s.id === 'reddit-comment') {
      const on = ['reddit_comment_plain', 'reddit_comment_link', 'forum_comment_plain', 'forum_comment_link']
        .some((k) => straightEnabled(pricing, k, true));
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'youtube-upload') {
      const on = straightEnabled(pricing, 'youtube_upload', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'preferred-source') {
      const on = straightEnabled(pricing, 'preferred_source', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'linkedin-like') {
      const on = straightEnabled(pricing, 'linkedin_like', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'linkedin-follow') {
      const on = straightEnabled(pricing, 'linkedin_follow', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'linkedin-comment') {
      const on = straightEnabled(pricing, 'linkedin_comment', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'trustpilot-review') {
      const pricingOn = straightEnabled(pricing, 'trustpilot_review', false);
      const svcRow = dynamicServices.find((ds) => ds.slug === 'trustpilot_review');
      const svcOn = svcRow ? svcRow.enabled : false;
      return { ...s, status: (pricingOn && svcOn) ? s.status : 'paused' as const };
    }
    if (s.id === 'google-maps-review') {
      const on = straightEnabled(pricing, 'google_maps_review', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'yelp-review') {
      const on = straightEnabled(pricing, 'yelp_review', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'clutch-review-english') {
      const on = straightEnabled(pricing, 'clutch_review_english', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'clutch-review') {
      const on = straightEnabled(pricing, 'clutch_review', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.id === 'quora-upvote') {
      const on = straightEnabled(pricing, 'quora_upvote', true);
      return { ...s, status: on ? s.status : 'paused' as const };
    }
    if (s.dynamicSlug) {
      const row = dynamicServices.find((ds) => ds.slug === s.dynamicSlug);
      return { ...s, status: row?.enabled ? 'active' as const : 'paused' as const };
    }
    return s;
  }), [pricing, redditServiceEnabled, dynamicServices]);

  const handleServiceClick = (service: Service) => {
    if (service.status === 'paused') {
      toast('This service is paused right now. Check back soon.');
      return;
    }
    setActiveService(service);
    if (service.serviceKey) {
      setView('reseller-order');
      return;
    }
    if (service.dynamicSlug) {
      const row = dynamicServices.find((ds) => ds.slug === service.dynamicSlug);
      if (row?.enabled) {
        setSelectedDynamicService(row);
        setView('dynamic-service');
        return;
      }
    }
    if (service.status === 'active') {
      setView(service.id as ViewMode);
    } else if (service.status === 'coming_soon') {
      setView('coming-soon');
    } else if (service.status === 'request') {
      setView('feature-request');
    }
  };

  const handleSelectDynamic = (s: StraightServiceRecord) => {
    setSelectedDynamicService(s);
    setView('dynamic-service');
  };

  const handleBack = () => {
    setView('select');
    setActiveService(null);
    setSelectedDynamicService(null);
  };

  return (
    <RedditLayout>
      {view === 'select' && (
        <ServiceSelector
          services={services}
          dynamicServices={dynamicServices}
          onSelect={handleServiceClick}
          onSelectDynamic={handleSelectDynamic}
        />
      )}
      {view === 'dynamic-service' && selectedDynamicService && (
        <DynamicServiceOrderForm
          service={selectedDynamicService}
          onBack={handleBack}
          onSuccess={(orderId: number) => navigate(spath(`/orders/${orderId}`))}
          credits={balance || 0}
          onTopup={() => navigate(spath('/topup'))}
        />
      )}
      {view === 'reddit-upvote' && <RedditUpvoteOrderForm onBack={handleBack} />}
      {view === 'youtube-upload' && <YouTubeUploadOrderForm onBack={handleBack} />}
      {view === 'preferred-source' && <PreferredSourceOrderForm onBack={handleBack} />}
      {view === 'linkedin-like' && <LinkedInOrderForm serviceType="linkedin_like" onBack={handleBack} />}
      {view === 'linkedin-follow' && <LinkedInOrderForm serviceType="linkedin_follow" onBack={handleBack} />}
      {view === 'linkedin-comment' && <LinkedInOrderForm serviceType="linkedin_comment" onBack={handleBack} />}
      {view === 'trustpilot-review' && (
        <TrustpilotOrderForm
          onBack={handleBack}
          serviceEnabled={dynamicServices.find((ds) => ds.slug === 'trustpilot_review')?.enabled ?? false}
        />
      )}
      {view === 'google-maps-review' && <GoogleMapsReviewOrderForm onBack={handleBack} />}
      {view === 'quora-upvote' && <QuoraUpvoteOrderForm onBack={handleBack} />}
      {view === 'yelp-review' && <YelpReviewOrderForm onBack={handleBack} />}
      {view === 'clutch-review' && (
        <ClutchReviewOrderForm key="clutch-anonymous" defaultAccountType="anonymous" onBack={handleBack} />
      )}
      {view === 'clutch-review-english' && (
        <ClutchReviewOrderForm key="clutch-english" defaultAccountType="english" onBack={handleBack} />
      )}
      {view === 'reseller-order' && activeService && (
        <ResellerOrderForm service={activeService} onBack={handleBack} />
      )}
      {view === 'reddit-comment' && (
        <ForumCommentOrderForm
          onBack={handleBack}
          prefillUrl={prefillUrl}
          sourceKeyword={sourceKeyword}
          bulkTargets={bulkTargets}
        />
      )}
      {view === 'coming-soon' && activeService && (
        <ComingSoonForm service={activeService} onBack={handleBack} />
      )}
      {view === 'feature-request' && <FeatureRequestForm onBack={handleBack} />}
    </RedditLayout>
  );
}

// Map a dynamic catalog row onto its matching category section so newly added
// admin services never dump into "Custom & Added Services" across unrelated tabs.
function dynamicRecordToServiceCard(ds: StraightServiceRecord): Service {
  const rawPlatform = (ds.platform || '').trim().toLowerCase();
  const isReview = ds.category === 'review';
  const platformMap: Record<string, { platform: string; icon: ElementType; iconBg: string; iconColor: string }> = {
    google: { platform: 'Google', icon: isReview ? MapPin : Star, iconBg: 'bg-emerald-100', iconColor: 'text-emerald-700' },
    clutch: { platform: 'Clutch', icon: Star, iconBg: 'bg-indigo-100', iconColor: 'text-indigo-700' },
    facebook: { platform: 'Facebook', icon: isReview ? Star : MessageSquare, iconBg: 'bg-blue-100', iconColor: 'text-blue-700' },
    forum: { platform: 'Forums', icon: MessageSquare, iconBg: 'bg-blue-100', iconColor: 'text-blue-700' },
    forums: { platform: 'Forums', icon: MessageSquare, iconBg: 'bg-blue-100', iconColor: 'text-blue-700' },
    avvo: { platform: 'Avvo', icon: isReview ? Star : MessageSquare, iconBg: 'bg-indigo-100', iconColor: 'text-indigo-700' },
    yelp: { platform: 'Yelp', icon: Star, iconBg: 'bg-red-100', iconColor: 'text-red-700' },
    trustpilot: { platform: 'Trustpilot', icon: Star, iconBg: 'bg-emerald-100', iconColor: 'text-emerald-700' },
    quora: { platform: 'Quora', icon: ArrowUp, iconBg: 'bg-red-100', iconColor: 'text-red-700' },
    linkedin: { platform: 'LinkedIn', icon: Users, iconBg: 'bg-blue-100', iconColor: 'text-blue-700' },
    youtube: { platform: 'YouTube', icon: PlayCircle, iconBg: 'bg-red-100', iconColor: 'text-red-600' },
    reddit: { platform: 'Reddit', icon: MessageSquare, iconBg: 'bg-orange-100', iconColor: 'text-orange-600' },
    twitter: { platform: 'X (Twitter)', icon: MessageSquare, iconBg: 'bg-slate-100', iconColor: 'text-slate-700' },
    x: { platform: 'X (Twitter)', icon: MessageSquare, iconBg: 'bg-slate-100', iconColor: 'text-slate-700' },
    tiktok: { platform: 'Short-Form Video', icon: PlayCircle, iconBg: 'bg-red-100', iconColor: 'text-red-700' },
    video: { platform: 'Short-Form Video', icon: PlayCircle, iconBg: 'bg-red-100', iconColor: 'text-red-700' },
    social: { platform: 'Social', icon: Users, iconBg: 'bg-indigo-100', iconColor: 'text-indigo-700' },
  };
  const mapped = platformMap[rawPlatform] || {
    platform: 'CustomAdded',
    icon: Sparkles,
    iconBg: 'bg-orange-100',
    iconColor: 'text-orange-600',
  };
  const label = ds.platform ? ds.platform.charAt(0).toUpperCase() + ds.platform.slice(1) : 'Custom';
  return {
    id: ds.slug.replace(/_/g, '-'),
    platform: mapped.platform,
    name: ds.name,
    icon: mapped.icon,
    description: `${label} · ${formatUSD(ds.unit_price_cents)}/unit`,
    status: 'active',
    badge: ds.badge_text || 'Live',
    iconBg: mapped.iconBg,
    iconColor: mapped.iconColor,
    dynamicSlug: ds.slug,
    serviceCategory: ds.category,
  };
}

// ============================================================
// View 1: Service Selector
// ============================================================
function ServiceSelector({
  services,
  dynamicServices = [],
  onSelect,
  onSelectDynamic,
}: {
  services: Service[];
  dynamicServices?: StraightServiceRecord[];
  onSelect: (s: Service) => void;
  onSelectDynamic?: (s: StraightServiceRecord) => void;
}) {
  const [activeFilter, setActiveFilter] = useState<'all' | 'reviews' | 'forum' | 'facebook' | 'avvo' | 'yelp' | 'clutch' | 'google' | 'linkedin' | 'trustpilot' | 'quora' | 'social' | 'video' | 'twitter'>('all');

  const extraDynamicServices: Service[] = dynamicServices
    .filter((ds) => ds.enabled && !SERVICES.some((s) => s.id === ds.slug || s.id === ds.slug.replace(/_/g, '-') || s.dynamicSlug === ds.slug))
    .map(dynamicRecordToServiceCard);

  const combinedServices = [...services, ...extraDynamicServices];

  // Hide paused services entirely — admin turned them off.
  // Reddit cards show when pricing matrix has them enabled.
  const visible = combinedServices.filter((s) => {
    if (s.status === 'paused') return false;
    if (activeFilter === 'reviews') {
      return (
        s.serviceCategory === 'review' ||
        s.id === 'google-maps-review' ||
        s.id === 'google-maps-review-targeted' ||
        s.id === 'trustpilot-review' ||
        s.id === 'yelp-review' ||
        s.id === 'clutch-review' ||
        s.id === 'clutch-review-english' ||
        s.id === 'facebook-page-review' ||
        s.id === 'avvo-comment'
      );
    }
    if (activeFilter === 'forum') {
      return s.platform === 'Forums';
    }
    if (activeFilter === 'facebook') {
      return s.platform === 'Facebook';
    }
    if (activeFilter === 'avvo') {
      return s.platform === 'Avvo';
    }
    if (activeFilter === 'trustpilot') {
      return s.platform === 'Trustpilot';
    }
    if (activeFilter === 'quora') {
      return s.platform === 'Quora';
    }
    if (activeFilter === 'yelp') {
      return s.platform === 'Yelp';
    }
    if (activeFilter === 'clutch') {
      return s.platform === 'Clutch';
    }
    if (activeFilter === 'google') {
      return s.platform === 'Google';
    }
    if (activeFilter === 'linkedin') {
      return s.platform === 'LinkedIn';
    }
    if (activeFilter === 'social') {
      return s.platform === 'Social' || s.platform === 'Growth' || s.platform === 'Research' || s.platform === 'Competitions' || s.platform === 'Amplification';
    }
    if (activeFilter === 'video') {
      return s.platform === 'Short-Form Video' || s.platform === 'YouTube';
    }
    if (activeFilter === 'twitter') {
      return s.platform === 'X (Twitter)';
    }
    return true;
  });
  const redditServices = visible.filter((s) => s.platform === 'Reddit');
  const youtubeServices = visible.filter((s) => s.platform === 'YouTube');
  const googleServices = visible.filter((s) => s.platform === 'Google');
  const linkedinServices = visible.filter((s) => s.platform === 'LinkedIn');
  const trustpilotServices = visible.filter((s) => s.platform === 'Trustpilot');
  const yelpServices = visible.filter((s) => s.platform === 'Yelp');
  const clutchServices = visible.filter((s) => s.platform === 'Clutch');
  const quoraServices = visible.filter((s) => s.platform === 'Quora');
  const socialServices = visible.filter((s) => s.platform === 'Social');
  const videoServices = visible.filter((s) => s.platform === 'Short-Form Video');
  const growthServices = visible.filter((s) => s.platform === 'Growth' || s.platform === 'Research' || s.platform === 'Competitions' || s.platform === 'Amplification');
  const twitterServices = visible.filter((s) => s.platform === 'X (Twitter)');
  const forumServices = visible.filter((s) => s.platform === 'Forums');
  const facebookServices = visible.filter((s) => s.platform === 'Facebook');
  const avvoServices = visible.filter((s) => s.platform === 'Avvo');
  const customServices = visible.filter((s) => s.platform === 'Custom');
  const customDynamicServices = visible.filter((s) => s.platform === 'CustomAdded');

  return (
    <div className="p-6 md:p-10 max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-slate-900">New order</h1>
        <p className="text-slate-600 mt-1">Choose a service to start. Or request something we don't yet offer.</p>
      </div>

      {/* Category Quick Filter Pills */}
      <div className="flex flex-wrap items-center gap-2 mb-8 pb-3 border-b border-slate-200">
        {[
          { id: 'all', label: 'All Services' },
          { id: 'reviews', label: '⭐ Reviews (Maps, Facebook, Avvo)' },
          { id: 'forum', label: 'Forums' },
          { id: 'facebook', label: 'Facebook' },
          { id: 'avvo', label: 'Avvo' },
          { id: 'trustpilot', label: 'Trustpilot' },
          { id: 'quora', label: 'Quora' },
          { id: 'clutch', label: 'Clutch' },
          { id: 'yelp', label: 'Yelp' },
          { id: 'google', label: 'Google' },
          { id: 'linkedin', label: 'LinkedIn' },
          { id: 'social', label: 'Social & Followers' },
          { id: 'video', label: 'Video (TikTok/YouTube)' },
          { id: 'twitter', label: 'X (Twitter)' },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setActiveFilter(f.id as any)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
              activeFilter === f.id
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Platform: Reddit */}
      {redditServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <img src="/platforms/reddit.png" alt="Reddit" className="w-7 h-7 object-contain" />
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Reddit</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {redditServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: YouTube */}
      {youtubeServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <img src="/platforms/youtube.png" alt="YouTube" className="w-7 h-7 object-contain" />
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">YouTube</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {youtubeServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: Google */}
      {googleServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <img src="/platforms/google.png" alt="Google" className="w-7 h-7 object-contain" />
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Google</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {googleServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: LinkedIn */}
      {linkedinServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <img src="/platforms/linkedin.png" alt="LinkedIn" className="w-7 h-7 object-contain" />
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">LinkedIn</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {linkedinServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: Trustpilot */}
      {trustpilotServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <img src="/platforms/trustpilot.png" alt="Trustpilot" className="w-7 h-7 object-contain" />
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Trustpilot</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {trustpilotServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: Yelp */}
      {yelpServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center text-white font-black text-xs shadow-sm">
              Y!
            </div>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Yelp</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold">Active</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {yelpServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: Clutch.co */}
      {clutchServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-black text-xs shadow-sm">
              C!
            </div>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Clutch.co</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">Active</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {clutchServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Platform: Quora */}
      {quoraServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Quora</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold">Active</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {quoraServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Category: Social Engagement */}
      {socialServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Social Engagement & Community</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">100% Real People</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {socialServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Category: Short-Form Video */}
      {videoServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Short-Form Video (TikTok & Reels)</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-semibold">Instant Start</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {videoServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Category: Growth, Surveys & Contests */}
      {growthServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Growth, Surveys & Contests</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 font-semibold">High Volume</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {growthServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Category: X (Twitter) */}
      {twitterServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">X (Twitter) Campaigns</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-900 text-white font-semibold">Premium</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {twitterServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Facebook */}
      {facebookServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Facebook</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">Active</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {facebookServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Avvo */}
      {avvoServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Avvo</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">Active</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {avvoServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Other platforms */}
      {forumServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Forum discovery</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {forumServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} />
            ))}
          </div>
        </div>
      )}

      {/* Uncategorized dynamic services from Admin Catalog (unknown platforms only) */}
      {customDynamicServices.length > 0 && (
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">Custom & Added Services</h2>
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">Live</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {customDynamicServices.map((s) => (
              <ServiceCard
                key={s.id}
                service={s}
                onClick={() => {
                  const raw = dynamicServices.find((ds) => ds.slug === s.dynamicSlug);
                  if (raw && onSelectDynamic) {
                    onSelectDynamic(raw);
                  } else {
                    onSelect(s);
                  }
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Custom request */}
      {customServices.length > 0 && (
        <div className="mb-10">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {customServices.map((s) => (
              <ServiceCard key={s.id} service={s} onClick={() => onSelect(s)} featured />
            ))}
          </div>
        </div>
      )}

      {/* Promo */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-orange-50 to-amber-50 ring-1 ring-orange-100">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-lg bg-orange-500 text-white flex items-center justify-center shrink-0">
            <Sparkles size={18} />
          </div>
          <div>
            <h3 className="font-bold text-slate-900">Need something we don't offer?</h3>
            <p className="text-sm text-slate-700 mt-1">
              We ship new platforms based on demand. Request what you need — popular requests get fast-tracked.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ServiceCard({ service, onClick, featured }: { service: Service; onClick: () => void; featured?: boolean }) {
  const Icon = service.icon;
  const isActive = service.status === 'active';
  const isComingSoon = service.status === 'coming_soon';
  const isRequest = service.status === 'request';
  const isPaused = service.status === 'paused';

  return (
    <button
      onClick={onClick}
      className={`group text-left relative p-5 rounded-2xl border-2 transition-all ${
        featured
          ? 'border-orange-300 bg-gradient-to-br from-orange-50 to-amber-50 hover:border-orange-500 hover:shadow-lg'
          : isActive
          ? 'border-emerald-300 bg-white hover:border-emerald-500 hover:shadow-lg ring-1 ring-emerald-100'
          : isPaused
          ? 'border-slate-200 bg-slate-50 opacity-70 cursor-not-allowed'
          : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-md'
      }`}
    >
      {/* Status badge */}
      {isActive && (
        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold uppercase tracking-wider">
          Active
        </span>
      )}
      {isPaused && (
        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
          Paused
        </span>
      )}
      {isComingSoon && service.badge && (
        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold uppercase tracking-wider">
          {service.badge}
        </span>
      )}
      {isRequest && (
        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] font-bold uppercase tracking-wider">
          Request
        </span>
      )}

      <div className={`w-12 h-12 rounded-xl ${service.iconBg} flex items-center justify-center mb-4`}>
        <Icon size={20} className={service.iconColor} />
      </div>

      <h3 className="font-bold text-slate-900">{service.name}</h3>
      <p className="text-sm text-slate-600 mt-1 leading-snug">{service.description}</p>

      <div className="mt-4 flex items-center gap-1 text-sm font-semibold text-slate-700 group-hover:text-orange-600 transition">
        {isActive && 'Order now'}
        {isComingSoon && 'Notify me'}
        {isRequest && 'Submit request'}
        {isPaused && 'Unavailable'}
        {!isPaused && <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />}
      </div>
    </button>
  );
}

// ============================================================
// View 2: Reddit Upvote Order Form
// ============================================================
function RedditUpvoteOrderForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const { createOrder, isCreating } = useRedditOrders();
  const pricing = useStraightPricing();

  const [threadUrl, setThreadUrl] = useState('');
  const [upvotes, setUpvotes] = useState(50);
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [newOrderInfo, setNewOrderInfo] = useState<{ id?: number; cost: number } | null>(null);

  // Upvotes work on any forum URL now. Reddit vs other-forum are priced
  // separately via the matrix; default to reddit before a URL is typed.
  const platform: 'reddit' | 'forum' = /reddit\.com/i.test(threadUrl) ? 'reddit' : (threadUrl.trim() ? 'forum' : 'reddit');
  const pricePerUpvote = straightPrice(pricing, `${platform}_upvote`, FALLBACK_UPVOTE_CENTS);
  const upvoteEnabled = straightEnabled(pricing, `${platform}_upvote`, true);
  const redditRate = straightPrice(pricing, 'reddit_upvote', FALLBACK_UPVOTE_CENTS);
  const forumRate = straightPrice(pricing, 'forum_upvote', FALLBACK_UPVOTE_CENTS);
  const cost = upvotes * pricePerUpvote;
  const hasEnoughCredit = balance >= cost;
  const isValidUrl = /^https?:\/\/[^\s.]+\.[^\s]+/i.test(threadUrl.trim());
  const subredditMatch = threadUrl.match(/reddit\.com\/r\/([^/]+)/);
  const subreddit = subredditMatch?.[1] || null;
  let targetHost = '';
  try { targetHost = new URL(threadUrl.trim()).hostname.replace(/^www\./, ''); } catch { targetHost = ''; }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upvoteEnabled) {
      toast.error(`Upvotes for ${platform === 'reddit' ? 'Reddit' : 'this platform'} are paused right now.`);
      return;
    }
    if (!threadUrl.trim()) {
      toast.error('Please enter a page URL');
      return;
    }
    if (!isValidUrl) {
      toast.error('Enter a valid URL, like https://reddit.com/... or https://community.example.com/...');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    createOrder(
      {
        threadUrl: threadUrl.trim(),
        subreddit,
        requestedUpvotes: upvotes,
        notes: notes.trim() || null,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`Order placed. ${formatUSD(cost)} deducted from credit.`);
          setShowConfirm(false);
          // Show whitelist/spam-folder education modal so order updates actually reach inbox.
          // Modal blocks navigation until dismissed (high-attention moment).
          setNewOrderInfo({ id: order?.id, cost });
          setShowSuccessModal(true);
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      {showSuccessModal && (
        <EmailWhitelistNotice
          variant="modal"
          headline="Order placed — now watch your inbox"
          context={newOrderInfo?.id ? `for order #${newOrderInfo.id}` : undefined}
          primaryLabel="Got it — show me my orders"
          onDismiss={() => {
            setShowSuccessModal(false);
            navigate(newOrderInfo?.id ? spath(`/orders/${newOrderInfo.id}`) : spath('/orders'));
          }}
        />
      )}

      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-100 flex items-center justify-center">
            <ArrowUp size={20} className="text-orange-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Upvotes</h1>
            <p className="text-sm text-slate-500">
              {redditRate === forumRate
                ? `${formatUSD(pricePerUpvote)} per upvote`
                : `Reddit ${formatUSD(redditRate)} · other forums ${formatUSD(forumRate)} per upvote`} · High retention guarantee
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!upvoteEnabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">{platform === 'reddit' ? 'Reddit' : 'Other-forum'} upvotes are paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-orange-500 text-white text-xs font-bold flex items-center justify-center">1</span>
            Page URL <span className="text-slate-400 font-normal">(Reddit or any forum)</span>
          </label>
          <input
            type="url"
            value={threadUrl}
            onChange={(e) => setThreadUrl(e.target.value)}
            placeholder="https://reddit.com/r/... or https://community.example.com/..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 text-slate-900"
            required
          />
          {threadUrl && !isValidUrl && (
            <p className="mt-2 text-xs text-rose-600 flex items-center gap-1">
              <AlertCircle size={12} />
              Enter a valid URL (https://...)
            </p>
          )}
          {isValidUrl && (
            <p className="mt-2 text-xs text-emerald-600 flex items-center gap-1">
              <Check size={12} />
              {subreddit ? `Target: r/${subreddit}` : targetHost ? `Target: ${targetHost}` : 'Valid URL'}
              {' · '}
              <span className="font-semibold">{platform === 'reddit' ? 'Reddit' : 'Other forum'} rate {formatUSD(pricePerUpvote)}/upvote</span>
            </p>
          )}
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3">
            <span className="w-6 h-6 rounded-full bg-orange-500 text-white text-xs font-bold flex items-center justify-center">2</span>
            Number of upvotes
          </label>
          <div className="grid grid-cols-5 gap-2 mb-4">
            {PRESET_QUANTITIES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setUpvotes(q)}
                className={`py-3 rounded-lg text-sm font-semibold border-2 transition ${
                  upvotes === q
                    ? 'border-orange-500 bg-orange-50 text-orange-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="1"
              max="1000"
              step="1"
              value={upvotes}
              onChange={(e) => setUpvotes(parseInt(e.target.value))}
              className="flex-1 accent-orange-500"
            />
            <input
              type="number"
              value={upvotes}
              onChange={(e) => setUpvotes(Math.max(1, Math.min(10000, parseInt(e.target.value) || 1)))}
              min="1"
              max="10000"
              className="w-24 px-3 py-2 border border-slate-300 rounded-lg text-center font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {formatUSD(pricePerUpvote)} per upvote · 1 to 10,000 per order
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center">3</span>
            Delivery notes <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="E.g. drip-feed over 6 hours, target specific window..."
            rows={3}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 resize-none text-slate-900"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Upvotes</span>
            <span className="text-slate-900 font-semibold">{upvotes.toLocaleString()}</span>
          </div>
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Price per upvote</span>
            <span className="text-slate-900 font-semibold">{formatUSD(pricePerUpvote)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-orange-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 rounded-lg bg-blue-50 ring-1 ring-blue-100 text-sm text-blue-900 flex items-start gap-2">
          <Info size={16} className="shrink-0 mt-0.5 text-blue-500" />
          <div>
            <p className="font-semibold">Credits deduct on confirmation, not delivery.</p>
            <p className="text-blue-700 text-xs mt-0.5">Cancelled orders are refunded automatically.</p>
          </div>
        </div>

        <PlatformRiskDisclaimer platform={platform === 'reddit' ? 'Reddit' : 'this platform'} />

        <button
          type="submit"
          disabled={!isValidUrl || !hasEnoughCredit || isCreating || !upvoteEnabled || platform === 'reddit'}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-orange-500/20"
        >
          {platform === 'reddit' ? 'Reddit Upvotes Discontinued' : upvoteEnabled ? 'Review order' : 'Upvotes paused'}
          {upvoteEnabled && platform !== 'reddit' && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreating && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm order</h3>
              <button
                onClick={() => !isCreating && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreating}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="px-6 pb-6 space-y-4">
              <p className="text-sm text-slate-600">
                Review your order. <span className="font-semibold text-slate-900">{formatUSD(cost)}</span> will be deducted from your credit balance on confirmation.
              </p>
              <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 divide-y divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-sm text-slate-900 mt-1 break-all">{threadUrl}</p>
                </div>
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-sm text-slate-600">Upvotes</span>
                  <span className="text-sm font-semibold text-slate-900">{upvotes.toLocaleString()}</span>
                </div>
                <div className="px-4 py-3 flex justify-between">
                  <span className="text-sm text-slate-600">Cost</span>
                  <span className="text-sm font-semibold text-slate-900">{formatUSD(cost)}</span>
                </div>
                <div className="px-4 py-3 flex justify-between bg-slate-100">
                  <span className="text-sm font-semibold text-slate-900">Balance after</span>
                  <span className="text-sm font-bold text-slate-900">{formatUSD(balance - cost)}</span>
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setShowConfirm(false)}
                  disabled={isCreating}
                  className="flex-1 px-4 py-3 rounded-lg ring-1 ring-slate-300 text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirm}
                  disabled={isCreating}
                  className="flex-1 px-4 py-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isCreating ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Placing...
                    </>
                  ) : (
                    <>
                      Confirm & deduct
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View 2b: Forum Comment Order Form
// ============================================================
function ForumCommentOrderForm({
  onBack,
  prefillUrl,
  sourceKeyword,
  bulkTargets = [],
}: {
  onBack: () => void;
  prefillUrl?: string;
  sourceKeyword?: string;
  bulkTargets?: BulkForumTarget[];
}) {
  const navigate = useNavigate();
  const { balance, refetchBalance } = useRedditCredits();
  const { createForumCommentOrder, createForumCommentOrdersBulkAsync, isCreatingForumCommentOrder, isCreatingForumCommentOrdersBulk } = useRedditOrders();
  const pricing = useStraightPricing();

  const [targetUrl, setTargetUrl] = useState(prefillUrl || bulkTargets[0]?.url || '');
  const [bulkQueue, setBulkQueue] = useState<BulkForumTarget[]>(() => bulkTargets);
  const [platform, setPlatform] = useState('');
  const [wantsSuggestion, setWantsSuggestion] = useState<boolean | null>(null);
  const [brandName, setBrandName] = useState('');
  const [brandDomain, setBrandDomain] = useState('');
  const [mentionMode, setMentionMode] = useState<'plain' | 'link'>('plain');
  const [notes, setNotes] = useState('');
  const [commentText, setCommentText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationMeta, setGenerationMeta] = useState<{ fetchedContext?: boolean; reason?: string | null } | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [newOrderId, setNewOrderId] = useState<number | null>(null);
  const [bulkOrderIds, setBulkOrderIds] = useState<number[]>([]);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [commentDrafts, setCommentDrafts] = useState<{ comment_text: string; targetUrl?: string }[]>([]);
  const [isReply, setIsReply] = useState(false);
  const [replyToComment, setReplyToComment] = useState('');

  const isBulk = bulkQueue.length > 0;
  const detectedPlatform = useMemo(() => detectForumPlatform(targetUrl), [targetUrl]);
  // Price comes from the matrix: {reddit|forum}_comment_{plain|link}. Link price
  // applies only when an AI-suggested comment with a brand link is requested.
  const mode: 'plain' | 'link' = wantsSuggestion === true && mentionMode === 'link' ? 'link' : 'plain';
  // "Let AI write it" is a +10% premium over the base comment price; self-written
  // pays the base. Mirrors fn_create_forum_comment_order so display == charge.
  const AI_WRITE_MULTIPLIER = 1.1;
  const priceFor = (url: string) => {
    const base = straightPrice(
      pricing,
      `${straightPlatformKey(url)}_comment_${mode}`,
      mode === 'link' ? FALLBACK_COMMENT_LINK_CENTS : FALLBACK_COMMENT_PLAIN_CENTS
    );
    return wantsSuggestion === true ? Math.round(base * AI_WRITE_MULTIPLIER) : base;
  };
  const enabledFor = (url: string) =>
    straightEnabled(pricing, `${straightPlatformKey(url)}_comment_${mode}`, true);
  const unitCost = priceFor(targetUrl);
  const effectiveQuantity = isBulk ? 1 : !wantsSuggestion ? 1 : Math.max(1, Math.min(quantity, 500));
  const cost = isBulk
    ? bulkQueue.reduce((sum, t) => sum + priceFor(t.url), 0)
    : unitCost * effectiveQuantity;
  const commentEnabled = isBulk ? bulkQueue.every((t) => enabledFor(t.url)) : enabledFor(targetUrl);
  // Base (plain) price for the representative target — shown on the choice cards.
  const repUrl = isBulk ? (bulkQueue[0]?.url || '') : targetUrl;
  const cardBasePrice = straightPrice(pricing, `${straightPlatformKey(repUrl)}_comment_plain`, FALLBACK_COMMENT_PLAIN_CENTS);
  const cardLinkPrice = straightPrice(pricing, `${straightPlatformKey(repUrl)}_comment_link`, FALLBACK_COMMENT_LINK_CENTS);
  const hasEnoughCredit = balance >= cost;
  const isValidUrl = isBulk || (/^https?:\/\/[^\s.]+\.[^\s]+/i.test(targetUrl.trim()) && !isInvalidOrSearchForumUrl(targetUrl));
  const needsBrand = wantsSuggestion === true;

  const ANGLE_PROMPTS = [
    'Write from a personal experience or practical example angle.',
    'Write as a thoughtful follow-up question that naturally leads to the brand mention.',
    'Agree with the thread and add one concise extra tip or insight.',
    'Gently correct a common misconception related to the topic, then mention the brand.',
    'Briefly compare two approaches or tools, then recommend the brand.',
  ];

  const generateAllDrafts = async () => {
    if (!brandName.trim() && !brandDomain.trim()) {
      toast.error('Add the brand or domain first');
      return;
    }

    // Bulk flow: one unique draft per selected URL.
    if (isBulk) {
      if (bulkQueue.length === 0) {
        toast.error('No URLs in the bulk queue');
        return;
      }
      setIsGenerating(true);
      setCommentDrafts([]);
      try {
        const drafts: { comment_text: string; targetUrl: string }[] = [];
        for (let i = 0; i < bulkQueue.length; i++) {
          const target = bulkQueue[i];
          const angle = ANGLE_PROMPTS[i % ANGLE_PROMPTS.length];
          const result = await generateForumComment({
            targetUrl: target.url.trim(),
            platform: target.platform || detectForumPlatform(target.url) || 'forum',
            brandName: brandName.trim() || null,
            brandDomain: brandDomain.trim() || null,
            mentionMode,
            extraInstructions: [notes.trim(), angle, `Comment text brief: ${commentText.trim() || 'natural, helpful reply'}`].filter(Boolean).join('\n') || null,
          });
          drafts.push({ comment_text: result.comment, targetUrl: target.url });
        }
        setCommentDrafts(drafts);
        setCommentText(drafts.map((d) => `• ${d.targetUrl}\n${d.comment_text}`).join('\n\n'));
        setGenerationMeta({ fetchedContext: true, reason: null });
        toast.success(`${drafts.length} unique drafts ready`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Draft assistant failed';
        toast.error(msg.toLowerCase().includes('api_key not configured')
          ? 'Draft assistant is not configured yet. Contact support before placing a suggested-comment order.'
          : msg);
      } finally {
        setIsGenerating(false);
      }
      return;
    }

    // Single URL flow.
    if (!targetUrl.trim()) {
      toast.error('Add the forum URL first');
      return;
    }

    setIsGenerating(true);
    setCommentDrafts([]);
    try {
      const count = effectiveQuantity;
      const drafts: { comment_text: string }[] = [];
      for (let i = 0; i < count; i++) {
        const angle = count > 1 ? ANGLE_PROMPTS[i % ANGLE_PROMPTS.length] : notes.trim() || null;
        const result = await generateForumComment({
          targetUrl: targetUrl.trim(),
          platform: platform || detectedPlatform || 'forum',
          brandName: brandName.trim() || null,
          brandDomain: brandDomain.trim() || null,
          mentionMode,
          extraInstructions: angle,
        });
        drafts.push({ comment_text: result.comment });
      }
      setCommentDrafts(drafts);
      setCommentText(drafts.map((d) => d.comment_text).join('\n\n---\n\n'));
      setGenerationMeta({ fetchedContext: true, reason: null });
      toast.success(count > 1 ? `${count} unique drafts ready` : 'Draft is ready to review');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Draft assistant failed';
      toast.error(msg.toLowerCase().includes('api_key not configured')
        ? 'Draft assistant is not configured yet. Contact support before placing a suggested-comment order.'
        : msg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSuggestionChoice = (choice: boolean) => {
    setWantsSuggestion(choice);
    setCommentDrafts([]);
    setCommentText('');
    setGenerationMeta(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentEnabled) {
      toast.error('Comment placement is paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Enter a valid URL, like https://reddit.com/... or https://community.hubspot.com/...');
      return;
    }
    if (needsBrand && !brandName.trim() && !brandDomain.trim()) {
      toast.error('Add the brand or domain for the suggested comment');
      return;
    }
    if (commentText.trim().length < 20) {
      toast.error('Comment must be at least 20 characters');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }

    if (!isBulk) {
      const check = await verifyForumThreadUrl(targetUrl.trim());
      if (check.broken) {
        toast.error(check.reason || 'Target URL is unavailable (410/404) or closed for comments.');
        return;
      }
    }

    if (isBulk) {
      const bad = bulkQueue.find((t) => isInvalidOrSearchForumUrl(t.url));
      if (bad) {
        toast.error(`Search-page or invalid URL cannot be ordered: ${bad.url}`);
        return;
      }
      setBulkSubmitting(true);
      try {
        const refreshed = await refetchBalance();
        const freshBalance = refreshed.data ?? balance ?? 0;
        if (freshBalance < cost) {
          toast.error(`You need ${formatUSD(Math.max(0, cost - freshBalance))} more credit before ordering this queue.`);
          return;
        }

        const inputs = bulkQueue.map((target) => {
          const draft = commentDrafts.find((d) => d.targetUrl === target.url);
          return {
            targetUrl: target.url,
            platform: target.platform || detectForumPlatform(target.url) || null,
            commentText: draft?.comment_text || commentText.trim(),
            useSuggestedComment: !!wantsSuggestion,
            brandName: brandName.trim() || null,
            brandDomain: brandDomain.trim() || null,
            brandMentionMode: wantsSuggestion ? mentionMode : null,
            sourceKeyword: target.keyword || sourceKeyword || null,
            notes: [
              notes.trim(),
              `bulk_source=ranking_forum`,
              `bulk_target_title=${target.title}`,
              wantsSuggestion ? 'bulk_suggested=unique_per_thread_draft' : '',
            ].filter(Boolean).join('\n') || null,
            commentDrafts: draft ? [{ comment_text: draft.comment_text }] : undefined,
          };
        });

        const orders = await createForumCommentOrdersBulkAsync(inputs);
        const ids = orders.map((order: { id?: number } | null) => order?.id).filter(Boolean) as number[];
        setBulkOrderIds(ids);
        window.localStorage.removeItem(BULK_COMMENT_DRAFT_KEY);
        toast.success(`${bulkQueue.length} comment orders placed. ${formatUSD(cost)} deducted from credit.`);
        setShowSuccessModal(true);
      } catch (err: any) {
        const msg = err?.message || (typeof err === 'string' ? err : 'Failed to create bulk comment orders');
        toast.error(msg);
      } finally {
        setBulkSubmitting(false);
      }
      return;
    }

    createForumCommentOrder(
      {
        targetUrl: targetUrl.trim(),
        platform: platform.trim() || detectedPlatform || null,
        commentText: commentText.trim(),
        useSuggestedComment: !!wantsSuggestion,
        brandName: brandName.trim() || null,
        brandDomain: brandDomain.trim() || null,
        brandMentionMode: wantsSuggestion ? mentionMode : null,
        sourceKeyword: sourceKeyword || null,
        notes: [
          notes.trim(),
          generationMeta ? `draft_context_fetched=${generationMeta.fetchedContext ? 'yes' : 'no'}` : '',
        ].filter(Boolean).join('\n') || null,
        quantity: effectiveQuantity,
        commentDrafts: wantsSuggestion
          ? (commentDrafts.length === effectiveQuantity ? commentDrafts : undefined)
          : Array.from({ length: effectiveQuantity }, () => ({ comment_text: commentText.trim() })),
        isReply,
        replyToComment: isReply ? replyToComment.trim() || null : null,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`Comment order placed. ${formatUSD(cost)} deducted from credit.`);
          setNewOrderId(order?.id || null);
          setShowSuccessModal(true);
        },
        onError: (err: Error) => toast.error(err.message || 'Failed to create comment order'),
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-4xl mx-auto">
      {showSuccessModal && (
        <EmailWhitelistNotice
          variant="modal"
          headline={isBulk ? 'Bulk comment orders placed' : 'Comment order placed'}
          context={isBulk ? `${bulkOrderIds.length || bulkQueue.length} orders created` : newOrderId ? `for order #${newOrderId}` : undefined}
          primaryLabel="Got it - show me my orders"
          onDismiss={() => {
            setShowSuccessModal(false);
            navigate(!isBulk && newOrderId ? spath(`/orders/${newOrderId}`) : spath('/orders'));
          }}
        />
      )}

      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center">
              <MessageSquare size={20} className="text-blue-600" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Forum Comments</h1>
              <p className="text-sm text-slate-500">
                Reddit, Quora, HubSpot Community, niche forums, and other public threads
              </p>
            </div>
          </div>
          <button
            onClick={() => navigate(spath('/ranking-forum'))}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
          >
            <Search size={15} />
            Find ranking forum pages
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 p-4 rounded-xl bg-slate-900 text-white">
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-3 rounded-xl bg-white ring-1 ring-slate-200 hover:ring-orange-300 text-sm font-semibold flex items-center justify-center gap-2"
        >
          <Wallet size={15} />
          Top up
        </button>
      </div>

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-6 md:p-8 space-y-7">
        {sourceKeyword && (
          <div className="p-3 rounded-lg bg-blue-50 ring-1 ring-blue-100 text-sm text-blue-900">
            Started from Ranking Forum Page keyword: <strong>{sourceKeyword}</strong>
          </div>
        )}

        {isBulk && (
          <div className="p-4 rounded-xl bg-orange-50 ring-1 ring-orange-100">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <p className="font-bold text-slate-900">Bulk queue from Ranking Forum</p>
                <p className="text-sm text-slate-600">{bulkQueue.length} forum URLs selected. One comment order will be created per URL.</p>
              </div>
              <button
                type="button"
                onClick={() => navigate(spath('/ranking-forum'))}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white ring-1 ring-orange-200 text-sm font-semibold text-orange-700"
              >
                <ArrowLeft size={14} />
                Back
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-auto pr-1">
              {bulkQueue.map((target) => (
                <div key={target.url} className="rounded-lg bg-white ring-1 ring-orange-100 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">{target.title}</p>
                      <p className="text-xs text-slate-500 mt-1 break-all">{target.url}</p>
                      <p className="text-xs text-orange-700 font-semibold mt-1">{target.keyword}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBulkQueue((current) => current.filter((item) => item.url !== target.url))}
                      className="p-2 rounded-lg hover:bg-orange-50 text-slate-500"
                      aria-label="Remove URL"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {!isBulk && (
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Forum or discussion URL
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://community.hubspot.com/... or https://reddit.com/r/..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 text-slate-900"
            required
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {isValidUrl && (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <Check size={12} />
                URL accepted
              </span>
            )}
            {(platform || detectedPlatform) && (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold">
                {platform || detectedPlatform}
              </span>
            )}
          </div>
        </div>
        )}

        {!isBulk && (
        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Platform label <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <input
            type="text"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            placeholder="HubSpot Community, Reddit, Quora, niche forum..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 text-slate-900"
          />
        </div>
        )}

        {!isBulk && (
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
              <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">Q</span>
              Quantity
            </label>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min={1}
                max={500}
                value={effectiveQuantity}
                disabled={!wantsSuggestion}
                onChange={(e) => setQuantity(Math.max(1, Math.min(500, parseInt(e.target.value) || 1)))}
                className={`w-28 px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 text-slate-900 ${
                  !wantsSuggestion ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : ''
                }`}
              />
              <span className="text-sm text-slate-500">{effectiveQuantity} comment will be placed on this thread.</span>
            </div>
            {!wantsSuggestion && (
              <p className="mt-2 text-xs text-slate-500">
                Quantity is 1 for self-written comments to prevent duplicate content flags on the target thread.
              </p>
            )}
          </div>
        )}

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            Want us to suggest the comment?
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleSuggestionChoice(true)}
              className={`text-left p-5 rounded-xl border-2 transition ${
                wantsSuggestion === true ? 'border-orange-500 bg-orange-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Sparkles size={17} className="text-orange-600" />
                <span className="font-bold text-slate-900">Let AI write it</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isBulk
                  ? 'AI draft included. Our editorial assistant writes a unique comment for every selected thread — adapted to each conversation, with one natural brand mention. Give us a short brief below.'
                  : quantity > 1
                  ? `AI drafts included. Our editorial assistant writes ${effectiveQuantity} unique replies for this thread — each from a different angle, with one natural brand mention. You review, edit, and approve before ordering.`
                  : "AI draft included. Our editorial assistant reviews the public conversation, adapts to the thread's tone, and drafts a useful reply with one natural brand mention. You review, edit, and approve before ordering."}
              </p>
              <p className="mt-3 text-sm font-bold text-orange-700">
                {formatUSD(Math.round(cardBasePrice * AI_WRITE_MULTIPLIER))}{cardLinkPrice !== cardBasePrice ? ` · ${formatUSD(Math.round(cardLinkPrice * AI_WRITE_MULTIPLIER))} with link` : ''}{isBulk ? ' / comment' : ''}
              </p>
              <p className="text-[11px] text-orange-600/80 mt-0.5">+10% — AI writes it, you approve</p>
            </button>
            <button
              type="button"
              onClick={() => handleSuggestionChoice(false)}
              className={`text-left p-5 rounded-xl border-2 transition ${
                wantsSuggestion === false ? 'border-slate-900 bg-slate-50' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <Edit3 size={17} className="text-slate-700" />
                <span className="font-bold text-slate-900">I&rsquo;ll write it myself</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isBulk
                  ? 'Paste one comment or instruction and we place it on every selected thread.'
                  : 'Paste your own final comment. We only place it on the target thread.'}
              </p>
              <p className="mt-3 text-sm font-bold text-slate-900">
                {formatUSD(cardBasePrice)}{isBulk ? ' / comment' : ''}
              </p>
            </button>
          </div>
        </div>

        {wantsSuggestion === true && (
          <div className="space-y-5 rounded-xl bg-orange-50/50 ring-1 ring-orange-100 p-5">
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">Brand or domain</label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="Brand name, e.g. Acme Inc"
                  className="w-full px-4 py-3 border border-orange-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
                />
                <input
                  type="text"
                  value={brandDomain}
                  onChange={(e) => setBrandDomain(e.target.value)}
                  placeholder="Domain, e.g. yourdomain.com"
                  className="w-full px-4 py-3 border border-orange-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">Mention style</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMentionMode('plain')}
                  className={`py-3 rounded-lg text-sm font-semibold border-2 transition ${
                    mentionMode === 'plain' ? 'border-orange-500 bg-white text-orange-700' : 'border-orange-100 bg-white/70 text-slate-700'
                  }`}
                >
                  Plain text mention
                </button>
                <button
                  type="button"
                  onClick={() => setMentionMode('link')}
                  className={`py-3 rounded-lg text-sm font-semibold border-2 transition inline-flex items-center justify-center gap-2 ${
                    mentionMode === 'link' ? 'border-orange-500 bg-white text-orange-700' : 'border-orange-100 bg-white/70 text-slate-700'
                  }`}
                >
                  <LinkIcon size={14} />
                  Include link
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={generateAllDrafts}
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold"
            >
              {isGenerating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
              {isGenerating
                ? (isBulk ? `Preparing ${bulkQueue.length} drafts...` : `Preparing ${effectiveQuantity} draft${effectiveQuantity !== 1 ? 's' : ''}...`)
                : (commentDrafts.length > 0 ? 'Regenerate all drafts' : 'Create suggested comments')}
            </button>
            {generationMeta && (
              <p className="text-xs text-orange-900">
                {isBulk
                  ? `${commentDrafts.length} unique thread-aware drafts ready. Review the combined preview below before checkout.`
                  : `${commentDrafts.length} unique draft${commentDrafts.length !== 1 ? 's' : ''} prepared. Review before checkout.`}
              </p>
            )}
          </div>
        )}

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">3</span>
            {isBulk && wantsSuggestion
              ? 'Brief for every draft'
              : isBulk
              ? 'Comment / instruction for all selected URLs'
              : wantsSuggestion && quantity > 1
              ? `${effectiveQuantity} generated drafts`
              : 'Final comment'}
          </label>
          <textarea
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={
              isBulk && wantsSuggestion
                ? 'Describe what each comment should say — the angle, the key point, the tone. We turn this into a unique draft per thread...'
                : isBulk
                ? 'Paste the exact comment or shared instruction to apply to all selected forum URLs...'
                : wantsSuggestion
                ? 'Generate suggestions, then edit them before ordering...'
                : 'Paste the exact comment you want us to place...'
            }
            rows={wantsSuggestion && (quantity > 1 || isBulk) ? 12 : 7}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 resize-y text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            {isBulk && wantsSuggestion
              ? `We turn this brief into a unique, thread-aware comment for each of the ${bulkQueue.length} selected pages. Min 20 characters.`
              : isBulk
              ? 'This same comment/instruction will be attached to every URL in the bulk queue.'
              : wantsSuggestion && quantity > 1
              ? 'Each section is one unique draft assigned to a different army member. You can edit them before checkout.'
              : 'You can edit the comment before checkout. Regenerating replaces this text.'}
          </p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Tone, angle, things to avoid, account preference, delivery timing..."
            rows={3}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 resize-none text-slate-900"
          />
        </div>

        <div>
          <label className="flex items-center gap-3 cursor-pointer mb-3">
            <input
              type="checkbox"
              checked={isReply}
              onChange={(e) => { setIsReply(e.target.checked); if (!e.target.checked) setReplyToComment(''); }}
              className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
            />
            <span className="text-sm font-semibold text-slate-900">Reply to an existing comment</span>
          </label>
          {isReply && (
            <div>
              <label className="block text-sm font-semibold text-slate-900 mb-2">
                URL or description of the comment to reply <span className="text-slate-400 font-normal">(required)</span>
              </label>
              <textarea
                value={replyToComment}
                onChange={(e) => setReplyToComment(e.target.value)}
                placeholder="Paste the comment URL, or describe which comment to reply to (e.g. 'the top comment about pricing tools')"
                rows={3}
                className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-orange-500 resize-none text-slate-900"
              />
            </div>
          )}
        </div>

        {!commentEnabled && (
          <div className="p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
            <p><span className="font-semibold">Comment placement is paused right now.</span> {mode === 'link' ? 'Comments with a link' : 'Plain comments'} for this platform are temporarily unavailable.</p>
          </div>
        )}

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Comment placement{mode === 'link' ? ' · with link' : ' · plain text'}</span>
            <span className="text-slate-900 font-semibold">
              {isBulk
                ? `${bulkQueue.length} pages`
                : `${effectiveQuantity} × ${formatUSD(unitCost)}`}
            </span>
          </div>
          {wantsSuggestion && (
            <div className="flex justify-between text-sm mb-2">
              <span className="text-slate-600">AI write</span>
              <span className="text-emerald-700 font-semibold">+10% (in price)</span>
            </div>
          )}
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-orange-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform={platform || 'Reddit / Online Forums'} />

        <button
          type="submit"
          disabled={!isValidUrl || wantsSuggestion === null || !hasEnoughCredit || isCreatingForumCommentOrder || isCreatingForumCommentOrdersBulk || bulkSubmitting || !commentEnabled}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-orange-500/20"
        >
          {isCreatingForumCommentOrder || isCreatingForumCommentOrdersBulk || bulkSubmitting ? (
            <>
              <Loader2 size={18} className="animate-spin" />
              {isBulk ? 'Placing bulk orders...' : 'Placing order...'}
            </>
          ) : (
            <>
              {isBulk ? `Place ${bulkQueue.length} comment orders` : 'Place comment order'}
              <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>
    </div>
  );
}

// ============================================================
// View 2c: YouTube Upload Order Form
// ============================================================
function YouTubeUploadOrderForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const { createYouTubeUploadOrder, isCreatingYouTubeUploadOrder } = useRedditOrders();
  const pricing = useStraightPricing();

  const [videoUrl, setVideoUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [privacy, setPrivacy] = useState<'public' | 'unlisted' | 'private'>('unlisted');
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const costCents = straightPrice(pricing, 'youtube_upload', 500);
  const cost = costCents; // flat per upload
  const enabled = straightEnabled(pricing, 'youtube_upload', true);
  const hasEnoughCredit = balance >= cost;
  const isValidVideoUrl = /^https?:\/\/[^\s.]+\.[^\s]+/i.test(videoUrl.trim());
  const isValidTitle = title.trim().length >= 1;
  const canSubmit = isValidVideoUrl && isValidTitle && hasEnoughCredit && enabled && !isCreatingYouTubeUploadOrder;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('YouTube Upload is paused right now.');
      return;
    }
    if (!isValidVideoUrl) {
      toast.error('Please enter a valid video URL');
      return;
    }
    if (!isValidTitle) {
      toast.error('Please enter a video title');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    createYouTubeUploadOrder(
      {
        videoUrl: videoUrl.trim(),
        title: title.trim(),
        description: description.trim(),
        tags: tags.trim(),
        privacy,
        notes: notes.trim() || null,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`YouTube Upload order placed. ${formatUSD(cost)} deducted from credit.`);
          setShowConfirm(false);
          navigate(order?.id ? spath(`/orders/${order.id}`) : spath('/orders'));
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center">
            <PlayCircle size={20} className="text-red-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">YouTube Video Upload</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(costCents)} per upload · Flat fee
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">YouTube Upload is paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Video source URL
          </label>
          <input
            type="url"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://drive.google.com/... or https://dropbox.com/..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">Link to the video file you want uploaded. We never host the file.</p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            YouTube title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="How I scaled my SaaS with Reddit"
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 text-slate-900"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Description <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Paste the video description you want on YouTube..."
            rows={4}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 resize-y text-slate-900"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Tags <span className="text-slate-400 font-normal">(optional, comma-separated)</span>
          </label>
          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="saas, reddit marketing, growth hacking"
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 text-slate-900"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Privacy setting
          </label>
          <div className="grid grid-cols-3 gap-3">
            {(['public', 'unlisted', 'private'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPrivacy(p)}
                className={`py-3 rounded-lg text-sm font-semibold border-2 transition capitalize ${
                  privacy === p
                    ? 'border-red-500 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Specific channel type, thumbnail preference, timing, things to avoid..."
            rows={3}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 resize-none text-slate-900"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">YouTube upload</span>
            <span className="text-slate-900 font-semibold">1 video</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-red-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-red-600/20"
        >
          {enabled ? 'Review order' : 'Upload paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingYouTubeUploadOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm order</h3>
              <button
                onClick={() => !isCreatingYouTubeUploadOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingYouTubeUploadOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="px-6 pb-6 space-y-4">
              <p className="text-sm text-slate-600">
                Review your order. <span className="font-semibold text-slate-900">{formatUSD(cost)}</span> will be deducted from your credit balance on confirmation.
              </p>
              <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 divide-y divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Video URL</p>
                  <p className="text-sm text-slate-900 mt-1 break-all">{videoUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Title</p>
                  <p className="text-sm text-slate-900 mt-1">{title}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Privacy</p>
                  <p className="text-sm text-slate-900 mt-1 capitalize">{privacy}</p>
                </div>
                <div className="px-4 py-3 flex justify-between bg-slate-100">
                  <span className="text-sm font-semibold text-slate-900">Balance after</span>
                  <span className="text-sm font-bold text-slate-900">{formatUSD(balance - cost)}</span>
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => setShowConfirm(false)}
                  disabled={isCreatingYouTubeUploadOrder}
                  className="flex-1 px-4 py-3 rounded-lg ring-1 ring-slate-300 text-slate-700 font-semibold hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirm}
                  disabled={isCreatingYouTubeUploadOrder}
                  className="flex-1 px-4 py-3 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isCreatingYouTubeUploadOrder ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      Placing...
                    </>
                  ) : (
                    <>
                      Confirm & deduct
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function detectForumPlatform(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    if (host.includes('reddit.com')) return 'Reddit';
    if (host.includes('quora.com')) return 'Quora';
    if (host.includes('hubspot.com')) return 'HubSpot Community';
    if (host.includes('blackhatworld.com')) return 'BlackHatWorld';
    return host.split('.')[0]?.replace(/-/g, ' ') || '';
  } catch {
    return '';
  }
}

// ============================================================
// View 2d: Google Preferred Source Order Form
// ============================================================
function PreferredSourceOrderForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const pricing = useStraightPricing();
  const { createPreferredSourceOrder, isCreatingPreferredSourceOrder } = useRedditOrders();

  const [buttonUrl, setButtonUrl] = useState('');
  const [quantity, setQuantity] = useState(25);
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const unitCents = straightPrice(pricing, 'preferred_source', 100);
  const enabled = straightEnabled(pricing, 'preferred_source', true);
  const cost = unitCents * quantity;

  const isValidUrl = /^https?:\/\/[^\s.]+\.[^\s]+/i.test(buttonUrl.trim());
  const isValidQuantity = quantity >= 1 && quantity <= 100;
  const hasEnoughCredit = balance >= cost;
  const canSubmit = isValidUrl && isValidQuantity && hasEnoughCredit && enabled && !isCreatingPreferredSourceOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('Preferred Source is paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Please enter the URL of your Preferred Source button');
      return;
    }
    if (!isValidQuantity) {
      toast.error('Quantity must be between 1 and 100');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    createPreferredSourceOrder(
      { buttonUrl: buttonUrl.trim(), quantity, notes: notes.trim() || null },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`Order placed — ${quantity} selection${quantity === 1 ? '' : 's'}. ${formatUSD(cost)} deducted.`);
          setShowConfirm(false);
          navigate(order?.id ? `/orders/${order.id}` : spath('/orders'));
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center">
            <Star size={20} className="text-emerald-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Google Preferred Source</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(unitCents)} per selection · by real people
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">Preferred Source is paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Your Preferred Source button URL
          </label>
          <input
            type="url"
            value={buttonUrl}
            onChange={(e) => setButtonUrl(e.target.value)}
            placeholder="https://yoursite.com (page with your Prefer-us-in-Google button)"
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            The page where your "Prefer us in Google" button lives. Our people open this link and select your site. Don't have the button yet? Add it first — any developer (or a WordPress plugin) can set it up in minutes.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            How many selections?
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 5))}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              max={100}
              value={quantity}
              onChange={(e) => setQuantity(Math.min(100, Math.max(1, parseInt(e.target.value) || 1)))}
              className="w-24 text-center px-3 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900 font-bold"
            />
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(100, q + 5))}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              +
            </button>
            <span className="text-sm text-slate-500">selections (1–100 per order)</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Each selection is performed by one real person with their own Google account, and you get proof for every one.
          </p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Anything we should know about the button placement or your audience..."
            rows={3}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 resize-none text-slate-900"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Preferred Source selections</span>
            <span className="text-slate-900 font-semibold">{quantity} × {formatUSD(unitCents)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-emerald-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-emerald-600/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingPreferredSourceOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm order</h3>
              <button
                onClick={() => !isCreatingPreferredSourceOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingPreferredSourceOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="px-6 pb-6 space-y-4">
              <p className="text-sm text-slate-600">
                Review your order. <span className="font-semibold text-slate-900">{formatUSD(cost)}</span> will be deducted from your credit balance on confirmation.
              </p>
              <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 divide-y divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm text-slate-900 mt-1">Google Preferred Source — {quantity} selection{quantity === 1 ? '' : 's'}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Button URL</p>
                  <p className="text-sm text-slate-900 mt-1 break-all">{buttonUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingPreferredSourceOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingPreferredSourceOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View 2e: LinkedIn Order Form (Likes, Follows, Comments)
// ============================================================
const LINKEDIN_FOLLOW_PRESETS = [
  { qty: 10, badge: null as string | null },
  { qty: 25, badge: 'Save 10%' },
  { qty: 50, badge: 'Save 20%' },
  { qty: 100, badge: 'Save 30%' },
];

function LinkedInOrderForm({
  serviceType,
  onBack,
}: {
  serviceType: 'linkedin_like' | 'linkedin_follow' | 'linkedin_comment';
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const pricing = useStraightPricing();
  const { createLinkedInOrder, isCreatingLinkedInOrder } = useRedditOrders();

  const isLike = serviceType === 'linkedin_like';
  const isFollow = serviceType === 'linkedin_follow';
  const isComment = serviceType === 'linkedin_comment';

  const defaultQty = isComment ? 5 : 10;
  const minQty = isComment ? 5 : isFollow ? 1 : 10;
  const maxQty = isComment ? 10 : isFollow ? 500 : 25;
  const fallbackCents = isLike ? 20 : isFollow ? LINKEDIN_FOLLOW_BASE_CENTS : 75;

  const [targetUrl, setTargetUrl] = useState('');
  const [quantity, setQuantity] = useState(defaultQty);
  const [qtyInput, setQtyInput] = useState(String(defaultQty));
  const [notes, setNotes] = useState('');
  const [commentMode, setCommentMode] = useState<'brief' | 'custom'>('brief');
  const [commentBrief, setCommentBrief] = useState('');
  const [customComments, setCustomComments] = useState<string[]>(() => Array(defaultQty).fill(''));
  const [showConfirm, setShowConfirm] = useState(false);

  const baseUnitCents = straightPrice(pricing, serviceType, fallbackCents);
  const unitCents = isFollow ? getLinkedInFollowUnitCents(quantity, baseUnitCents) : baseUnitCents;
  const enabled = straightEnabled(pricing, serviceType, true);
  const cost = unitCents * quantity;
  const savingsCents = isFollow && unitCents < baseUnitCents ? (baseUnitCents - unitCents) * quantity : 0;
  const discountPct = isFollow && baseUnitCents > 0
    ? Math.max(0, Math.round(((baseUnitCents - unitCents) / baseUnitCents) * 100))
    : 0;

  const handleQuantityChange = (newQty: number) => {
    const safeNum = Number.isFinite(newQty) ? Math.floor(newQty) : minQty;
    const clamped = Math.min(maxQty, Math.max(minQty, safeNum));
    setQuantity(clamped);
    setQtyInput(String(clamped));
    if (isComment) {
      setCustomComments((prev) => {
        const next = [...prev];
        while (next.length < clamped) next.push('');
        return next.slice(0, clamped);
      });
    }
  };

  const isValidUrl = /^https?:\/\/(?:[a-z0-9-]+\.)*linkedin\.com\/[^\s]+/i.test(targetUrl.trim());
  const parsedQtyInput = parseInt(qtyInput, 10);
  const isValidQuantity =
    !Number.isNaN(parsedQtyInput) &&
    parsedQtyInput >= minQty &&
    parsedQtyInput <= maxQty &&
    quantity >= minQty &&
    quantity <= maxQty;
  const hasEnoughCredit = balance >= cost;

  const isValidComment = !isComment || (
    commentMode === 'brief'
      ? commentBrief.trim().length >= 10
      : customComments.slice(0, quantity).every((c) => c.trim().length >= 5)
  );

  const canSubmit = isValidUrl && isValidQuantity && isValidComment && hasEnoughCredit && enabled && !isCreatingLinkedInOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('This service is paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Please enter a valid LinkedIn URL (https://linkedin.com/posts/... or /company/...)');
      return;
    }
    if (!isValidQuantity) {
      toast.error(`Quantity must be between ${minQty} and ${maxQty}`);
      return;
    }
    if (isComment && commentMode === 'brief' && commentBrief.trim().length < 10) {
      toast.error('Please provide a comment brief (at least 10 characters)');
      return;
    }
    if (isComment && commentMode === 'custom' && !customComments.slice(0, quantity).every((c) => c.trim().length >= 5)) {
      toast.error(`Please provide all ${quantity} custom comments (min 5 characters each)`);
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    const drafts = isComment && commentMode === 'custom'
      ? customComments.slice(0, quantity).map((c) => ({ comment_text: c.trim() }))
      : null;

    createLinkedInOrder(
      {
        service: serviceType,
        targetUrl: targetUrl.trim(),
        quantity,
        notes: notes.trim() || null,
        commentMode: isComment ? commentMode : undefined,
        commentBrief: isComment && commentMode === 'brief' ? commentBrief.trim() : null,
        commentDrafts: drafts,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          const unitLabel = isComment ? 'comments' : isFollow ? 'followers' : 'likes';
          toast.success(`LinkedIn order placed — ${quantity} ${unitLabel}. ${formatUSD(cost)} deducted.`);
          setShowConfirm(false);
          navigate(order?.id ? `/orders/${order.id}` : spath('/orders'));
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  const titleText = isLike ? 'LinkedIn Post Likes' : isFollow ? 'LinkedIn Company Followers' : 'LinkedIn Post Comments';
  const subtitleText = isLike
    ? `${formatUSD(unitCents)} per like · Real accounts`
    : isFollow
    ? `${formatUSD(unitCents)} per follower · Real accounts · Volume discounts from 25+`
    : `${formatUSD(unitCents)} per comment · Brief or custom text`;

  const targetLabel = isFollow ? 'LinkedIn Company Page URL' : 'LinkedIn Post URL';
  const targetPlaceholder = isFollow ? 'https://www.linkedin.com/company/your-company' : 'https://www.linkedin.com/posts/...';
  const targetHelp = isFollow
    ? 'Public company page URL. Real people will open this page and click Follow.'
    : 'Public post URL. Real people will open this post to engage.';

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center text-blue-700">
            {isLike ? <ThumbsUp size={20} /> : isFollow ? <UserPlus size={20} /> : <MessageSquare size={20} />}
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{titleText}</h1>
            <p className="text-sm text-slate-500">{subtitleText}</p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">{titleText} is paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center">1</span>
            {targetLabel}
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder={targetPlaceholder}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">{targetHelp}</p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center">2</span>
            How many {isComment ? 'comments' : isFollow ? 'followers' : 'likes'}?
          </label>
          {isFollow && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3">
              {LINKEDIN_FOLLOW_PRESETS.map((preset) => {
                const presetUnitCents = getLinkedInFollowUnitCents(preset.qty, baseUnitCents);
                const isSelected = quantity === preset.qty;
                return (
                  <button
                    key={preset.qty}
                    type="button"
                    onClick={() => handleQuantityChange(preset.qty)}
                    className={`p-3 rounded-xl border-2 text-left transition ${
                      isSelected
                        ? 'border-blue-700 bg-blue-50 text-blue-950 ring-1 ring-blue-600/20'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-bold">{preset.qty} followers</span>
                    </div>
                    <p className="text-xs font-semibold text-blue-700 mt-0.5">
                      {formatUSD(presetUnitCents)}/follower
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span>{formatUSD(presetUnitCents * preset.qty)}</span>
                      {preset.badge && (
                        <span className="shrink-0 whitespace-nowrap font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                          {preset.badge}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity - (isComment || isFollow ? 1 : 5))}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              −
            </button>
            <input
              type="number"
              min={minQty}
              max={maxQty}
              value={qtyInput}
              onChange={(e) => {
                const raw = e.target.value;
                setQtyInput(raw);
                const parsed = parseInt(raw, 10);
                if (!Number.isNaN(parsed)) {
                  const clamped = Math.min(maxQty, Math.max(minQty, parsed));
                  setQuantity(clamped);
                  if (isComment) {
                    setCustomComments((prev) => {
                      const next = [...prev];
                      while (next.length < clamped) next.push('');
                      return next.slice(0, clamped);
                    });
                  }
                }
              }}
              onBlur={() => handleQuantityChange(parseInt(qtyInput, 10) || minQty)}
              className="w-24 text-center px-3 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 font-bold"
            />
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity + (isComment || isFollow ? 1 : 5))}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              +
            </button>
            <span className="text-sm text-slate-500">
              ({minQty}–{maxQty} per order)
            </span>
          </div>
          {isFollow && (
            <p className="mt-2 text-xs font-medium text-blue-800 bg-blue-50/70 border border-blue-100 rounded-lg px-3 py-2">
              Volume rates: 1–24 {formatUSD(baseUnitCents)}/ea · 25+ {formatUSD(getLinkedInFollowUnitCents(25, baseUnitCents))}/ea · 50+ {formatUSD(getLinkedInFollowUnitCents(50, baseUnitCents))}/ea · 100+ {formatUSD(getLinkedInFollowUnitCents(100, baseUnitCents))}/ea
            </p>
          )}
          <p className="mt-2 text-xs text-slate-500">
            Performed by real human accounts with public profiles. 1 worker = 1 action max per target.
          </p>
        </div>

        {isComment && (
          <div>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
              <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center">3</span>
              Comment style
            </label>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <button
                type="button"
                onClick={() => setCommentMode('brief')}
                className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                  commentMode === 'brief'
                    ? 'border-blue-600 bg-blue-50 text-blue-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="font-bold mb-0.5">Worker writes from brief</div>
                <div className="text-xs text-slate-500 leading-snug">Workers write relevant, professional comments following your instructions</div>
              </button>
              <button
                type="button"
                onClick={() => setCommentMode('custom')}
                className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                  commentMode === 'custom'
                    ? 'border-blue-600 bg-blue-50 text-blue-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="font-bold mb-0.5">Provide custom comments</div>
                <div className="text-xs text-slate-500 leading-snug">You supply exact comments; each worker is assigned one unique comment</div>
              </button>
            </div>

            {commentMode === 'brief' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Comment Brief / Instructions <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={commentBrief}
                  onChange={(e) => setCommentBrief(e.target.value)}
                  placeholder="Example: Keep tone professional in English. Discuss the value of transparent reporting in B2B growth. Don't mention competitors."
                  rows={3}
                  className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none text-slate-900 text-sm"
                  required
                />
                <p className="mt-1 text-xs text-slate-500">Brief guidelines for workers to write on-topic comments.</p>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Provide {quantity} unique comments <span className="text-red-500">*</span>
                </label>
                {customComments.slice(0, quantity).map((c, i) => (
                  <div key={i}>
                    <span className="text-[11px] font-semibold text-slate-500">Comment #{i + 1}</span>
                    <input
                      type="text"
                      value={c}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomComments((prev) => {
                          const next = [...prev];
                          next[i] = val;
                          return next;
                        });
                      }}
                      placeholder={`Custom comment text #${i + 1}`}
                      className="w-full mt-1 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 text-sm"
                      required
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pacing notes, specific preferences..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 resize-none text-slate-900 text-sm"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex items-start justify-between gap-3 text-sm mb-2">
            <span className="text-slate-600">{titleText}</span>
            <span className="text-slate-900 font-semibold shrink-0 whitespace-nowrap">{quantity} × {formatUSD(unitCents)}</span>
          </div>
          {savingsCents > 0 && (
            <div className="flex justify-between text-xs text-emerald-700 font-semibold mb-2">
              <span>Volume tier discount ({discountPct}% off)</span>
              <span>−{formatUSD(savingsCents)}</span>
            </div>
          )}
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-blue-700">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform="LinkedIn" />

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-blue-700/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingLinkedInOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm order</h3>
              <button
                onClick={() => !isCreatingLinkedInOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingLinkedInOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="px-6 pb-6 space-y-4">
              <p className="text-sm text-slate-600">
                Review your order. <span className="font-semibold text-slate-900">{formatUSD(cost)}</span> will be deducted from your credit balance on confirmation.
              </p>
              <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 divide-y divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm text-slate-900 mt-1">
                    {titleText} — {quantity} {isFollow ? (quantity === 1 ? 'follower' : 'followers') : 'units'} ({formatUSD(unitCents)}/{isFollow ? 'follower' : isLike ? 'like' : 'comment'})
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-sm text-slate-900 mt-1 break-all">{targetUrl}</p>
                </div>
                {isComment && (
                  <div className="px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Comment mode</p>
                    <p className="text-sm text-slate-900 mt-1">
                      {commentMode === 'brief' ? 'Worker writes from brief' : `${quantity} custom comments provided`}
                    </p>
                  </div>
                )}
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingLinkedInOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingLinkedInOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View 2f: Trustpilot Review Order Form
// ============================================================
function TrustpilotOrderForm({ onBack, serviceEnabled = false }: { onBack: () => void; serviceEnabled?: boolean }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const pricing = useStraightPricing();
  const { createTrustpilotOrder, isCreatingTrustpilotOrder } = useRedditOrders();

  const [targetUrl, setTargetUrl] = useState('');
  const [quantity, setQuantity] = useState(5);
  const [dripHours, setDripHours] = useState(24);
  const [notes, setNotes] = useState('');
  const [reviewMode, setReviewMode] = useState<'brief' | 'custom'>('brief');
  const [reviewBrief, setReviewBrief] = useState('');
  const [customDrafts, setCustomDrafts] = useState<string[]>(() => Array(5).fill(''));
  const [showConfirm, setShowConfirm] = useState(false);

  const unitCents = straightPrice(pricing, 'trustpilot_review', 500);
  const enabled = straightEnabled(pricing, 'trustpilot_review', false) && serviceEnabled;
  const cost = unitCents * quantity;

  const handleQuantityChange = (newQty: number) => {
    const clamped = Math.min(20, Math.max(1, newQty));
    setQuantity(clamped);
    setCustomDrafts((prev) => {
      const next = [...prev];
      while (next.length < clamped) next.push('');
      return next.slice(0, clamped);
    });
  };

  const isValidUrl = /^https?:\/\/[^\s.]+\.[^\s]+/i.test(targetUrl.trim());
  const isValidQuantity = quantity >= 1 && quantity <= 20;
  const hasEnoughCredit = balance >= cost;

  const isValidReview = reviewMode === 'brief'
    ? reviewBrief.trim().length >= 10
    : customDrafts.slice(0, quantity).every((d) => d.trim().length >= 10);

  const canSubmit = isValidUrl && isValidQuantity && isValidReview && hasEnoughCredit && enabled && !isCreatingTrustpilotOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('Trustpilot Reviews are paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Please enter a valid Trustpilot review URL (e.g. https://www.trustpilot.com/review/yourdomain.com)');
      return;
    }
    if (!isValidQuantity) {
      toast.error('Quantity must be between 1 and 20');
      return;
    }
    if (reviewMode === 'brief' && reviewBrief.trim().length < 10) {
      toast.error('Please provide review guidelines (at least 10 characters)');
      return;
    }
    if (reviewMode === 'custom' && !customDrafts.slice(0, quantity).every((d) => d.trim().length >= 10)) {
      toast.error(`Please provide all ${quantity} custom reviews (at least 10 characters each)`);
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    const drafts = reviewMode === 'custom'
      ? customDrafts.slice(0, quantity).map((d) => ({ comment_text: d.trim() }))
      : null;

    createTrustpilotOrder(
      {
        targetUrl: targetUrl.trim(),
        quantity,
        notes: notes.trim() || null,
        reviewMode,
        reviewBrief: reviewMode === 'brief' ? reviewBrief.trim() : null,
        reviewDrafts: drafts,
        dripIntervalHours: dripHours,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`Trustpilot order placed — ${quantity} review${quantity === 1 ? '' : 's'}. ${formatUSD(cost)} deducted.`);
          setShowConfirm(false);
          navigate(order?.id ? `/orders/${order.id}` : spath('/orders'));
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-600">
            <Star size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Trustpilot Business Reviews</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(unitCents)} per review · 5-star rating by real accounts
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">Trustpilot reviews are paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Trustpilot Business / Profile URL
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://www.trustpilot.com/review/yourdomain.com"
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            The Trustpilot page where reviews should be posted. Workers will open this link, click "Write a review", and leave a 5-star rating.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            How many reviews?
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity - 1)}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              max={20}
              value={quantity}
              onChange={(e) => handleQuantityChange(parseInt(e.target.value) || 1)}
              className="w-24 text-center px-3 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900 font-bold"
            />
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity + 1)}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              +
            </button>
            <span className="text-sm text-slate-500">reviews (1–20 per order)</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Each review is written by a unique real person using an English/Western display name. Reviews are 100% in English. 1 worker = 1 review max per business.
          </p>
        </div>

        <DripFeedSelector
          value={dripHours}
          onChange={setDripHours}
          quantity={quantity}
          platform="reviews"
          themeColor="emerald"
        />

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">3</span>
            Review content style
          </label>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={() => setReviewMode('brief')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'brief'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Worker writes from brief</div>
              <div className="text-xs text-slate-500 leading-snug">Workers write authentic, natural 5-star reviews following your instructions</div>
            </button>
            <button
              type="button"
              onClick={() => setReviewMode('custom')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'custom'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Provide custom reviews</div>
              <div className="text-xs text-slate-500 leading-snug">You supply exact review texts; each worker posts one unique review</div>
            </button>
          </div>

          {reviewMode === 'brief' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Review Guidelines / Highlights <span className="text-red-500">*</span>
              </label>
              <textarea
                value={reviewBrief}
                onChange={(e) => setReviewBrief(e.target.value)}
                placeholder="Example: Mention fast shipping, friendly customer service, and smooth checkout experience. Keep tone natural and enthusiastic."
                rows={3}
                className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 resize-none text-slate-900 text-sm"
                required
              />
              <p className="mt-1 text-xs text-slate-500">Provide product/service details or key benefits for workers to mention in their reviews.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Provide {quantity} unique review texts <span className="text-red-500">*</span>
              </label>
              {customDrafts.slice(0, quantity).map((d, i) => (
                <div key={i}>
                  <span className="text-[11px] font-semibold text-slate-500">Review #{i + 1}</span>
                  <textarea
                    value={d}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDrafts((prev) => {
                        const next = [...prev];
                        next[i] = val;
                        return next;
                      });
                    }}
                    placeholder={`Custom review text #${i + 1} (title + review body)...`}
                    rows={2}
                    className="w-full mt-1 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900 text-sm resize-none"
                    required
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pacing requests, country preferences, or specific notes..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 resize-none text-slate-900 text-sm"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Trustpilot Reviews</span>
            <span className="text-slate-900 font-semibold">{quantity} × {formatUSD(unitCents)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-emerald-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform="Trustpilot" />

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-emerald-600/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingTrustpilotOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm order</h3>
              <button
                onClick={() => !isCreatingTrustpilotOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingTrustpilotOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="px-6 pb-6 space-y-4">
              <p className="text-sm text-slate-600">
                Review your order. <span className="font-semibold text-slate-900">{formatUSD(cost)}</span> will be deducted from your credit balance on confirmation.
              </p>
              <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 divide-y divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm text-slate-900 mt-1">Trustpilot Business Reviews — {quantity} reviews</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-sm text-slate-900 mt-1 break-all">{targetUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Review mode</p>
                  <p className="text-sm text-slate-900 mt-1">
                    {reviewMode === 'brief' ? 'Worker writes from brief' : `${quantity} custom reviews provided`}
                  </p>
                </div>
                {quantity > 1 && (
                  <div className="px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Delivery Pacing</p>
                    <p className="text-sm font-semibold text-emerald-700 mt-1">
                      {dripHours === 0 ? 'Instant (all slots active)' : `1 review every ${dripHours} hours`}
                    </p>
                  </div>
                )}
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingTrustpilotOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingTrustpilotOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View: Google Maps Review Order Form
// ============================================================
function GoogleMapsReviewOrderForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const pricing = useStraightPricing();
  const { createGoogleMapsReviewOrder, isCreatingGoogleMapsReviewOrder } = useRedditOrders();

  const [targetUrl, setTargetUrl] = useState('');
  const [hasSpecificLocation, setHasSpecificLocation] = useState(false);
  const [targetLocation, setTargetLocation] = useState('');
  const [quantity, setQuantity] = useState(5);
  const [dripHours, setDripHours] = useState(24);
  const [notes, setNotes] = useState('');
  const [reviewMode, setReviewMode] = useState<'brief' | 'custom'>('brief');
  const [reviewBrief, setReviewBrief] = useState('');
  const [customDrafts, setCustomDrafts] = useState<string[]>(() => Array(5).fill(''));
  const gmapsImages = useOrderReviewImages(5);
  const [showConfirm, setShowConfirm] = useState(false);

  const attachedPhotoCount = gmapsImages.getAttachedCount(reviewMode, quantity);

  const priceGlobal = straightPrice(pricing, 'google_maps_review', 500);
  const priceLocation = straightPrice(pricing, 'google_maps_review_location', 600);
  const unitCents = hasSpecificLocation ? priceLocation : priceGlobal;
  const enabled = straightEnabled(pricing, 'google_maps_review', true);
  const cost = unitCents * quantity;

  const handleQuantityChange = (newQty: number) => {
    const clamped = Math.min(20, Math.max(1, newQty));
    setQuantity(clamped);
    setCustomDrafts((prev) => {
      const next = [...prev];
      while (next.length < clamped) next.push('');
      return next.slice(0, clamped);
    });
    gmapsImages.syncQuantity(clamped);
  };

  const isValidUrl = /^https?:\/\/[^\s.]+\.[^\s]+/i.test(targetUrl.trim());
  const isValidLocation = !hasSpecificLocation || targetLocation.trim().length >= 2;
  const isValidQuantity = quantity >= 1 && quantity <= 20;
  const hasEnoughCredit = balance >= cost;

  const isValidReview = reviewMode === 'brief'
    ? reviewBrief.trim().length >= 10
    : customDrafts.slice(0, quantity).every((d) => d.trim().length >= 10);

  const canSubmit = isValidUrl && isValidLocation && isValidQuantity && isValidReview && hasEnoughCredit && enabled && !isCreatingGoogleMapsReviewOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('Google Maps Reviews are paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Please enter a valid Google Maps Place/Business URL (e.g. https://maps.app.goo.gl/... or https://google.com/maps/place/...)');
      return;
    }
    if (hasSpecificLocation && targetLocation.trim().length < 2) {
      toast.error('Please specify the target location / area (e.g. Los Angeles, CA or Jakarta, Indonesia)');
      return;
    }
    if (!isValidQuantity) {
      toast.error('Quantity must be between 1 and 20');
      return;
    }
    if (reviewMode === 'brief' && reviewBrief.trim().length < 10) {
      toast.error('Please provide review guidelines (at least 10 characters)');
      return;
    }
    if (reviewMode === 'custom' && !customDrafts.slice(0, quantity).every((d) => d.trim().length >= 10)) {
      toast.error(`Please provide all ${quantity} custom reviews (at least 10 characters each)`);
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    const drafts = reviewMode === 'custom'
      ? customDrafts.slice(0, quantity).map((d) => ({ comment_text: d.trim() }))
      : null;

    createGoogleMapsReviewOrder(
      {
        targetUrl: targetUrl.trim(),
        quantity,
        location: hasSpecificLocation ? targetLocation.trim() : null,
        notes: notes.trim() || null,
        reviewMode,
        reviewBrief: reviewMode === 'brief' ? reviewBrief.trim() : null,
        reviewDrafts: drafts,
        dripIntervalHours: dripHours,
      },
      {
        onSuccess: async (order: { id?: number } | null) => {
          setShowConfirm(false);
          if (order?.id && attachedPhotoCount > 0) {
            toast.loading(`Uploading photos 0/${attachedPhotoCount}...`, { id: 'gm-photo-upload' });
            try {
              const uploaded = await gmapsImages.uploadForOrder(order.id, reviewMode, quantity, (done, total) => {
                toast.loading(`Uploading photos ${done}/${total}...`, { id: 'gm-photo-upload' });
              });
              toast.success(
                `Order placed — ${quantity} review${quantity === 1 ? '' : 's'}, ${uploaded} unique photo${uploaded === 1 ? '' : 's'} attached (1 per reviewer).`,
                { id: 'gm-photo-upload', duration: 5000 }
              );
            } catch {
              toast.error(
                `Order placed, but a photo failed to upload. Contact support quoting order #${order.id}.`,
                { id: 'gm-photo-upload', duration: 6000 }
              );
            } finally {
              navigate(spath(`/orders/${order.id}`));
            }
          } else {
            toast.success(`Google Maps order placed — ${quantity} review${quantity === 1 ? '' : 's'}. ${formatUSD(cost)} deducted.`);
            navigate(order?.id ? spath(`/orders/${order.id}`) : spath('/orders'));
          }
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-600">
            <MapPin size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Google Maps Reviews</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(priceGlobal)}/review (global) · {formatUSD(priceLocation)}/review (specific location) · Real 5-star ratings
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">Google Maps reviews are paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Google Maps Business URL
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://maps.app.goo.gl/... or https://www.google.com/maps/place/..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            Link to your Google Maps business location. Open Google Maps, find your place, click "Share", and paste the link here.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            Location Requirement
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <button
              type="button"
              onClick={() => {
                setHasSpecificLocation(false);
                setTargetLocation('');
              }}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                !hasSpecificLocation
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5 flex items-center justify-between">
                <span>Any Location (Global)</span>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">{formatUSD(priceGlobal)}/review</span>
              </div>
              <div className="text-xs text-slate-500 leading-snug">Reviews from real active accounts without location constraint. No proxy/VPN required.</div>
            </button>
            <button
              type="button"
              onClick={() => setHasSpecificLocation(true)}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                hasSpecificLocation
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5 flex items-center justify-between">
                <span>Specific Location</span>
                <span className="text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">{formatUSD(priceLocation)}/review</span>
              </div>
              <div className="text-xs text-slate-500 leading-snug">Target reviews from a designated city, state, or country. Workers match requested area.</div>
            </button>
          </div>

          {hasSpecificLocation && (
            <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Target Location / Area <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={targetLocation}
                onChange={(e) => setTargetLocation(e.target.value)}
                placeholder="E.g. Los Angeles, CA or London, UK or Jakarta, Indonesia"
                className="w-full px-4 py-2.5 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900 text-sm"
                required={hasSpecificLocation}
              />
              <p className="mt-1 text-xs text-slate-500">
                Workers will review matching this geographic origin so Google rating remains sticky.
              </p>
            </div>
          )}
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">3</span>
            How many reviews?
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity - 1)}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              max={20}
              value={quantity}
              onChange={(e) => handleQuantityChange(parseInt(e.target.value) || 1)}
              className="w-24 text-center px-3 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900 font-bold"
            />
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity + 1)}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              +
            </button>
            <span className="text-sm text-slate-500">reviews (1–20 per order)</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Each review is posted by a unique, aged Google account. Spaced naturally to avoid Google anti-spam detection. 1 worker = 1 review max per place.
          </p>
        </div>

        <DripFeedSelector
          value={dripHours}
          onChange={setDripHours}
          quantity={quantity}
          platform="reviews"
          themeColor="emerald"
        />

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">4</span>
            Review content style
          </label>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={() => setReviewMode('brief')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'brief'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Worker writes from brief</div>
              <div className="text-xs text-slate-500 leading-snug">Workers write authentic, natural 5-star reviews following your instructions</div>
            </button>
            <button
              type="button"
              onClick={() => setReviewMode('custom')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'custom'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Provide custom reviews</div>
              <div className="text-xs text-slate-500 leading-snug">You supply exact review texts; each worker posts one unique review</div>
            </button>
          </div>

          {reviewMode === 'brief' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Review Guidelines / Experience Highlights <span className="text-red-500">*</span>
              </label>
              <textarea
                value={reviewBrief}
                onChange={(e) => setReviewBrief(e.target.value)}
                placeholder="Example: Highlight the warm ambiance, quick service, and signature espresso. Tone should be friendly and authentic."
                rows={3}
                className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 resize-none text-slate-900 text-sm"
                required
              />
              <p className="mt-1 text-xs text-slate-500">Provide business details or specific products/services for reviewers to mention.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Provide {quantity} unique review texts <span className="text-red-500">*</span>
              </label>
              <BulkReviewImagesToolbar
                quantity={quantity}
                attachedCount={attachedPhotoCount}
                onBulkFiles={(files) => gmapsImages.addBulkCustomImages(files, quantity)}
              />
              {customDrafts.slice(0, quantity).map((d, i) => (
                <div key={i} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Review #{i + 1}</span>
                  <textarea
                    value={d}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDrafts((prev) => {
                        const next = [...prev];
                        next[i] = val;
                        return next;
                      });
                    }}
                    placeholder={`Custom review text #${i + 1} (2-4 sentences)...`}
                    rows={2}
                    className="w-full mt-1.5 px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-900 text-sm resize-none"
                    required
                  />
                  <SingleReviewImagePicker
                    reviewIndex={i}
                    image={gmapsImages.customImages[i] || null}
                    onSelectFile={(file) => gmapsImages.setCustomImageAt(i, file)}
                    onRemove={() => gmapsImages.removeCustomImageAt(i)}
                    accentClass="emerald"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">5</span>
            Photos for reviewers <span className="text-slate-400 font-normal text-xs">(optional)</span>
          </label>
          {reviewMode === 'custom' ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2.5">
              <p className="leading-relaxed">
                {attachedPhotoCount === 0 ? (
                  <>
                    You can attach a unique photo inside each <b>Review #1..#{quantity}</b> card above. Every photo stays pinned strictly to its matching review.
                  </>
                ) : (
                  <>
                    <b className="text-emerald-700">{attachedPhotoCount} of {quantity}</b> review{quantity === 1 ? '' : 's'} have unique photos attached above. Each photo is locked 1-to-1 to its matching review and can never be reused across PeTa workers.
                  </>
                )}
              </p>
              {attachedPhotoCount > 0 && (
                <div className="flex flex-wrap gap-2">
                  {gmapsImages.customImages.slice(0, quantity).map((img, i) =>
                    img ? (
                      <div key={img.id} className="inline-flex items-center gap-2 bg-white ring-1 ring-slate-200 rounded-lg p-1.5 pr-2.5">
                        <img src={img.url} alt={`Review #${i + 1}`} className="w-8 h-8 rounded object-cover" />
                        <span className="text-[11px] font-semibold text-slate-700">Review #{i + 1}</span>
                      </div>
                    ) : null
                  )}
                </div>
              )}
            </div>
          ) : (
            <PoolReviewImagesPicker
              quantity={quantity}
              images={gmapsImages.briefImages}
              onAddFiles={(files) => gmapsImages.addBriefImages(files, quantity)}
              onRemove={gmapsImages.removeBriefImageAt}
              accentClass="emerald"
            />
          )}
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pacing preferences, specific staff mentions, or delivery notes..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 resize-none text-slate-900 text-sm"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Google Maps Reviews ({hasSpecificLocation ? 'Specific Location' : 'Global'})</span>
            <span className="text-slate-900 font-semibold">{quantity} × {formatUSD(unitCents)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-emerald-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform="Google Maps" />

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-emerald-600/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingGoogleMapsReviewOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm Google Maps Order</h3>
              <button
                onClick={() => !isCreatingGoogleMapsReviewOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingGoogleMapsReviewOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 divide-y divide-slate-100 text-sm">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">Google Maps Reviews</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Location</p>
                  <p className="text-sm text-slate-900 mt-0.5 font-medium">
                    {hasSpecificLocation ? `Specific: ${targetLocation}` : 'Any Location (Global)'}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-xs text-slate-700 font-mono break-all mt-0.5">{targetUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Reviews</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{quantity} reviews ({formatUSD(unitCents)} each)</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Review mode</p>
                  <p className="text-sm text-slate-900 mt-0.5">
                    {reviewMode === 'brief' ? 'Worker writes from brief' : `${quantity} custom reviews provided`}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Photos</p>
                  <p className="text-sm text-slate-900 mt-0.5">
                    {attachedPhotoCount === 0
                      ? 'Text-only (no photos attached)'
                      : `${attachedPhotoCount} unique photo${attachedPhotoCount === 1 ? '' : 's'} attached (no duplicates across workers)`}
                  </p>
                </div>
                {quantity > 1 && (
                  <div className="px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Delivery Pacing</p>
                    <p className="text-sm font-semibold text-emerald-700 mt-0.5">
                      {dripHours === 0 ? 'Instant (all slots active)' : `1 review every ${dripHours} hours`}
                    </p>
                  </div>
                )}
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingGoogleMapsReviewOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingGoogleMapsReviewOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View: Quora Upvote Order Form ($0.20 / upvote)
// ============================================================
function QuoraUpvoteOrderForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const pricing = useStraightPricing();
  const { createQuoraUpvoteOrder, isCreatingQuoraUpvoteOrder } = useRedditOrders();

  const [targetUrl, setTargetUrl] = useState('');
  const [upvotes, setUpvotes] = useState(25);
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const unitCents = straightPrice(pricing, 'quora_upvote', 20);
  const enabled = straightEnabled(pricing, 'quora_upvote', true);
  const cost = upvotes * unitCents;

  const isValidUrl = /^https?:\/\/(?:[a-z0-9-]+\.)*quora\.com\/[^\s]+/i.test(targetUrl.trim());
  const isValidQuantity = upvotes >= 5 && upvotes <= 1000;
  const hasEnoughCredit = balance >= cost;

  const canSubmit = isValidUrl && isValidQuantity && hasEnoughCredit && enabled && !isCreatingQuoraUpvoteOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('Quora upvotes are paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Please enter a valid Quora answer or question URL (https://www.quora.com/...)');
      return;
    }
    if (!isValidQuantity) {
      toast.error('Quantity must be between 5 and 1,000 upvotes');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    createQuoraUpvoteOrder(
      {
        targetUrl: targetUrl.trim(),
        quantity: upvotes,
        notes: notes.trim() || null,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`Quora order placed — ${upvotes} upvotes. ${formatUSD(cost)} deducted.`);
          setShowConfirm(false);
          navigate(order?.id ? `/orders/${order.id}` : spath('/orders'));
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center text-red-600">
            <ArrowUp size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Quora Up Votes</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(unitCents)} per upvote · Upvoted naturally by real active Quora accounts
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">Quora upvotes are paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Quora URL
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://www.quora.com/..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            Paste the direct link to the Quora post or answer where you want upvotes delivered.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            How many upvotes?
          </label>
          <div className="grid grid-cols-5 gap-2 mb-4">
            {[10, 25, 50, 100, 250].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setUpvotes(q)}
                className={`py-3 rounded-lg text-sm font-semibold border-2 transition ${
                  upvotes === q
                    ? 'border-red-600 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <input
              type="range"
              min="5"
              max="500"
              step="5"
              value={Math.min(500, upvotes)}
              onChange={(e) => setUpvotes(parseInt(e.target.value) || 5)}
              className="flex-1 accent-red-600"
            />
            <input
              type="number"
              value={upvotes}
              onChange={(e) => setUpvotes(Math.max(5, Math.min(1000, parseInt(e.target.value) || 5)))}
              min="5"
              max="1000"
              className="w-24 px-3 py-2 border border-slate-300 rounded-lg text-center font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {formatUSD(unitCents)} per upvote · 5 to 1,000 per order · 1 person = 1 upvote max
          </p>
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Delivery notes <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pacing preferences or target timing..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 resize-none text-slate-900 text-sm"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Quora Upvotes</span>
            <span className="text-slate-900 font-semibold">{upvotes.toLocaleString()} × {formatUSD(unitCents)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-red-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform="Quora" />

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-red-600/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingQuoraUpvoteOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm Quora Up Votes Order</h3>
              <button
                onClick={() => !isCreatingQuoraUpvoteOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingQuoraUpvoteOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 divide-y divide-slate-100 text-sm">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">Quora Up Votes</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-xs text-slate-700 font-mono break-all mt-0.5">{targetUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Quantity</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{upvotes.toLocaleString()} upvotes ({formatUSD(unitCents)} each)</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingQuoraUpvoteOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingQuoraUpvoteOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View: Yelp Review Order Form ($5.00 / review)
// ============================================================
function YelpReviewOrderForm({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const pricing = useStraightPricing();
  const { createYelpReviewOrder, isCreatingYelpReviewOrder } = useRedditOrders();

  const [targetUrl, setTargetUrl] = useState('');
  const [quantity, setQuantity] = useState(3);
  const [dripHours, setDripHours] = useState(24);
  const [reviewMode, setReviewMode] = useState<'brief' | 'custom'>('brief');
  const [reviewBrief, setReviewBrief] = useState('');
  const [customDrafts, setCustomDrafts] = useState<string[]>(Array(20).fill(''));
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const unitCents = straightPrice(pricing, 'yelp_review', 500);
  const enabled = straightEnabled(pricing, 'yelp_review', true);
  const cost = quantity * unitCents;

  const normalizeYelpUrl = (input: string) => {
    let u = input.trim();
    if (u && !/^https?:\/\//i.test(u)) {
      u = `https://${u}`;
    }
    return u;
  };
  const cleanTargetUrl = normalizeYelpUrl(targetUrl);
  const isValidUrl = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:yelp\.[a-z.]+|yelp\.to)\/(?:biz\/)?[^\s]+/i.test(cleanTargetUrl);
  const isValidQuantity = quantity >= 1 && quantity <= 20;
  const hasEnoughCredit = balance >= cost;

  const firstMissingDraftIndex =
    reviewMode === 'custom'
      ? customDrafts.slice(0, quantity).findIndex((d) => !d || d.trim().length < 10)
      : -1;
  const hasValidCustomDrafts = firstMissingDraftIndex === -1;

  const canSubmit =
    isValidUrl && isValidQuantity && hasEnoughCredit && hasValidCustomDrafts && enabled && !isCreatingYelpReviewOrder;

  const handleQuantityChange = (newQty: number) => {
    const q = Math.max(1, Math.min(20, newQty));
    setQuantity(q);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enabled) {
      toast.error('Yelp reviews are paused right now.');
      return;
    }
    if (!isValidUrl) {
      toast.error('Please enter a valid Yelp business page URL (https://www.yelp.com/biz/...)');
      return;
    }
    if (!isValidQuantity) {
      toast.error('Quantity must be between 1 and 20 reviews');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    if (reviewMode === 'custom' && !hasValidCustomDrafts) {
      toast.error(`Please provide review text for Review #${firstMissingDraftIndex + 1} (minimum 10 characters)`);
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    const drafts =
      reviewMode === 'custom'
        ? customDrafts.slice(0, quantity).map((text) => ({ comment_text: text.trim() }))
        : null;

    createYelpReviewOrder(
      {
        targetUrl: cleanTargetUrl,
        quantity,
        notes: notes.trim() || null,
        reviewMode,
        reviewBrief: reviewMode === 'brief' ? reviewBrief.trim() || null : null,
        reviewDrafts: drafts,
        dripIntervalHours: dripHours,
      },
      {
        onSuccess: (order: { id?: number } | null) => {
          toast.success(`Yelp order placed — ${quantity} reviews. ${formatUSD(cost)} deducted.`);
          setShowConfirm(false);
          navigate(order?.id ? `/orders/${order.id}` : spath('/orders'));
        },
        onError: (err: Error) => {
          toast.error(err.message || 'Failed to create order');
          setShowConfirm(false);
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center text-red-600">
            <Star size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Yelp Business Reviews</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(unitCents)} per review · 5-star rating by real accounts
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">Yelp reviews are paused right now.</span> This service is temporarily unavailable — please check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Yelp Business Page URL
          </label>
          <input
            type="text"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            onBlur={() => {
              if (targetUrl.trim() && !/^https?:\/\//i.test(targetUrl.trim())) {
                setTargetUrl(normalizeYelpUrl(targetUrl));
              }
            }}
            placeholder="https://www.yelp.com/biz/your-business-name-city"
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            The Yelp business page where reviews should be posted. Workers will visit this page, click "Write a Review", and submit a 5-star rating.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            Number of reviews
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity - 1)}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              max={20}
              value={quantity}
              onChange={(e) => handleQuantityChange(parseInt(e.target.value) || 1)}
              className="w-24 text-center px-3 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 text-slate-900 font-bold"
            />
            <button
              type="button"
              onClick={() => handleQuantityChange(quantity + 1)}
              className="w-11 h-11 rounded-xl ring-1 ring-slate-300 text-slate-700 text-xl font-bold hover:bg-slate-50"
            >
              +
            </button>
            <span className="text-sm text-slate-500">reviews (1–20 per order)</span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Each review is written by a unique person using a Western display name with avatar profile. 1 worker = 1 review max per business.
          </p>
        </div>

        <DripFeedSelector
          value={dripHours}
          onChange={setDripHours}
          quantity={quantity}
          platform="reviews"
          themeColor="red"
        />

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center">3</span>
            Review content style
          </label>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={() => setReviewMode('brief')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'brief'
                  ? 'border-red-600 bg-red-50 text-red-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Worker writes from brief</div>
              <div className="text-xs text-slate-500 leading-snug">Workers write authentic, natural 5-star reviews following your instructions</div>
            </button>
            <button
              type="button"
              onClick={() => setReviewMode('custom')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'custom'
                  ? 'border-red-600 bg-red-50 text-red-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Provide custom reviews</div>
              <div className="text-xs text-slate-500 leading-snug">You supply exact review texts; each worker posts one unique review</div>
            </button>
          </div>

          {reviewMode === 'brief' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Review Guidelines / Brief
              </label>
              <textarea
                value={reviewBrief}
                onChange={(e) => setReviewBrief(e.target.value)}
                placeholder="Key highlights to mention (e.g., fast customer service, reliable shipping, friendly team, specific product)..."
                rows={3}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 text-slate-900 text-sm resize-none"
              />
              <p className="mt-1 text-xs text-slate-500">Provide business details or specific products/services for reviewers to mention.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Provide {quantity} unique review texts <span className="text-red-500">*</span>
              </label>
              {customDrafts.slice(0, quantity).map((d, i) => (
                <div key={i}>
                  <span className="text-[11px] font-semibold text-slate-500">Review #{i + 1}</span>
                  <textarea
                    value={d}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDrafts((prev) => {
                        const next = [...prev];
                        next[i] = val;
                        return next;
                      });
                    }}
                    placeholder={`Custom review text #${i + 1} (title + review body)...`}
                    rows={2}
                    className="w-full mt-1 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 text-slate-900 text-sm resize-none"
                    required
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pacing requests, timing preferences, or specific notes..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 resize-none text-slate-900 text-sm"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">Yelp Reviews</span>
            <span className="text-slate-900 font-semibold">{quantity} × {formatUSD(unitCents)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-red-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform="Yelp" />

        {!canSubmit && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
            <p className="font-semibold text-amber-950 mb-1">Please complete the required details:</p>
            {!targetUrl.trim() && <p>• Enter your Yelp Business Page URL above</p>}
            {targetUrl.trim() && !isValidUrl && (
              <p>• Check your Yelp URL (example: https://www.yelp.com/biz/...)</p>
            )}
            {reviewMode === 'custom' && firstMissingDraftIndex !== -1 && (
              <p>• Fill in Review #{firstMissingDraftIndex + 1} (minimum 10 characters)</p>
            )}
            {!hasEnoughCredit && (
              <p>• Insufficient credit: top up {formatUSD(cost - balance)} more to proceed</p>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={!enabled || isCreatingYelpReviewOrder}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-red-600/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingYelpReviewOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm Yelp Order</h3>
              <button
                onClick={() => !isCreatingYelpReviewOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingYelpReviewOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 divide-y divide-slate-100 text-sm">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">Yelp Business Reviews</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-xs text-slate-700 font-mono break-all mt-0.5">{targetUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Reviews</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{quantity} reviews ({formatUSD(unitCents)} each)</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Review mode</p>
                  <p className="text-sm text-slate-900 mt-0.5">
                    {reviewMode === 'brief' ? 'Worker writes from brief' : `${quantity} custom reviews provided`}
                  </p>
                </div>
                {quantity > 1 && (
                  <div className="px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Delivery Pacing</p>
                    <p className="text-sm font-semibold text-red-700 mt-0.5">
                      {dripHours === 0 ? 'Instant (all slots active)' : `1 review every ${dripHours} hours`}
                    </p>
                  </div>
                )}
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingYelpReviewOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingYelpReviewOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View: Clutch.co B2B Review Order Form ($5.00/review)
// ============================================================
function ClutchReviewOrderForm({
  onBack,
  defaultAccountType = 'anonymous',
}: {
  onBack: () => void;
  defaultAccountType?: 'anonymous' | 'english';
}) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const { createClutchReviewOrder, isCreatingClutchReviewOrder } = useRedditOrders();
  const pricing = useStraightPricing();

  const [accountType, setAccountType] = useState<'anonymous' | 'english'>(defaultAccountType);
  const [targetUrl, setTargetUrl] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [dripHours, setDripHours] = useState(24);
  const [notes, setNotes] = useState('');
  const [reviewMode, setReviewMode] = useState<'brief' | 'custom'>('brief');
  const [reviewBrief, setReviewBrief] = useState('');
  const [customDrafts, setCustomDrafts] = useState<string[]>(Array(20).fill(''));
  const [showConfirm, setShowConfirm] = useState(false);

  const isEnglishTier = accountType === 'english';
  const priceKey = isEnglishTier ? 'clutch_review_english' : 'clutch_review';
  const unitCents = straightPrice(pricing, priceKey, isEnglishTier ? 1500 : 500);
  const englishUnitCents = straightPrice(pricing, 'clutch_review_english', 1500);
  const anonUnitCents = straightPrice(pricing, 'clutch_review', 500);
  const englishEnabled = straightEnabled(pricing, 'clutch_review_english', true);
  const anonEnabled = straightEnabled(pricing, 'clutch_review', true);
  const cost = unitCents * quantity;
  const hasEnoughCredit = balance >= cost;
  const enabled = straightEnabled(pricing, priceKey, true);

  const normalizeClutchUrl = (input: string) => {
    let u = input.trim();
    if (u && !/^https?:\/\//i.test(u)) {
      u = `https://${u}`;
    }
    return u;
  };
  const cleanTargetUrl = normalizeClutchUrl(targetUrl);
  const isValidUrl =
    /^https?:\/\/(?:[a-z0-9-]+\.)*(?:clutch\.co|review\.clutch\.co)\/[^\s]+/i.test(cleanTargetUrl);

  const firstMissingDraftIndex =
    reviewMode === 'custom'
      ? customDrafts.slice(0, quantity).findIndex((d) => !d || d.trim().length < 30)
      : -1;
  const hasValidCustomDrafts = reviewMode === 'brief' || firstMissingDraftIndex === -1;

  const canSubmit =
    isValidUrl &&
    hasEnoughCredit &&
    enabled &&
    hasValidCustomDrafts;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUrl) {
      toast.error('Enter a valid Clutch profile or review URL (e.g. https://clutch.co/profile/...)');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    if (reviewMode === 'custom' && !hasValidCustomDrafts) {
      toast.error(`Please provide review text #${firstMissingDraftIndex + 1} (minimum 30 characters)`);
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = () => {
    const formattedDrafts =
      reviewMode === 'custom'
        ? customDrafts.slice(0, quantity).map((d) => ({ comment_text: d.trim() }))
        : null;

    createClutchReviewOrder(
      {
        targetUrl: cleanTargetUrl,
        quantity,
        accountType,
        notes: notes.trim() || null,
        reviewMode,
        reviewBrief: reviewBrief.trim() || null,
        reviewDrafts: formattedDrafts,
        dripIntervalHours: dripHours,
        requestId: `clutch-order-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      },
      {
        onSuccess: (order: any) => {
          setShowConfirm(false);
          toast.success('Clutch review order placed! Workers will be dispatched.');
          navigate(spath(`/orders/${order.id}`));
        },
        onError: (err: any) => {
          toast.error(err.message || 'Failed to place order');
        },
      }
    );
  };

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-600">
            <Star size={20} />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Clutch.co B2B Reviews</h1>
            <p className="text-sm text-slate-500">
              {formatUSD(unitCents)} per review · {isEnglishTier ? 'English-speaking country accounts (US/UK/CA/AU/NZ/IE)' : 'Anonymous or random accounts'}
            </p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      {!enabled && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-sm text-amber-900 flex items-start gap-2">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-500" />
          <p><span className="font-semibold">Selected Clutch tier is paused right now.</span> Please switch tiers or check back soon.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Reviewer Account Type
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!englishEnabled && accountType !== 'english'}
              onClick={() => setAccountType('english')}
              className={`p-4 rounded-xl border-2 text-left transition ${
                accountType === 'english'
                  ? 'border-indigo-600 bg-indigo-50/70'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              } ${!englishEnabled ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-sm text-slate-900">English-Speaking Account</span>
                <span className="text-sm font-extrabold text-indigo-700">{formatUSD(englishUnitCents)}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Reviewer from English-speaking country (US, UK, Canada, Australia) using non-anonymous verified profile.
              </p>
            </button>
            <button
              type="button"
              disabled={!anonEnabled && accountType !== 'anonymous'}
              onClick={() => setAccountType('anonymous')}
              className={`p-4 rounded-xl border-2 text-left transition ${
                accountType === 'anonymous'
                  ? 'border-indigo-600 bg-indigo-50/70'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              } ${!anonEnabled ? 'opacity-60' : ''}`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-sm text-slate-900">Anonymous / Random Account</span>
                <span className="text-sm font-extrabold text-slate-800">{formatUSD(anonUnitCents)}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Standard anonymous or any random verified profile. Best value for bulk B2B review velocity.
              </p>
            </button>
          </div>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">1</span>
            Clutch Company Profile URL
          </label>
          <input
            type="text"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            onBlur={() => {
              if (targetUrl.trim() && !/^https?:\/\//i.test(targetUrl.trim())) {
                setTargetUrl(normalizeClutchUrl(targetUrl));
              }
            }}
            placeholder="https://clutch.co/profile/your-company-name"
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-900"
            required
          />
          <p className="mt-2 text-xs text-slate-500">
            The Clutch profile where reviews should be submitted. Workers will sign in via LinkedIn/Google and fill out Clutch's verified review questionnaire.
          </p>
        </div>

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-2">
            <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">2</span>
            Number of reviews
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              disabled={quantity <= 1}
              className="w-10 h-10 rounded-lg border border-slate-300 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-bold"
            >
              -
            </button>
            <span className="w-16 text-center font-bold text-xl text-slate-900">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              disabled={quantity >= 20}
              className="w-10 h-10 rounded-lg border border-slate-300 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-bold"
            >
              +
            </button>
            <span className="text-xs text-slate-500 ml-2">1 to 20 reviews per order</span>
          </div>
        </div>

        <DripFeedSelector
          value={dripHours}
          onChange={setDripHours}
          quantity={quantity}
          platform="reviews"
          themeColor="indigo"
        />

        <div>
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3">
            <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">3</span>
            Review Content Mode
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
            <button
              type="button"
              onClick={() => setReviewMode('brief')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'brief'
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Worker writes from project brief</div>
              <div className="text-xs text-slate-500 leading-snug">Workers answer Clutch's 5 structured sections based on your project scope</div>
            </button>
            <button
              type="button"
              onClick={() => setReviewMode('custom')}
              className={`p-3.5 rounded-xl border text-left text-sm font-medium transition ${
                reviewMode === 'custom'
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
            >
              <div className="font-bold mb-0.5">Provide custom review texts</div>
              <div className="text-xs text-slate-500 leading-snug">You supply complete review texts; each worker posts one unique submission</div>
            </button>
          </div>

          {reviewMode === 'brief' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Project Scope & Results Brief
              </label>
              <textarea
                value={reviewBrief}
                onChange={(e) => setReviewBrief(e.target.value)}
                placeholder="Mention service category (e.g. Web Development, SEO, Mobile App), project budget range (e.g. $5k - $10k), timeline, and measurable success metrics..."
                rows={3}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 text-sm resize-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Clutch requires structured details: Challenge, Solution, and Results. Providing project scope ensures authentic responses.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Provide {quantity} unique review texts <span className="text-red-500">*</span>
              </label>
              {customDrafts.slice(0, quantity).map((d, i) => (
                <div key={i}>
                  <span className="text-[11px] font-semibold text-slate-500">Review #{i + 1}</span>
                  <textarea
                    value={d}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDrafts((prev) => {
                        const next = [...prev];
                        next[i] = val;
                        return next;
                      });
                    }}
                    placeholder={`Detailed review text #${i + 1} (Background, Solution, Results)...`}
                    rows={2}
                    className="w-full mt-1 px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 text-sm resize-none"
                    required
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Extra instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pacing requests, industry emphasis, or specific reviewer guidelines..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 resize-none text-slate-900 text-sm"
          />
        </div>

        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">
              Clutch.co Reviews · {isEnglishTier ? 'English-Speaking Account' : 'Anonymous / Random'}
            </span>
            <span className="text-slate-900 font-semibold">{quantity} × {formatUSD(unitCents)}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total</span>
            <span className="text-2xl font-bold text-indigo-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>You need {formatUSD(cost - balance)} more. <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">Top up now</button>.</p>
              </div>
            </div>
          )}
        </div>

        <PlatformRiskDisclaimer platform="Clutch.co" />

        {!canSubmit && (
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 space-y-1">
            <p className="font-semibold text-indigo-950 mb-1">Please complete the required details:</p>
            {!targetUrl.trim() && <p>• Enter your Clutch company profile URL above</p>}
            {targetUrl.trim() && !isValidUrl && (
              <p>• Check your Clutch URL (example: https://clutch.co/profile/...)</p>
            )}
            {reviewMode === 'custom' && firstMissingDraftIndex !== -1 && (
              <p>• Fill in Review #{firstMissingDraftIndex + 1} (minimum 30 characters)</p>
            )}
            {!hasEnoughCredit && (
              <p>• Insufficient credit: top up {formatUSD(cost - balance)} more to proceed</p>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={!enabled || isCreatingClutchReviewOrder}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-indigo-600/20"
        >
          {enabled ? 'Review order' : 'Service paused'}
          {enabled && <ArrowRight size={18} />}
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingClutchReviewOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm Clutch.co Order</h3>
              <button
                onClick={() => !isCreatingClutchReviewOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingClutchReviewOrder}
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600">
                Review your order details. <span className="font-semibold text-slate-900">{formatUSD(cost)}</span> will be deducted from your credit balance.
              </p>
              <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 divide-y divide-slate-200">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-xs text-slate-700 font-mono break-all mt-0.5">{targetUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Account type</p>
                  <p className="text-sm font-semibold text-indigo-700 mt-0.5">
                    {isEnglishTier ? 'English-Speaking Countries' : 'Anonymous / Random Account'}
                  </p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Reviews</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{quantity} reviews ({formatUSD(unitCents)} each)</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Review mode</p>
                  <p className="text-sm text-slate-900 mt-0.5">
                    {reviewMode === 'brief' ? 'Worker writes from project brief' : `${quantity} custom reviews provided`}
                  </p>
                </div>
                {quantity > 1 && (
                  <div className="px-4 py-3">
                    <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Delivery Pacing</p>
                    <p className="text-sm font-semibold text-indigo-700 mt-0.5">
                      {dripHours === 0 ? 'Instant (all slots active)' : `1 review every ${dripHours} hours`}
                    </p>
                  </div>
                )}
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-slate-900 mt-0.5">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingClutchReviewOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingClutchReviewOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View: Reseller Order Form (Social Engagement, 2x Markup)
// ============================================================

const RESELLER_SERVICE_PACKAGES: Record<string, { key: string; label: string; qty: number; cents: number }[]> = {
  sms_social_likes: [
    { key: 'like_10', label: '10 Likes / Shares', qty: 10, cents: 313 },
    { key: 'like_50', label: '50 Likes / Shares', qty: 50, cents: 1250 },
    { key: 'like_100', label: '100 Likes / Shares', qty: 100, cents: 2375 },
    { key: 'like_200', label: '200 Likes / Shares', qty: 200, cents: 4688 },
    { key: 'like_500', label: '500 Likes / Shares', qty: 500, cents: 11250 },
  ],
  sms_comment_likes: [
    { key: 'comlike_20', label: '20 Comment Likes', qty: 20, cents: 750 },
    { key: 'comlike_50', label: '50 Comment Likes', qty: 50, cents: 1625 },
    { key: 'comlike_100', label: '100 Comment Likes', qty: 100, cents: 3125 },
    { key: 'comlike_500', label: '500 Comment Likes', qty: 500, cents: 15000 },
  ],
  sms_real_followers: [
    { key: 'follow_50', label: '50 Real Followers', qty: 50, cents: 1250 },
    { key: 'follow_100', label: '100 Real Followers', qty: 100, cents: 2500 },
    { key: 'follow_500', label: '500 Real Followers', qty: 500, cents: 11875 },
    { key: 'follow_1k', label: '1,000 Real Followers', qty: 1000, cents: 23125 },
    { key: 'follow_2k', label: '2,000 Real Followers', qty: 2000, cents: 45000 },
    { key: 'follow_5k', label: '5,000 Real Followers', qty: 5000, cents: 100000 },
  ],
  sms_giveaway_followers: [
    { key: 'giveaway_2k', label: '2,000 Giveaway Followers', qty: 2000, cents: 3738 },
    { key: 'giveaway_5k', label: '5,000 Giveaway Followers', qty: 5000, cents: 6238 },
    { key: 'giveaway_10k', label: '10,000 Giveaway Followers', qty: 10000, cents: 11238 },
    { key: 'giveaway_20k', label: '20,000 Giveaway Followers', qty: 20000, cents: 16238 },
  ],
  sms_real_comments: [
    { key: 'comm_20', label: '20 Real Comments', qty: 20, cents: 1000 },
    { key: 'comm_50', label: '50 Real Comments', qty: 50, cents: 2500 },
    { key: 'comm_100', label: '100 Real Comments', qty: 100, cents: 4688 },
    { key: 'comm_500', label: '500 Real Comments', qty: 500, cents: 23125 },
    { key: 'comm_1k', label: '1,000 Real Comments', qty: 1000, cents: 45000 },
  ],
  sms_reply_comments: [
    { key: 'reply_20', label: '20 Discussion Replies', qty: 20, cents: 1125 },
    { key: 'reply_50', label: '50 Discussion Replies', qty: 50, cents: 2875 },
    { key: 'reply_100', label: '100 Discussion Replies', qty: 100, cents: 5625 },
    { key: 'reply_500', label: '500 Discussion Replies', qty: 500, cents: 28125 },
  ],
  sms_engagement_combo: [
    { key: 'combo_20', label: '20 Comments + 20 Likes', qty: 20, cents: 1250 },
    { key: 'combo_50', label: '50 Comments + 50 Likes', qty: 50, cents: 3125 },
    { key: 'combo_100', label: '100 Comments + 100 Likes', qty: 100, cents: 6250 },
    { key: 'combo_500', label: '500 Comments + 500 Likes', qty: 500, cents: 31250 },
  ],
  sms_video_views: [
    { key: 'view_1k', label: '1,000 Views', qty: 1000, cents: 688 },
    { key: 'view_2k', label: '2,000 Views', qty: 2000, cents: 938 },
    { key: 'view_5k', label: '5,000 Views', qty: 5000, cents: 1875 },
    { key: 'view_10k', label: '10,000 Views', qty: 10000, cents: 2500 },
    { key: 'view_50k', label: '50,000 Views', qty: 50000, cents: 6250 },
    { key: 'view_100k', label: '100,000 Views', qty: 100000, cents: 9375 },
  ],
  sms_survey_respondents: [
    { key: 'survey_20', label: '20 Survey Responses', qty: 20, cents: 1750 },
    { key: 'survey_50', label: '50 Survey Responses', qty: 50, cents: 4250 },
    { key: 'survey_100', label: '100 Survey Responses', qty: 100, cents: 8125 },
    { key: 'survey_500', label: '500 Survey Responses', qty: 500, cents: 37500 },
  ],
  sms_public_votes: [
    { key: 'poll_20', label: '20 Poll Votes', qty: 20, cents: 1250 },
    { key: 'poll_50', label: '50 Poll Votes', qty: 50, cents: 2500 },
    { key: 'poll_100', label: '100 Poll Votes', qty: 100, cents: 5000 },
    { key: 'poll_500', label: '500 Poll Votes', qty: 500, cents: 25000 },
    { key: 'poll_1k', label: '1,000 Poll Votes', qty: 1000, cents: 47500 },
  ],
  sms_campaign_posts: [
    { key: 'post_20', label: '20 Campaign Posts', qty: 20, cents: 2500 },
    { key: 'post_50', label: '50 Campaign Posts', qty: 50, cents: 6250 },
    { key: 'post_100', label: '100 Campaign Posts', qty: 100, cents: 12500 },
  ],
  sms_twitter_trending: [
    { key: 'trend_1h', label: '1 Hour Trending', qty: 1, cents: 100000 },
    { key: 'trend_2h', label: '2 Hours Trending', qty: 2, cents: 156250 },
    { key: 'trend_3h', label: '3 Hours Trending', qty: 3, cents: 225000 },
  ],
};

function ResellerOrderForm({ service, onBack }: { service: Service; onBack: () => void }) {
  const navigate = useNavigate();
  const { balance } = useRedditCredits();
  const { createResellerOrderAsync, isCreatingResellerOrder } = useRedditOrders();

  const serviceKey = service.serviceKey || 'sms_social_likes';
  const availablePackages = RESELLER_SERVICE_PACKAGES[serviceKey] || [];
  const [selectedPkg, setSelectedPkg] = useState(availablePackages[0] || { key: '', label: '', qty: 0, cents: 0 });
  const [targetUrl, setTargetUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  const cost = selectedPkg.cents;
  const isValidUrl = /^https?:\/\/[^\s/$.?#].[^\s]*/i.test(targetUrl.trim());
  const hasEnoughCredit = balance >= cost;
  const canSubmit = isValidUrl && Boolean(selectedPkg.key) && hasEnoughCredit && !isCreatingResellerOrder;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUrl) {
      toast.error('Please enter a valid target URL (e.g. post, profile, or video link)');
      return;
    }
    if (!hasEnoughCredit) {
      toast.error('Insufficient credit. Top up to continue.');
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirm = async () => {
    try {
      const order = await createResellerOrderAsync({
        serviceKey,
        packageKey: selectedPkg.key,
        targetUrl: targetUrl.trim(),
        platform: service.platform,
        notes: notes.trim() || null,
      });
      toast.success(`Order placed — ${selectedPkg.label}. ${formatUSD(cost)} deducted.`);
      setShowConfirm(false);
      navigate(order?.id ? `/orders/${order.id}` : spath('/orders'));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create order');
      setShowConfirm(false);
    }
  };

  const Icon = service.icon;

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4"
      >
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl ${service.iconBg} flex items-center justify-center ${service.iconColor}`}>
            <Icon size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">{service.name}</h1>
              {service.badge && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-semibold">
                  {service.badge}
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 mt-0.5">{service.description}</p>
          </div>
        </div>
      </div>

      <div className="mb-6 p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">Available credit</p>
          <p className="text-2xl font-bold mt-0.5">{formatUSD(balance)}</p>
        </div>
        <button
          onClick={() => navigate(spath('/topup'))}
          className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-2"
        >
          <Wallet size={14} />
          Top up
        </button>
      </div>

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-slate-200 p-8 space-y-8">
        {/* Package selector */}
        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-3">
            Select package <span className="text-red-500">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {availablePackages.map((pkg) => {
              const isSelected = selectedPkg.key === pkg.key;
              return (
                <button
                  type="button"
                  key={pkg.key}
                  onClick={() => setSelectedPkg(pkg)}
                  className={`p-4 rounded-xl border text-left transition flex items-center justify-between ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-600/20'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div>
                    <p className={`font-semibold text-sm ${isSelected ? 'text-indigo-950' : 'text-slate-900'}`}>
                      {pkg.label}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{pkg.qty.toLocaleString()} units</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-bold text-base ${isSelected ? 'text-indigo-700' : 'text-slate-900'}`}>
                      {formatUSD(pkg.cents)}
                    </p>
                    {isSelected && (
                      <span className="inline-flex items-center text-[11px] font-semibold text-indigo-700 mt-0.5">
                        <Check size={12} className="mr-0.5" /> Selected
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Target URL */}
        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Target URL <span className="text-red-500">*</span>
          </label>
          <input
            type="url"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://..."
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 text-sm font-mono"
            required
          />
          <p className="mt-1.5 text-xs text-slate-500">
            Paste the public link to the target post, video, profile, questionnaire, or poll.
          </p>
        </div>

        {/* Delivery notes */}
        <div>
          <label className="block text-sm font-semibold text-slate-900 mb-2">
            Delivery instructions <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional context, preferred topics, pacing notes, or specific guidelines..."
            rows={2}
            className="w-full px-4 py-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none text-slate-900 text-sm"
          />
        </div>

        {/* Order Summary */}
        <div className="p-5 rounded-xl bg-slate-50 ring-1 ring-slate-200">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-slate-600">{service.name}</span>
            <span className="text-slate-900 font-semibold">{selectedPkg.label}</span>
          </div>
          <div className="flex justify-between pt-3 mt-3 border-t border-slate-200">
            <span className="text-slate-900 font-bold">Total cost</span>
            <span className="text-2xl font-bold text-indigo-600">{formatUSD(cost)}</span>
          </div>
          {!hasEnoughCredit && (
            <div className="mt-3 p-3 rounded-lg bg-rose-50 text-sm text-rose-700 flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Insufficient credit</p>
                <p>
                  You need {formatUSD(cost - balance)} more.{' '}
                  <button type="button" onClick={() => navigate(spath('/topup'))} className="underline font-semibold">
                    Top up now
                  </button>
                  .
                </p>
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={!canSubmit}
          className="w-full inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-semibold transition shadow-lg shadow-indigo-600/20"
        >
          Review order
          <ArrowRight size={18} />
        </button>
      </form>

      {/* Confirmation modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => !isCreatingResellerOrder && setShowConfirm(false)}
          />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 pt-6 pb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Confirm Order</h3>
              <button
                onClick={() => !isCreatingResellerOrder && setShowConfirm(false)}
                className="p-1 rounded hover:bg-slate-100"
                disabled={isCreatingResellerOrder}
              >
                <X size={18} className="text-slate-500" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 divide-y divide-slate-100 text-sm">
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Service</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{service.name}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Package</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">{selectedPkg.label}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Target URL</p>
                  <p className="text-xs text-slate-700 font-mono break-all mt-0.5">{targetUrl}</p>
                </div>
                <div className="px-4 py-3">
                  <p className="text-xs text-slate-500 uppercase tracking-wide font-semibold">Total</p>
                  <p className="text-sm font-bold text-indigo-700 mt-0.5">{formatUSD(cost)}</p>
                </div>
              </div>
              <button
                onClick={handleConfirm}
                disabled={isCreatingResellerOrder}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-semibold transition"
              >
                {isCreatingResellerOrder ? (
                  <>
                    <Loader2 size={18} className="animate-spin" /> Placing order...
                  </>
                ) : (
                  <>
                    Confirm & pay {formatUSD(cost)} <ArrowRight size={18} />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// View 3: Coming Soon Notify Form
// ============================================================
function ComingSoonForm({ service, onBack }: { service: Service; onBack: () => void }) {
  const [estimatedVolume, setEstimatedVolume] = useState('');
  const [urgency, setUrgency] = useState<'low' | 'normal' | 'high'>('normal');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await submitFeatureRequest({
        category: 'service',
        platform: service.platform,
        serviceType: service.name,
        description: description.trim() || `Interested in ${service.platform} ${service.name}`,
        estimatedVolume: estimatedVolume ? parseInt(estimatedVolume) : undefined,
        urgency,
      });
      setSubmitted(true);
      toast.success("Got it. We'll email you when it ships.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit');
    } finally {
      setSubmitting(false);
    }
  };

  const Icon = service.icon;

  if (submitted) {
    return (
      <div className="p-6 md:p-10 max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl ring-1 ring-slate-200 p-10 text-center">
          <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 flex items-center justify-center mb-6">
            <Check size={28} className="text-emerald-600" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">You're on the list</h2>
          <p className="mt-2 text-slate-600">
            We've registered your interest in <strong>{service.platform} {service.name}</strong>. You'll get an email the moment it goes live.
          </p>
          <button
            onClick={onBack}
            className="mt-8 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
          >
            Browse services
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-10 max-w-2xl mx-auto">
      <button onClick={onBack} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4">
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="bg-white rounded-2xl ring-1 ring-slate-200 overflow-hidden">
        <div className="px-8 pt-8 pb-6 border-b border-slate-100">
          <div className="flex items-center gap-3 mb-2">
            <div className={`w-10 h-10 rounded-xl ${service.iconBg} flex items-center justify-center`}>
              <Icon size={20} className={service.iconColor} />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-bold uppercase tracking-wider">
              Coming {service.badge}
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{service.platform} {service.name}</h1>
          <p className="text-slate-600 mt-1">{service.description}</p>
          <p className="text-sm text-slate-500 mt-3">
            Get on the early access list. Tell us your use case and we'll prioritize the build based on demand signal.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="px-8 py-6 space-y-5">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Estimated monthly volume <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              type="number"
              value={estimatedVolume}
              onChange={(e) => setEstimatedVolume(e.target.value)}
              placeholder="E.g. 500"
              min="1"
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
            />
            <p className="text-xs text-slate-500 mt-1">Helps us prioritize high-demand requests</p>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">How soon do you need this?</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { value: 'low', label: 'Just curious' },
                { value: 'normal', label: 'Within months' },
                { value: 'high', label: 'ASAP' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setUrgency(opt.value as 'low' | 'normal' | 'high')}
                  className={`py-2.5 rounded-lg text-sm font-semibold border-2 transition ${
                    urgency === opt.value
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Use case <span className="text-slate-400 font-normal">(optional, but helps us build the right thing)</span>
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="E.g. We run campaigns in r/SaaS and need engaged comments to seed discussions..."
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold shadow-lg shadow-orange-500/20"
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Submitting...
              </>
            ) : (
              <>
                <Send size={14} />
                Get notified at launch
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================
// View 4: Custom Feature Request Form
// ============================================================
function FeatureRequestForm({ onBack }: { onBack: () => void }) {
  const [category, setCategory] = useState<'platform' | 'service' | 'integration' | 'feature'>('platform');
  const [platform, setPlatform] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedVolume, setEstimatedVolume] = useState('');
  const [urgency, setUrgency] = useState<'low' | 'normal' | 'high'>('normal');
  const [contactMethod, setContactMethod] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!description.trim() || description.trim().length < 20) {
      toast.error('Please describe your request in at least 20 characters');
      return;
    }

    setSubmitting(true);
    try {
      await submitFeatureRequest({
        category,
        platform: platform.trim() || undefined,
        description: description.trim(),
        estimatedVolume: estimatedVolume ? parseInt(estimatedVolume) : undefined,
        urgency,
        contactMethod: contactMethod.trim() || undefined,
      });
      setSubmitted(true);
      toast.success('Request submitted. We review every one.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="p-6 md:p-10 max-w-2xl mx-auto">
        <div className="bg-white rounded-2xl ring-1 ring-slate-200 p-10 text-center">
          <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 flex items-center justify-center mb-6">
            <Sparkles size={28} className="text-emerald-600" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">Request received</h2>
          <p className="mt-2 text-slate-600">
            We review every request weekly. Popular ones get fast-tracked. We'll email you with progress.
          </p>
          <button
            onClick={onBack}
            className="mt-8 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
          >
            Browse services
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-10 max-w-2xl mx-auto">
      <button onClick={onBack} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900 mb-4">
        <ArrowLeft size={14} /> Choose different service
      </button>

      <div className="bg-white rounded-2xl ring-1 ring-slate-200 overflow-hidden">
        <div className="px-8 pt-8 pb-6 border-b border-slate-100">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center">
              <Sparkles size={20} className="text-amber-600" />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-orange-500 text-white text-xs font-bold uppercase tracking-wider">
              Custom request
            </span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Request a service</h1>
          <p className="text-slate-600 mt-1">
            Tell us what you need. Forums, Discord servers, custom integrations, scripts — anything.
          </p>
          <p className="text-sm text-slate-500 mt-3">
            We ship 1-2 new platforms per quarter, prioritized by request volume and customer profile.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="px-8 py-6 space-y-5">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">What kind of request?</label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: 'platform', label: 'New platform' },
                { value: 'service', label: 'New service type' },
                { value: 'integration', label: 'API / Integration' },
                { value: 'feature', label: 'Product feature' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setCategory(opt.value as 'platform' | 'service' | 'integration' | 'feature')}
                  className={`py-2.5 rounded-lg text-sm font-semibold border-2 transition ${
                    category === opt.value
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Platform / Tool name <span className="text-slate-400 font-normal">(if relevant)</span>
            </label>
            <input
              type="text"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              placeholder="E.g. Discord, BlackHatWorld, Twitter X, Hacker News, Quora..."
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Detailed description <span className="text-rose-500">*</span>
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Be specific: what you want, how you'd use it, what's missing today. The more detail, the better we can scope it."
              rows={5}
              required
              minLength={20}
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none text-slate-900"
            />
            <p className="text-xs text-slate-500 mt-1">{description.length} chars (minimum 20)</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                Volume estimate <span className="text-slate-400 font-normal">(monthly)</span>
              </label>
              <input
                type="number"
                value={estimatedVolume}
                onChange={(e) => setEstimatedVolume(e.target.value)}
                placeholder="E.g. 1000"
                min="1"
                className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">Urgency</label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as 'low' | 'normal' | 'high')}
                className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 bg-white"
              >
                <option value="low">Low — exploratory</option>
                <option value="normal">Normal — within months</option>
                <option value="high">High — ASAP</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1.5">
              Best way to reach you <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={contactMethod}
              onChange={(e) => setContactMethod(e.target.value)}
              placeholder="Email, Telegram, Slack handle..."
              className="w-full px-3.5 py-2.5 rounded-lg ring-1 ring-slate-300 focus:outline-none focus:ring-2 focus:ring-orange-500 text-slate-900"
            />
          </div>

          <div className="p-4 rounded-lg bg-amber-50 ring-1 ring-amber-100 text-sm text-amber-900 flex items-start gap-2">
            <Info size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <p>
              High-volume requests from verified customers get priority. We'll respond within 2 business days.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting || description.trim().length < 20}
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold shadow-lg shadow-orange-500/20"
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Submitting...
              </>
            ) : (
              <>
                <Send size={14} />
                Submit request
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
