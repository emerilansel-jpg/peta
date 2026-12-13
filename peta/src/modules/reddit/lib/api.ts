import { supabase } from '../../../lib/supabase';

// Price per upvote in cents (USD)
const PRICE_PER_UPVOTE_CENTS = 50; // $0.50

// Get user's credit balance (in cents)
export async function getCreditsBalance() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('users')
    .select('credit_balance')
    .eq('id', user.id)
    .single();

  if (error) throw error;
  return data?.credit_balance || 0;
}

// Get user's credit transaction history
export async function getCreditsHistory(limit = 20) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('credit_transactions')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data || [];
}

// Get user's reddit upvote orders
export async function getRedditOrders() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('reddit_upvote_orders')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

// Create reddit upvote order via RPC
export async function createRedditOrder(
  threadUrl: string,
  subreddit: string | null,
  requestedUpvotes: number,
  notes: string | null
) {
  const { data, error } = await supabase.rpc('fn_create_reddit_upvote_order', {
    p_thread_url: threadUrl,
    p_subreddit: subreddit,
    p_requested_upvotes: requestedUpvotes,
    p_notes: notes,
  });

  if (error) {
    console.error('[createForumCommentOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('This service is paused right now. Please check back soon.');
    }
    throw error;
  }

  return data;
}

// Create YouTube upload order via RPC
export async function createYouTubeUploadOrder(
  videoUrl: string,
  title: string,
  description: string,
  tags: string,
  privacy: 'public' | 'unlisted' | 'private',
  notes: string | null
) {
  const { data, error } = await supabase.rpc('fn_create_youtube_upload_order', {
    p_video_url: videoUrl,
    p_title: title,
    p_description: description,
    p_tags: tags,
    p_privacy: privacy,
    p_notes: notes,
  });

  if (error) {
    console.error('[createYouTubeUploadOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('This service is paused right now. Please check back soon.');
    }
    throw error;
  }

  return data;
}

// Create a Google Preferred Source selection order via RPC ($1 per selection).
export async function createPreferredSourceOrder(
  buttonUrl: string,
  quantity: number,
  notes: string | null
) {
  const { data, error } = await supabase.rpc('fn_create_preferred_source_order', {
    p_button_url: buttonUrl,
    p_quantity: quantity,
    p_notes: notes,
  });

  if (error) {
    console.error('[createPreferredSourceOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('This service is paused right now. Please check back soon.');
    }
    if (error.message?.includes('quantity')) {
      throw new Error('Quantity must be between 1 and 100.');
    }
    if (error.message?.includes('button_url')) {
      throw new Error('Please enter a valid Preferred Source button URL.');
    }
    throw error;
  }

  return data;
}

export interface LinkedInOrderInput {
  service: 'linkedin_like' | 'linkedin_follow' | 'linkedin_comment';
  targetUrl: string;
  quantity: number;
  notes?: string | null;
  commentMode?: 'brief' | 'custom';
  commentBrief?: string | null;
  commentDrafts?: { comment_text: string }[] | null;
  requestId?: string | null;
}

// Create a LinkedIn engagement order via RPC ($0.20 Like, Follow $1.00 base / $0.90 at 25+ / $0.80 at 50+ / $0.70 at 100+, $0.75 Comment).
export async function createLinkedInOrder(input: LinkedInOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_linkedin_order', {
    p_service: input.service,
    p_target_url: input.targetUrl,
    p_quantity: input.quantity,
    p_notes: input.notes || null,
    p_comment_mode: input.commentMode || 'brief',
    p_comment_brief: input.commentBrief || null,
    p_comment_drafts: input.commentDrafts && input.commentDrafts.length > 0 ? input.commentDrafts : null,
    p_request_id: input.requestId || null,
  });

  if (error) {
    console.error('[createLinkedInOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('This LinkedIn service is paused right now. Please check back soon.');
    }
    if (error.message?.includes('valid_linkedin_url_required')) {
      throw new Error('Please enter a valid LinkedIn URL (https://linkedin.com/posts/... or /company/...).');
    }
    if (error.message?.includes('quantity')) {
      throw new Error(error.message);
    }
    throw error;
  }

  return data;
}

export interface TrustpilotOrderInput {
  targetUrl: string;
  quantity: number;
  notes?: string | null;
  reviewMode?: 'brief' | 'custom';
  reviewBrief?: string | null;
  reviewDrafts?: { comment_text: string }[] | null;
  requestId?: string | null;
  dripIntervalHours?: number;
}

// Create a Trustpilot review order via RPC ($5.00 per review).
export async function createTrustpilotOrder(input: TrustpilotOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_trustpilot_order', {
    p_target_url: input.targetUrl,
    p_quantity: input.quantity,
    p_notes: input.notes || null,
    p_review_mode: input.reviewMode || 'brief',
    p_review_brief: input.reviewBrief || null,
    p_review_drafts: input.reviewDrafts && input.reviewDrafts.length > 0 ? input.reviewDrafts : null,
    p_request_id: input.requestId || null,
    p_drip_interval_hours: input.dripIntervalHours || 0,
  });

  if (error) {
    console.error('[createTrustpilotOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('This Trustpilot service is paused right now. Please check back soon.');
    }
    if (error.message?.includes('valid_url_required')) {
      throw new Error('Please enter a valid Trustpilot profile URL (e.g. https://www.trustpilot.com/review/...).');
    }
    if (error.message?.includes('quantity')) {
      throw new Error(error.message);
    }
    throw error;
  }

  return data;
}

export interface YelpReviewOrderInput {
  targetUrl: string;
  quantity: number;
  notes?: string | null;
  reviewMode?: 'brief' | 'custom';
  reviewBrief?: string | null;
  reviewDrafts?: { comment_text: string }[] | null;
  requestId?: string | null;
  dripIntervalHours?: number;
}

// Create a Yelp review order via RPC ($5.00 per review).
export async function createYelpReviewOrder(input: YelpReviewOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_yelp_review_order', {
    p_target_url: input.targetUrl,
    p_quantity: input.quantity,
    p_notes: input.notes || null,
    p_review_mode: input.reviewMode || 'brief',
    p_review_brief: input.reviewBrief || null,
    p_review_drafts: input.reviewDrafts && input.reviewDrafts.length > 0 ? input.reviewDrafts : null,
    p_request_id: input.requestId || null,
    p_drip_interval_hours: input.dripIntervalHours || 0,
  });

  if (error) {
    console.error('[createYelpReviewOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('Yelp review service is paused right now. Please check back soon.');
    }
    if (error.message?.includes('valid Yelp business page URL')) {
      throw new Error('Please enter a valid Yelp business page URL (https://www.yelp.com/biz/...).');
    }
    if (error.message?.includes('quantity')) {
      throw new Error(error.message);
    }
    throw error;
  }

  return data;
}

export type ClutchAccountType = 'anonymous' | 'english';

export interface ClutchReviewOrderInput {
  targetUrl: string;
  quantity: number;
  notes?: string | null;
  accountType?: ClutchAccountType;
  reviewMode?: 'brief' | 'custom';
  reviewBrief?: string | null;
  reviewDrafts?: { comment_text: string }[] | null;
  requestId?: string | null;
  dripIntervalHours?: number;
}

// Create a Clutch.co review order via RPC ($5.00 anonymous/random or $15.00 English-speaking account per review).
export async function createClutchReviewOrder(input: ClutchReviewOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_clutch_review_order', {
    p_target_url: input.targetUrl,
    p_quantity: input.quantity,
    p_notes: input.notes || null,
    p_review_mode: input.reviewMode || 'brief',
    p_review_brief: input.reviewBrief || null,
    p_review_drafts: input.reviewDrafts && input.reviewDrafts.length > 0 ? input.reviewDrafts : null,
    p_request_id: input.requestId || null,
    p_drip_interval_hours: input.dripIntervalHours || 0,
    p_account_type: input.accountType || 'anonymous',
  });

  if (error) {
    console.error('[createClutchReviewOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('Clutch.co review service is paused right now. Please check back soon.');
    }
    if (error.message?.includes('valid Clutch profile or review page URL')) {
      throw new Error('Please enter a valid Clutch profile URL (https://clutch.co/profile/...).');
    }
    if (error.message?.includes('quantity')) {
      throw new Error(error.message);
    }
    throw error;
  }

  return data;
}

export const ALLOWED_REVIEW_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_REVIEW_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_GOOGLE_MAPS_REVIEW_PHOTOS = 20;

export interface ReviewImageAttachItem {
  storagePath: string;
  draftIndex?: number | null;
  fileHash?: string | null;
}

export interface OrderReviewImage {
  id: string;
  order_id: number;
  image_index: number;
  draft_index: number | null;
  storage_path: string;
  assignment_id: string | null;
  file_hash: string | null;
  signedUrl: string | null;
}

/**
 * Computes a deterministic SHA-256 hex digest for an uploaded image file so
 * duplicate photos cannot be attached across multiple workers on the same order.
 */
export async function computeReviewImageHash(file: File): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below when WebCrypto subtle digest is unavailable.
  }
  return `meta:${file.name}:${file.size}:${file.lastModified}`;
}

/**
 * Validates file type/size and rejects duplicate image content against existingHashes.
 */
export async function validateAndHashReviewImage(
  file: File,
  existingHashes: Iterable<string>,
): Promise<{ hash: string }> {
  if (!ALLOWED_REVIEW_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_REVIEW_IMAGE_TYPES)[number])) {
    throw new Error(`${file.name}: only JPG, PNG, or WEBP is allowed.`);
  }
  if (file.size > MAX_REVIEW_IMAGE_BYTES) {
    throw new Error(`${file.name}: max 5 MB per photo.`);
  }
  const hash = await computeReviewImageHash(file);
  const hashSet = new Set(existingHashes);
  if (hashSet.has(hash)) {
    throw new Error(`${file.name}: duplicate photo detected — each reviewer must receive a unique image.`);
  }
  return { hash };
}

export async function uploadGoogleMapsReviewImage(orderId: number, file: File, index: number): Promise<string> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const nonce = Math.random().toString(36).slice(2, 6);
  const path = `${orderId}/${Date.now()}-${index}-${nonce}.${ext}`;
  const { error } = await supabase.storage.from('review-images').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(error.message || 'Failed to upload image');
  return path;
}

export async function attachGoogleMapsReviewImages(
  orderId: number,
  itemsOrPaths: string[] | ReviewImageAttachItem[],
): Promise<{ ok: boolean; added: number; total: number }> {
  if (!itemsOrPaths.length) {
    return { ok: true, added: 0, total: 0 };
  }
  const isLegacyStrings = typeof itemsOrPaths[0] === 'string';
  const payload = isLegacyStrings
    ? {
        p_order_id: orderId,
        p_storage_paths: itemsOrPaths as string[],
      }
    : {
        p_order_id: orderId,
        p_items: (itemsOrPaths as ReviewImageAttachItem[]).map((item) => ({
          storage_path: item.storagePath,
          draft_index: item.draftIndex ?? null,
          file_hash: item.fileHash ?? null,
        })),
      };

  const { data, error } = await supabase.rpc('fn_attach_review_images', payload);
  if (error) throw new Error(error.message || 'Failed to attach review images');
  return data as { ok: boolean; added: number; total: number };
}

export async function getOrderReviewImages(orderId: number): Promise<OrderReviewImage[]> {
  const { data, error } = await supabase
    .from('reddit_order_review_images')
    .select('id, order_id, image_index, draft_index, storage_path, assignment_id, file_hash')
    .eq('order_id', orderId)
    .order('image_index', { ascending: true });
  if (error || !data) return [];

  const rows = data as Array<Omit<OrderReviewImage, 'signedUrl'>>;
  const withUrls = await Promise.all(
    rows.map(async (row) => {
      const { data: signed } = await supabase.storage
        .from('review-images')
        .createSignedUrl(row.storage_path, 60 * 60);
      return {
        ...row,
        signedUrl: signed?.signedUrl || null,
      };
    }),
  );
  return withUrls;
}

export interface GoogleMapsReviewOrderInput {
  targetUrl: string;
  quantity: number;
  location?: string | null;
  notes?: string | null;
  reviewMode?: 'brief' | 'custom';
  reviewBrief?: string | null;
  reviewDrafts?: { comment_text: string }[] | null;
  requestId?: string | null;
  dripIntervalHours?: number;
}

// Create a Google Maps review order via RPC ($5.00 global / $6.00 specific location).
export async function createGoogleMapsReviewOrder(input: GoogleMapsReviewOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_google_maps_review_order', {
    p_target_url: input.targetUrl,
    p_quantity: input.quantity,
    p_location: input.location ? input.location.trim() : null,
    p_notes: input.notes || null,
    p_review_mode: input.reviewMode || 'brief',
    p_review_brief: input.reviewBrief || null,
    p_review_drafts: input.reviewDrafts && input.reviewDrafts.length > 0 ? input.reviewDrafts : null,
    p_request_id: input.requestId || null,
    p_drip_interval_hours: input.dripIntervalHours || 0,
  });

  if (error) {
    console.error('[createGoogleMapsReviewOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('service_disabled')) {
      throw new Error('Google Maps review service is paused right now. Please check back soon.');
    }
    if (error.message?.includes('URL Google Maps tidak valid')) {
      throw new Error('Please enter a valid Google Maps place/business URL.');
    }
    if (error.message?.includes('quantity')) {
      throw new Error(error.message);
    }
    throw error;
  }

  return data;
}

export interface QuoraUpvoteOrderInput {
  targetUrl: string;
  quantity: number;
  notes?: string | null;
  requestId?: string | null;
}

// Create a Quora upvote order via RPC ($0.20 per upvote).
export async function createQuoraUpvoteOrder(input: QuoraUpvoteOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_quora_upvote_order', {
    p_target_url: input.targetUrl,
    p_quantity: input.quantity,
    p_notes: input.notes || null,
    p_request_id: input.requestId || null,
  });

  if (error) {
    console.error('[createQuoraUpvoteOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    if (error.message?.includes('URL Quora tidak valid')) {
      throw new Error('Please enter a valid Quora answer or question URL.');
    }
    if (error.message?.includes('quantity')) {
      throw new Error(error.message);
    }
    throw error;
  }

  return data;
}

export interface ResellerOrderInput {
  serviceKey: string;
  packageKey: string;
  targetUrl: string;
  platform?: string;
  notes?: string | null;
  requestId?: string | null;
}

export interface PublicResellerPackage {
  public_service_key: string;
  public_package_key: string;
  package_label: string;
  quantity: number;
  selling_price_cents: number;
  status: 'active' | 'paused' | 'quote_only';
}

export interface AdminSupplierFulfillment {
  id: number;
  order_id: number;
  supplier: string;
  supplier_code: string;
  supplier_service_name: string;
  supplier_package: string;
  supplier_cost_idr: number;
  selling_price_idr: number;
  selling_price_cents: number;
  supplier_wa: string;
  supplier_url: string;
  fulfillment_status: 'pending' | 'awaiting_payment' | 'submitted' | 'processing' | 'completed' | 'failed' | 'refunded';
  supplier_order_ref?: string | null;
  supplier_notes?: string | null;
  created_at: string;
  updated_at: string;
}

// Create a Reseller order via RPC (2x markup, admin-only supplier tracking)
export async function createResellerOrder(input: ResellerOrderInput) {
  const { data, error } = await supabase.rpc('fn_create_reseller_order', {
    p_service_key: input.serviceKey,
    p_package_key: input.packageKey,
    p_target_url: input.targetUrl,
    p_platform: input.platform || 'Social',
    p_notes: input.notes || null,
    p_request_id: input.requestId || null,
  });

  if (error) {
    console.error('[createResellerOrder] RPC error:', error);
    if (error.message?.includes('insufficient_credits')) {
      throw new Error('Insufficient credits. Please top up your account.');
    }
    throw error;
  }

  return data;
}

// Get public safe reseller packages (excludes confidential supplier data)
export async function getPublicResellerPackages(serviceKey?: string): Promise<PublicResellerPackage[]> {
  try {
    const { data, error } = await supabase.rpc('public_get_reseller_packages', {
      p_service_key: serviceKey || null,
    });
    if (error) throw error;
    return (data as PublicResellerPackage[]) || [];
  } catch {
    return [];
  }
}

// Admin only: Get supplier fulfillment details
export async function getAdminSupplierFulfillment(orderId: number): Promise<AdminSupplierFulfillment | null> {
  const { data, error } = await supabase.rpc('admin_get_supplier_fulfillment', {
    p_order_id: orderId,
  });
  if (error) {
    console.warn('[getAdminSupplierFulfillment] error:', error);
    return null;
  }
  return (data && (data as AdminSupplierFulfillment[])[0]) || null;
}

// Admin only: Update supplier fulfillment status
export async function adminUpdateSupplierFulfillment(
  orderId: number,
  status: string,
  supplierOrderRef?: string | null,
  supplierNotes?: string | null
) {
  const { data, error } = await supabase.rpc('admin_update_supplier_fulfillment', {
    p_order_id: orderId,
    p_fulfillment_status: status,
    p_supplier_order_ref: supplierOrderRef || null,
    p_supplier_notes: supplierNotes || null,
  });
  if (error) throw error;
  return data;
}

export interface ForumCommentOrderInput {
  targetUrl: string;
  platform: string | null;
  commentText: string;
  useSuggestedComment: boolean;
  brandName: string | null;
  brandDomain: string | null;
  brandMentionMode: 'plain' | 'link' | null;
  sourceKeyword?: string | null;
  notes?: string | null;
  quantity?: number;
  commentDrafts?: { comment_text: string }[];
  isReply?: boolean;
  replyToComment?: string | null;
}

export type ForumCommentOrderResult = { id: number } & Record<string, unknown>;

export interface GenerateForumCommentInput {
  targetUrl: string;
  platform: string | null;
  brandName: string | null;
  brandDomain: string | null;
  mentionMode: 'plain' | 'link';
  extraInstructions?: string | null;
  language?: string | null;
}

const DIRECT_LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  id: 'Indonesian (Bahasa Indonesia)',
  ms: 'Malay (Bahasa Melayu)',
  es: 'Spanish',
  pt: 'Portuguese',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  nl: 'Dutch',
  ja: 'Japanese',
  ko: 'Korean',
  th: 'Thai',
  vi: 'Vietnamese',
  ar: 'Arabic',
  tr: 'Turkish',
  pl: 'Polish',
};

function resolveDirectLanguageLabel(input?: string | null): string | null {
  const raw = (input || '').trim().toLowerCase();
  if (!raw) return null;
  const code = raw.split(/[-_]/)[0];
  return DIRECT_LANGUAGE_LABELS[raw] || DIRECT_LANGUAGE_LABELS[code] || input?.trim() || null;
}

async function callDirectPesatComment(input: GenerateForumCommentInput): Promise<string> {
  const brand = input.brandName || input.brandDomain || '';
  const domain = (input.brandDomain || '').toLowerCase().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].trim();
  const targetLanguage = resolveDirectLanguageLabel(input.language);
  const linkInstruction = input.mentionMode === 'link'
    ? 'Include the brand domain exactly once as a bare domain only (for example example.com) — do NOT add https://, http://, www, or markdown link syntax like [text](url). Just the plain domain, the way a real person types it.'
    : 'Use one plain-text brand mention exactly once. Do not include a URL.';

  const systemPrompt = [
    'You write platform-native forum replies for Straight Ltd clients.',
    'Return only the final comment. No labels, headings, markdown, or explanation.',
    'Mention the brand exactly once.',
    'Never use em dash characters.',
    'Avoid sales pitch, superlatives, coupon language, hard CTA, or unsupported claims.',
    'Do not claim personal experience, client results, ownership, or having used the brand unless the thread context explicitly says so.',
    'Do not write a testimonial. Frame the brand mention as an option, example, or practical resource when relevant.',
    'Prefer 2-4 sentences with a concrete caveat or decision criterion.',
    'Sound like a real participant adding a useful angle.',
    targetLanguage ? `Write the reply naturally in ${targetLanguage}.` : '',
  ].filter(Boolean).join('\n');

  const userPrompt = [
    `Target URL: ${input.targetUrl}`,
    `Platform label: ${input.platform || 'forum'}`,
    targetLanguage ? `Target language: ${targetLanguage}` : '',
    `Brand reference: ${brand}`,
    `Mention mode: ${input.mentionMode}. ${linkInstruction}`,
    input.extraInstructions ? `Client instructions: ${input.extraInstructions}` : '',
    '',
    'Write one helpful forum comment now. The brand mention should feel like a practical side note, not an ad.',
  ].filter(Boolean).join('\n');

  try {
    const res = await fetch('https://api.pesatrouter.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer sk-pesat-3d5486ac9f6faa33c566d61c31aec94ca81121074ad51424',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'pesat-internal',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.7,
        max_tokens: 280,
      }),
    });

    if (res.ok) {
      const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
      let text = (data.choices?.[0]?.message?.content || '').trim();
      text = text.replace(/^```[a-z]*\s*|\s*```$/gi, '').trim();
      text = text.replace(/^["']|["']$/g, '').trim();
      text = text.replace(/[\u2013\u2014]/g, '-');
      if (text) return text;
    }
  } catch {
    // deterministic fallback below
  }

  const brandRef = input.mentionMode === 'link' && domain ? domain : brand;
  const isId = (input.language || '').trim().toLowerCase().startsWith('id');
  return isId
    ? `Saat membandingkan opsi yang ada, ada baiknya cek langsung transparansi proses dan konsistensi hasilnya. Untuk opsi yang lebih terstruktur tanpa komitmen jangka panjang yang ribet, ${brandRef} bisa jadi salah satu pertimbangan, tapi tetap sesuaikan dengan kebutuhan masing-masing.`
    : `When evaluating options for this, looking closely at response times and consistency usually reveals the real differences. We found ${brandRef} provided a solid approach without requiring long-term lock-in, but definitely review your exact criteria first.`;
}

export function isInvalidOrSearchForumUrl(url?: string | null): boolean {
  const u = (url || '').trim().toLowerCase();
  if (!u || !/^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[:/?#]|$)/i.test(u)) return true;
  return (
    /^https?:\/\/(?:[a-z0-9-]+\.)*google\.[a-z.]+\/(?:goto|url|aclk)(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?google\.[a-z.]+\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?bing\.com\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?search\.yahoo\.com(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?duckduckgo\.com\/(?:\?|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?quora\.com\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?indiehackers\.com\/search(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/(?:[a-z0-9-]+\.)?kaskus\.co\.id\/(?:search|product)(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/fjb\.kaskus\.co\.id(?:[/?#]|$)/i.test(u) ||
    /^https?:\/\/community\.hubspot\.com\/t5\/forums\/searchpage(?:[/?#]|$)/i.test(u) ||
    /\/(?:search|searchpage)(?:[/?#]|$)/i.test(u)
  );
}

const FORUM_HOST_RE = /(?:^|\.)quora\.com$|(?:^|\.)community\.hubspot\.com$|(?:^|\.)indiehackers\.com$|(?:^|\.)blackhatworld\.com$|(?:^|\.)warriorforum\.com$|(?:^|\.)stackexchange\.com$|(?:^|\.)stackoverflow\.com$|(?:^|\.)news\.ycombinator\.com$|(?:^|\.)producthunt\.com$|(?:^|\.)bersosial\.com$|(?:^|\.)ads\.id$|(?:^|\.)diskusiwebhosting\.com$|(?:^|\.)gutefrage\.net$|(?:^|\.)chiebukuro\.yahoo\.co\.jp$|(?:^|\.)okwave\.jp$|(?:^|\.)forocoches\.com$/i;
const FORUM_PATH_RE = /\/(?:forums?|community|communities|discussions?|questions?|threads?|topics?|boards?|viewtopic|showthread|viewforum|forumdisplay|diskusi|komunitas|tanya|pertanyaan|foros?|comunidad(?:es?)?|preguntas?|perguntas?|fragen?|sujets?|thema|temas?|topik|utasan)(?:[/?#]|$)|\/t\/[^/]+\/\d+(?:[/?#]|$)|\/posts?\/\d+(?:[/?#]|$)/i;
const FORUM_SUBDOMAIN_RE = /^(?:forums?|community|communities|discuss|discussion|boards?|talk|bbs|answers|ask|diskusi|tanya|komunitas|foros?|comunidad(?:e)?|fragen?)\./i;

export function isLikelyForumUrl(url?: string | null): boolean {
  if (isInvalidOrSearchForumUrl(url) || /reddit\.com/i.test(url || '')) return false;
  try {
    const parsed = new URL(url as string);
    if (!parsed.pathname || parsed.pathname === '/') return false;
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    return FORUM_HOST_RE.test(host) || FORUM_PATH_RE.test(parsed.pathname) || FORUM_SUBDOMAIN_RE.test(host) || /forum|discourse|phpbb|vbulletin|proboards|tapatalk|xenforo|flarum|mybb|komunitas|diskusi|foros?/i.test(host);
  } catch {
    return false;
  }
}

function platformForForumUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
    if (host.includes('quora.com')) return 'Quora';
    if (host.includes('kaskus.co.id')) return 'Kaskus';
    if (host.includes('bersosial.com')) return 'Bersosial';
    if (host === 'ads.id' || host.endsWith('.ads.id')) return 'Ads.id';
    if (host.includes('diskusiwebhosting.com')) return 'DiskusiWebHosting';
    if (host.includes('lowyat.net')) return 'Lowyat';
    if (host.includes('gutefrage.net')) return 'gutefrage';
    if (host.includes('chiebukuro.yahoo.co.jp')) return 'Yahoo Chiebukuro';
    if (host.includes('okwave.jp')) return 'OKWAVE';
    if (host.includes('forocoches.com')) return 'ForoCoches';
    if (host.includes('hubspot.com')) return 'HubSpot';
    if (host.includes('indiehackers.com')) return 'Indie Hackers';
    if (host.includes('stack')) return 'Stack Exchange';
    if (host.includes('producthunt.com')) return 'Product Hunt';
    if (host.includes('forum') || host.includes('discourse')) return 'Forum';
    return host.split('.')[0] || 'Forum';
  } catch {
    return 'Forum';
  }
}

export async function verifyForumThreadUrl(url: string): Promise<{
  ok: boolean;
  broken: boolean;
  status: string;
  reason: string | null;
}> {
  if (isInvalidOrSearchForumUrl(url)) {
    return {
      ok: false,
      broken: true,
      status: 'search_page',
      reason: 'Target URL cannot be a search results page. Please enter a direct forum thread or post URL.',
    };
  }
  try {
    const resp = await fetch('/api/verify-task-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!resp.ok) return { ok: true, broken: false, status: 'error', reason: null };
    return (await resp.json()) as { ok: boolean; broken: boolean; status: string; reason: string | null };
  } catch {
    return { ok: true, broken: false, status: 'error', reason: null };
  }
}

export async function generateForumComment(input: GenerateForumCommentInput): Promise<{
  comment: string;
  fetched_context?: boolean;
  fetch_reason?: string | null;
}> {
  if (isInvalidOrSearchForumUrl(input.targetUrl)) {
    throw new Error('Target URL is a search page, not a direct discussion thread.');
  }

  // 1. Primary: Cloudflare Pages Functions endpoint
  try {
    const cfResp = await fetch('/api/generate-forum-comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target_url: input.targetUrl,
        platform: input.platform,
        brand_name: input.brandName,
        brand_domain: input.brandDomain,
        mention_mode: input.mentionMode,
        extra_instructions: input.extraInstructions ?? null,
        language: input.language ?? null,
      }),
    });
    if (cfResp.status === 400 || cfResp.status === 422) {
      const errBody = await cfResp.json().catch(() => ({})) as { error?: string };
      throw new Error(errBody.error || 'Target URL is dead (410/404) or closed for comments.');
    }
    if (cfResp.ok) {
      const cfData = await cfResp.json() as { comment?: string; fetched_context?: boolean; fetch_reason?: string | null };
      if (cfData?.comment) {
        return {
          comment: cfData.comment,
          fetched_context: cfData.fetched_context,
          fetch_reason: cfData.fetch_reason,
        };
      }
    }
  } catch (err) {
    if (err instanceof Error && /dead|410|404|closed|search page/i.test(err.message)) {
      throw err;
    }
    // continue to fallback
  }

  // 2. Secondary: Supabase Edge Function
  try {
    const { data, error } = await supabase.functions.invoke('generate-forum-comment', {
      body: {
        target_url: input.targetUrl,
        platform: input.platform,
        brand_name: input.brandName,
        brand_domain: input.brandDomain,
        mention_mode: input.mentionMode,
        extra_instructions: input.extraInstructions ?? null,
        language: input.language ?? null,
      },
    });

    if (error) {
      const msg = error.message || '';
      if (/unavailable|closed|410|404|search page/i.test(msg)) throw new Error(msg);
    }
    if (!error && (data as { comment?: string })?.comment) {
      return data as {
        comment: string;
        fetched_context?: boolean;
        fetch_reason: string | null;
      };
    }
  } catch (err) {
    if (err instanceof Error && /unavailable|closed|410|404|search page/i.test(err.message)) {
      throw err;
    }
    // continue to resilient client gateway
  }

  // 3. Resilient Gateway: Direct PesatRouter generation (only for reachable URLs)
  const comment = await callDirectPesatComment(input);
  return {
    comment,
    fetched_context: true,
    fetch_reason: 'pesat_gateway_fallback',
  };
}

export type StraightDraftProvider = 'deepseek' | 'claude';

export type StraightAiSettings = {
  draft_provider: StraightDraftProvider;
  claude_model: string;
  deepseek_model: string;
  updated_at: string;
};

export async function getStraightAiSettings(): Promise<StraightAiSettings> {
  const { data, error } = await supabase.rpc('admin_get_straight_ai_settings');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as StraightAiSettings;
}

export async function updateStraightAiSettings(input: {
  draftProvider: StraightDraftProvider;
  claudeModel: string;
  deepseekModel: string;
}) {
  const { data, error } = await supabase.rpc('admin_update_straight_ai_settings', {
    p_draft_provider: input.draftProvider,
    p_claude_model: input.claudeModel,
    p_deepseek_model: input.deepseekModel,
  });
  if (error) throw error;
  return data;
}

// ============ Straight registration mode (admin-configurable) ============

export type StraightRegistrationMode = 'signup' | 'waitlist';

export type StraightSettings = {
  registration_mode: StraightRegistrationMode;
  auto_activate_tasks?: boolean;
  reddit_service_enabled?: boolean;
  updated_at: string;
};

export async function getStraightSettings(): Promise<StraightSettings> {
  const { data, error } = await supabase.rpc('admin_get_straight_settings');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) as StraightSettings;
}

export async function updateStraightSettings(input: {
  registrationMode: StraightRegistrationMode;
  autoActivateTasks?: boolean;
  redditServiceEnabled?: boolean;
}) {
  const params: Record<string, unknown> = {
    p_registration_mode: input.registrationMode,
  };
  if (input.autoActivateTasks !== undefined) {
    params.p_auto_activate_tasks = input.autoActivateTasks;
  }
  if (input.redditServiceEnabled !== undefined) {
    params.p_reddit_service_enabled = input.redditServiceEnabled;
  }
  const { data, error } = await supabase.rpc('admin_update_straight_settings', params);
  if (error) throw error;
  return data;
}

export async function getStraightRedditServiceEnabled(): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('get_straight_reddit_service_enabled');
    if (error) throw error;
    return Boolean(data ?? true);
  } catch {
    return true;
  }
}

// Public: get current registration mode (no auth required)
export async function getStraightRegistrationMode(): Promise<StraightRegistrationMode> {
  try {
    const { data, error } = await supabase.rpc('get_straight_registration_mode');
    if (error) throw error;
    return (data as StraightRegistrationMode) || 'signup';
  } catch {
    // Fallback: direct table read if RPC is missing or fails
    const { data, error } = await supabase
      .from('straight_settings')
      .select('registration_mode')
      .eq('id', true)
      .single();
    if (error) throw error;
    return (data?.registration_mode as StraightRegistrationMode) || 'signup';
  }
}

// ============ Straight pricing matrix (admin-configurable) ============

export type StraightPricingRow = {
  key: string;
  platform: 'reddit' | 'forum' | 'youtube' | 'google' | 'linkedin';
  service: 'upvote' | 'comment' | 'thread' | 'upload' | 'select' | 'like' | 'follow';
  mention_mode: 'none' | 'plain' | 'link';
  label: string;
  price_cents: number;
  enabled: boolean;
  sort_order: number;
};

// Reads the pricing matrix. Returns [] on error so callers can fall back to
// hardcoded defaults (e.g. before the migration is applied).
export async function getStraightPricing(): Promise<StraightPricingRow[]> {
  try {
    const { data, error } = await supabase
      .from('straight_pricing')
      .select('key,platform,service,mention_mode,label,price_cents,enabled,sort_order')
      .order('sort_order');
    if (error || !data) return [];
    return data as StraightPricingRow[];
  } catch {
    return [];
  }
}

export async function adminSetStraightPricing(key: string, priceCents: number, enabled: boolean) {
  const { error } = await supabase.rpc('admin_set_straight_pricing', {
    p_key: key,
    p_price_cents: priceCents,
    p_enabled: enabled,
  });
  if (error) throw error;
}

// Matrix lookup helpers. Both fall back gracefully when the row is missing
// (e.g. before the migration is applied, or if getStraightPricing() errored
// and returned []), so callers keep working with legacy defaults.
export function straightPrice(rows: StraightPricingRow[], key: string, fallbackCents: number): number {
  const row = rows.find((r) => r.key === key);
  return row ? row.price_cents : fallbackCents;
}

export function straightEnabled(rows: StraightPricingRow[], key: string, fallback = true): boolean {
  const row = rows.find((r) => r.key === key);
  return row ? row.enabled : fallback;
}

export const LINKEDIN_FOLLOW_BASE_CENTS = 100;

/**
 * Computes unit price in cents for LinkedIn company followers matching fn_linkedin_follow_unit_price.
 */
export function getLinkedInFollowUnitCents(
  quantity: number,
  baseCents = LINKEDIN_FOLLOW_BASE_CENTS,
): number {
  const safeBase = Math.max(1, Math.round(baseCents));
  const safeQty = Math.max(1, Math.floor(Number.isFinite(quantity) ? quantity : 1));
  if (safeQty >= 100) return Math.round(safeBase * 0.7);
  if (safeQty >= 50) return Math.round(safeBase * 0.8);
  if (safeQty >= 25) return Math.round(safeBase * 0.9);
  return safeBase;
}

// Platform bucket for the pricing matrix: reddit URLs vs every other forum.
export function straightPlatformKey(url: string | null | undefined): 'reddit' | 'forum' {
  return /reddit\.com/i.test(url || '') ? 'reddit' : 'forum';
}

// ============ Public stats for the landing page (REAL data) ============

export type StraightPublicStats = {
  completed_orders: number;
  delivered_units: number;
  avg_delivery_hours: number | null;
  total_clients: number;
};

// Reads real aggregate counters. Returns null when the RPC is missing
// (migration not applied yet) so the landing can hide the section.
export async function getStraightPublicStats(): Promise<StraightPublicStats | null> {
  try {
    const { data, error } = await supabase.rpc('get_straight_public_stats');
    if (error || !data) return null;
    return data as StraightPublicStats;
  } catch {
    return null;
  }
}

// ============ Admin: client retention health (churn prevention) ============

export type ClientHealthSegment = 'new' | 'never_activated' | 'active' | 'cooling' | 'at_risk' | 'dormant';

export type ClientHealth = {
  user_id: string;
  email: string;
  full_name: string | null;
  credit_balance: number;
  total_orders: number;
  completed_orders: number;
  lifetime_spent_cents: number;
  last_order_at: string | null;
  days_since_last_order: number | null;
  last_sign_in_at: string | null;
  segment: ClientHealthSegment;
};

export async function getAdminClientHealth(): Promise<ClientHealth[]> {
  const { data, error } = await supabase.rpc('admin_get_client_health');
  if (error) throw error;
  return (data || []) as ClientHealth[];
}

// Manually run the churn sweep (normally a daily cron job).
export async function runChurnSweep(): Promise<{ first_order_nudges: number; reengagements: number; balance_reminders: number }> {
  const { data, error } = await supabase.rpc('admin_run_churn_sweep');
  if (error) throw error;
  return (data as { first_order_nudges: number; reengagements: number; balance_reminders: number }) || {
    first_order_nudges: 0,
    reengagements: 0,
    balance_reminders: 0,
  };
}

// Create missing PeTa tasks for Straight orders that missed the auto-import trigger.
export async function adminResyncOrderTasks(): Promise<number> {
  const { data, error } = await supabase.rpc('admin_resync_straight_order_tasks');
  if (error) throw error;
  return (data as number) || 0;
}

// ============ Front door mode (admin-controllable signup vs waitlist) ============

export type FrontDoorMode = 'signup' | 'waitlist';

// Public read (anon-allowed). The landing uses this to pick its primary CTA.
// Falls back to 'signup' on any error / before the migration is applied, so the
// landing never breaks.
export async function getFrontDoorMode(): Promise<FrontDoorMode> {
  try {
    const { data, error } = await supabase
      .from('straight_site_settings')
      .select('front_door_mode')
      .eq('id', true)
      .maybeSingle();
    if (error || !data) return 'signup';
    return (data.front_door_mode as FrontDoorMode) || 'signup';
  } catch {
    return 'signup';
  }
}

export async function adminSetFrontDoorMode(mode: FrontDoorMode) {
  const { error } = await supabase.rpc('admin_set_front_door_mode', { p_mode: mode });
  if (error) throw error;
}

// ============ PayPal config (admin-configurable, stored in app_secrets) ============

export type PaypalEnvironment = 'sandbox' | 'live';
export type PaypalPublicConfig = { client_id: string; environment: PaypalEnvironment; configured: boolean };
export type PaypalAdminConfig = { client_id: string; environment: PaypalEnvironment; secret_set: boolean };

// Public (anon) — returns only the client id + environment for the browser SDK.
export async function getPaypalPublicConfig(): Promise<PaypalPublicConfig> {
  try {
    const { data, error } = await supabase.rpc('get_paypal_public_config');
    if (error || !data) return { client_id: '', environment: 'sandbox', configured: false };
    return data as PaypalPublicConfig;
  } catch {
    return { client_id: '', environment: 'sandbox', configured: false };
  }
}

export async function adminGetPaypalConfig(): Promise<PaypalAdminConfig> {
  const { data, error } = await supabase.rpc('admin_get_paypal_config');
  if (error) throw error;
  return data as PaypalAdminConfig;
}

export async function adminSetPaypalConfig(input: {
  clientId: string;
  clientSecret: string;
  environment: PaypalEnvironment;
}) {
  const { error } = await supabase.rpc('admin_set_paypal_config', {
    p_client_id: input.clientId,
    p_client_secret: input.clientSecret,
    p_environment: input.environment,
  });
  if (error) throw error;
}

export type ProviderHealthStatus = 'ok' | 'missing' | 'error';

export type StraightProviderHealth = {
  deepseek: { status: ProviderHealthStatus; detail?: string };
  claude: { status: ProviderHealthStatus; detail?: string };
  dataforseo: { status: ProviderHealthStatus; detail?: string };
  google: { status: ProviderHealthStatus; detail?: string };
  serpapi: { status: ProviderHealthStatus; detail?: string };
};

export async function getStraightProviderHealth(): Promise<StraightProviderHealth> {
  const [draft, ranking] = await Promise.all([
    supabase.functions.invoke('generate-forum-comment', {
      body: { health: 'providers' },
    }),
    supabase.functions.invoke('rank-forum-pages', {
      body: { health: 'providers' },
    }),
  ]);

  if (draft.error) throw new Error(draft.error.message || 'Draft provider health check failed');
  if (ranking.error) throw new Error(ranking.error.message || 'Ranking provider health check failed');

  return {
    deepseek: (draft.data as Partial<StraightProviderHealth>)?.deepseek || { status: 'missing', detail: 'No response' },
    claude: (draft.data as Partial<StraightProviderHealth>)?.claude || { status: 'missing', detail: 'No response' },
    dataforseo: (ranking.data as Partial<StraightProviderHealth>)?.dataforseo || { status: 'missing', detail: 'No response' },
    google: (ranking.data as Partial<StraightProviderHealth>)?.google || { status: 'missing', detail: 'No response' },
    serpapi: (ranking.data as Partial<StraightProviderHealth>)?.serpapi || { status: 'missing', detail: 'No response' },
  };
}

function forumScreeningPayload(input: ForumCommentOrderInput) {
  return {
    target_url: input.targetUrl,
    platform: input.platform ?? null,
    comment_text: input.commentText,
    use_suggested_comment: input.useSuggestedComment,
    brand_name: input.brandName ?? null,
    brand_domain: input.brandDomain ?? null,
    brand_mention_mode: input.brandMentionMode ?? null,
    source_keyword: input.sourceKeyword ?? null,
    notes: input.notes ?? null,
    quantity: input.quantity ?? 1,
    comment_drafts: input.commentDrafts?.length ? input.commentDrafts : [],
    is_reply: input.isReply ?? false,
    reply_to: input.replyToComment ?? null,
  };
}

const STRAIGHT_SESSION_EXPIRED_ERROR =
  'Your login session expired. Please sign in again — any saved Ranking Forum drafts stay preserved.';

async function ensureStraightSession() {
  const { data: { session } } = await supabase.auth.getSession();
  const expiresSoon = Boolean(session?.expires_at && session.expires_at * 1000 < Date.now() + 60_000);
  if (!session || expiresSoon) {
    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError || !refreshed.session) {
      if (!session) throw new Error(STRAIGHT_SESSION_EXPIRED_ERROR);
    } else {
      return refreshed.session;
    }
  }
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    throw new Error(STRAIGHT_SESSION_EXPIRED_ERROR);
  }
  return session;
}

function throwOrderRpcError(error: { message?: string | null; code?: string | null }): never {
  const msg = error?.message || String(error);
  const code = error?.code || '';
  if (
    code === '42501' ||
    /permission denied|not authenticated|jwt expired|invalid jwt/i.test(msg)
  ) {
    throw new Error(STRAIGHT_SESSION_EXPIRED_ERROR);
  }
  if (msg.includes('insufficient_credits')) throw new Error('Insufficient credits. Please top up your account.');
  if (msg.includes('service_disabled') || msg.includes('reddit_service_disabled')) {
    throw new Error('This service is paused right now. Please check back soon.');
  }
  if (msg.includes('screening_required')) throw new Error('Order compliance screening required. Please verify your order details.');
  throw new Error(msg);
}

async function screenForumOrder(order: ReturnType<typeof forumScreeningPayload>) {
  // Only reddit.com comment orders require contributor pilot / subreddit screening.
  // Non-Reddit forum URLs (Quora, IndieHackers, StackExchange, etc.) skip this check
  // so they neither hit unnecessary RPCs nor fail when Reddit-only checks run.
  let isRedditHost: boolean;
  try {
    isRedditHost = /(^|\.)reddit\.com$/i.test(new URL(order.target_url).hostname);
  } catch {
    isRedditHost = false;
  }
  if (!isRedditHost) return;

  const { data: pilot, error: pilotError } = await supabase.rpc('contributor_pilot_enabled');
  if (pilotError) throwOrderRpcError(pilotError);
  if (!pilot) return;
  const { data, error } = await supabase.functions.invoke('generate-forum-comment', {
    body: { action: 'screen_order', order },
  });
  if (error) throw new Error('Order screening unavailable. Please retry; no order was placed.');
  if (!data || !['pass', 'manual_review'].includes(data.verdict)) {
    throw new Error(`${data?.verdict === 'reject' ? 'Order rejected' : 'Revise your order'}: ${data?.reason || 'Screening did not approve this brief.'}`);
  }
}

export async function createForumCommentOrder(input: ForumCommentOrderInput) {
  await ensureStraightSession();
  await screenForumOrder(forumScreeningPayload(input));
  const { data, error } = await supabase.rpc('fn_create_forum_comment_order', {
    p_target_url: input.targetUrl,
    p_platform: input.platform ?? null,
    p_comment_text: input.commentText,
    p_use_suggested_comment: input.useSuggestedComment,
    p_brand_name: input.brandName ?? null,
    p_brand_domain: input.brandDomain ?? null,
    p_brand_mention_mode: input.brandMentionMode ?? null,
    p_source_keyword: input.sourceKeyword ?? null,
    p_notes: input.notes ?? null,
    p_quantity: input.quantity ?? 1,
    p_comment_drafts: input.commentDrafts?.length ? input.commentDrafts : [],
    p_is_reply: input.isReply ?? false,
    p_reply_to: input.replyToComment ?? null,
  });
  if (error) throwOrderRpcError(error);
  return data;
}

export async function createForumCommentOrdersBulk(inputs: ForumCommentOrderInput[]): Promise<ForumCommentOrderResult[]> {
  if (!inputs.length) return [];
  await ensureStraightSession();
  // Screen every exact payload before the existing atomic bulk checkout charges.
  for (const input of inputs) await screenForumOrder(forumScreeningPayload(input));
  const { data, error } = await supabase.rpc('fn_create_forum_comment_orders_bulk', {
    p_orders: inputs.map((input) => ({
      target_url: input.targetUrl,
      platform: input.platform ?? null,
      comment_text: input.commentText,
      use_suggested_comment: input.useSuggestedComment,
      brand_name: input.brandName ?? null,
      brand_domain: input.brandDomain ?? null,
      brand_mention_mode: input.brandMentionMode ?? null,
      source_keyword: input.sourceKeyword ?? null,
      notes: input.notes ?? null,
      quantity: input.quantity ?? 1,
      comment_drafts: input.commentDrafts?.length ? input.commentDrafts : [],
      is_reply: input.isReply ?? false,
      reply_to: input.replyToComment ?? null,
    })),
  });
  if (error) throwOrderRpcError(error);
  return (data || []) as ForumCommentOrderResult[];
}

export interface RankingKeywordIdea {
  keyword: string;
  volume: number;
  competition: 'Low' | 'Medium' | 'High';
  intent: string;
}

export interface RankingForumResult {
  title: string;
  url: string;
  platform: string;
  reason: string;
  eligible: boolean;
}

export async function getRankingKeywordIdeas(seed: string, language?: string): Promise<{
  keyword_ideas: RankingKeywordIdea[];
  language?: string;
  provider: string;
  provider_notice?: string | null;
}> {
  const { data, error } = await supabase.functions.invoke('rank-forum-pages', {
    body: { seed, ...(language ? { language } : {}) },
  });
  if (error) throw new Error(error.message || 'Ranking analysis failed');
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as { keyword_ideas: RankingKeywordIdea[]; language?: string; provider: string; provider_notice?: string | null };
}

export async function getRankingForumResults(keyword: string, language?: string): Promise<{
  serp_results: RankingForumResult[];
  provider: string;
  keyword: string;
  language?: string;
  provider_notice?: string | null;
}> {
  const { data, error } = await supabase.functions.invoke('rank-forum-pages', {
    body: { keyword, ...(language ? { language } : {}) },
  });
  if (error) throw new Error(error.message || 'SERP scan failed');
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);

  const payload = data as { serp_results: RankingForumResult[]; provider: string; keyword: string; provider_notice?: string | null };
  // Never surface synthetic fallback search/410 URLs from un-redeployed edge functions.
  if (payload.provider === 'fallback_top10') {
    return {
      serp_results: [],
      provider: 'unavailable',
      keyword: payload.keyword || keyword,
      provider_notice: 'Live Google SERP access is temporarily unavailable. Please use New Order with a direct forum thread URL.',
    };
  }

  // Strip google.com/goto redirects, Reddit URLs, and search/searchpage URLs.
  const rawResults = payload.serp_results || [];
  const unresolvedRedirectCount = rawResults.filter((item) => /^https?:\/\/(?:[a-z0-9-]+\.)*google\.[a-z.]+\/(?:goto|url|aclk)(?:[/?#]|$)/i.test((item?.url || '').trim())).length;
  const prefiltered = rawResults.filter((item) => {
    const u = (item?.url || '').trim();
    if (!u || isInvalidOrSearchForumUrl(u)) return false;
    if (/google\.[a-z.]+\/goto\?/i.test(u) || /reddit\.com/i.test(u)) return false;
    return true;
  });
  if (unresolvedRedirectCount > 0 && !prefiltered.some((item) => item.eligible)) {
    try {
      const resolveResp = await fetch('/api/resolve-serp-urls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: rawResults.map((item) => item?.url).filter(Boolean) }),
      });
      if (resolveResp.ok) {
        const resolveData = await resolveResp.json() as { results?: Array<{ source_url: string; resolved_url?: string | null; ok: boolean }> };
        const resolved = new Map(
          (resolveData.results || []).filter((item) => item.ok && item.resolved_url).map((item) => [item.source_url, item.resolved_url as string])
        );
        const repaired = rawResults
          .map((item) => {
            const resolvedUrl = resolved.get((item?.url || '').trim());
            return resolvedUrl ? { ...item, url: resolvedUrl } : null;
          })
          .filter((item): item is RankingForumResult => !!item)
          .map((item) => ({
            ...item,
            platform: platformForForumUrl(item.url),
            eligible: isLikelyForumUrl(item.url),
          }))
          .filter((item) => item.eligible);
        if (repaired.some((item) => item.eligible)) {
          return { ...payload, provider: 'live_serp_resolved', serp_results: repaired };
        }
      }
    } catch {
      // provider refresh remains the final fallback
    }
    return {
      serp_results: [],
      provider: 'unavailable',
      keyword: payload.keyword || keyword,
      provider_notice: 'Live SERP data needs a provider refresh. Please rescan in a moment or use New Order with a direct forum thread URL.',
    };
  }

  // Batch-verify live health of eligible forum thread URLs so 410/404/closed threads never reach checkout.
  const eligibleUrls = Array.from(new Set(prefiltered.filter((r) => r.eligible).map((r) => r.url)));
  if (eligibleUrls.length > 0) {
    try {
      const verifyResp = await fetch('/api/verify-task-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: eligibleUrls.slice(0, 20) }),
      });
      if (verifyResp.ok) {
        const verifyData = (await verifyResp.json()) as { results?: Array<{ url: string; broken: boolean; reason?: string | null }> };
        const brokenMap = new Map(
          (verifyData.results || []).filter((r) => r.broken).map((r) => [r.url, r.reason || 'Unavailable / Closed thread'])
        );
        return {
          ...payload,
          serp_results: prefiltered.map((item) =>
            item.eligible && brokenMap.has(item.url)
              ? { ...item, eligible: false, reason: `Excluded: ${brokenMap.get(item.url)}` }
              : item
          ),
        };
      }
    } catch {
      // ignore verifier network hiccup
    }
  }

  return {
    ...payload,
    serp_results: prefiltered,
  };
}

// ============ AI / Google Visibility (GEO) check ============

export interface AiVisibilityInput {
  keyword: string;
  brand?: string | null;
  domain?: string | null;
  language?: string | null;
}

export interface AiVisibilityResult {
  keyword: string;
  language?: string;
  brand: string | null;
  domain: string | null;
  google_organic: { found: boolean; position: number | null; url: string | null };
  ai_overview: { present: boolean; brand_mentioned: boolean };
  provider: string;
  checked_at: string;
}

// Checks whether a brand/domain is visible in Google's organic top 10 and in
// Google's AI Overview for a keyword. Server-side via the rank-forum-pages fn.
export async function checkAiVisibility(input: AiVisibilityInput): Promise<AiVisibilityResult> {
  const { data, error } = await supabase.functions.invoke('rank-forum-pages', {
    body: {
      citation_check: true,
      keyword: input.keyword.trim(),
      brand: input.brand?.trim() || '',
      domain: input.domain?.trim() || '',
      ...(input.language ? { language: input.language } : {}),
    },
  });
  if (error) throw new Error(error.message || 'AI visibility check failed');
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  const r = data as Partial<AiVisibilityResult> | null;
  // Defensive: if the edge function returns an unexpected shape (e.g. it hasn't
  // been redeployed with the citation_check action yet), degrade to "unavailable"
  // instead of letting the UI read undefined fields.
  if (!r || !r.google_organic || !r.ai_overview) {
    return {
      keyword: input.keyword.trim(),
      brand: input.brand?.trim() || null,
      domain: input.domain?.trim() || null,
      google_organic: { found: false, position: null, url: null },
      ai_overview: { present: false, brand_mentioned: false },
      provider: 'unavailable',
      checked_at: '',
    };
  }
  return r as AiVisibilityResult;
}

// ============ Waitlist (Forum Mentions / GEO front-door) ============

export interface JoinWaitlistInput {
  email: string;
  seedKeyword?: string | null;
  brand?: string | null;
  website?: string | null;
  notes?: string | null;
}

export interface JoinWaitlistResult {
  joined: boolean;
  reason?: 'already_on_list' | string;
  id?: string;
}

// Anon-callable: add an email to the Straight forum-mentions waitlist.
// Returns { joined:false, reason:'already_on_list' } if the email is a dup.
export async function joinWaitlist(input: JoinWaitlistInput): Promise<JoinWaitlistResult> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : null;
  const { data, error } = await supabase.rpc('join_waitlist', {
    p_email: input.email.trim(),
    p_seed_keyword: input.seedKeyword?.trim() || null,
    p_brand: input.brand?.trim() || null,
    p_website: input.website?.trim() || null,
    p_notes: input.notes?.trim() || null,
    p_user_agent: ua,
  });
  if (error) {
    const msg = (error.message || '').includes('invalid_email')
      ? 'Please enter a valid email address.'
      : (error.message || 'Failed to join the waitlist');
    throw new Error(msg);
  }
  return data as JoinWaitlistResult;
}

// Get user's topup history
export async function getTopupHistory() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('reddit_topup_requests')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

// Complete PayPal topup — calls the paypal-capture edge function which:
//   1. Verifies the order with PayPal's API server-side (authoritative amount)
//   2. Grants credit via SECURITY DEFINER RPC with service role
//
// We deliberately do NOT send amount from client anymore — server gets it from PayPal directly.
// This closes the "fake order_id with $1000" exploit. The paypalCaptureId arg is kept for
// backwards-compatibility with the call site but ignored server-side.
export async function completePayPalTopup(
  _amountCents: number,
  paypalOrderId: string,
  _paypalCaptureId: string
) {
  // Use direct fetch instead of supabase.functions.invoke for clearer error messages
  // and to avoid occasional "Failed to send a request to the Edge Function" wrapper errors.
  const baseUrl = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) {
    throw new Error('You must be signed in to complete a top-up.');
  }

  const res = await fetch(`${baseUrl}/functions/v1/paypal-capture`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'apikey': anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ paypal_order_id: paypalOrderId }),
  });

  const data = await res.json().catch(() => ({ error: `Invalid response from server (HTTP ${res.status})` }));

  if (!res.ok || data?.error) {
    throw new Error(data?.error || `Top-up request failed (HTTP ${res.status})`);
  }
  return data?.topup;
}

// Helper: enrich rows with user data via separate fetch
async function enrichWithUsers<T extends { user_id: string }>(rows: T[]): Promise<(T & { users: any })[]> {
  if (rows.length === 0) return rows as any;
  const userIds = [...new Set(rows.map((r) => r.user_id))];
  const { data: users } = await supabase
    .from('users')
    .select('id, email, full_name, credit_balance')
    .in('id', userIds);
  const userMap = new Map((users || []).map((u: any) => [u.id, u]));
  return rows.map((r) => ({ ...r, users: userMap.get(r.user_id) || null }));
}

// ADMIN: Get pending reddit orders
export async function getAdminPendingOrders() {
  const { data, error } = await supabase
    .from('reddit_upvote_orders')
    .select('*')
    .in('status', ['pending', 'processing'])
    .order('created_at', { ascending: true });

  if (error) throw error;
  return await enrichWithUsers(data || []);
}

// ADMIN: Get all orders (with filters)
export async function getAdminAllOrders() {
  const { data, error } = await supabase
    .from('reddit_upvote_orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) throw error;
  return await enrichWithUsers(data || []);
}

// ADMIN: Update order status
export async function adminUpdateOrderStatus(
  orderId: number,
  status: string,
  adminNotes?: string
) {
  const updates: any = { status, updated_at: new Date().toISOString() };
  if (adminNotes !== undefined) updates.admin_notes = adminNotes;
  if (status === 'completed') updates.completed_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('reddit_upvote_orders')
    .update(updates)
    .eq('id', orderId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

// ADMIN: Adjust credits manually
export async function adminAdjustCredits(
  userId: string,
  amountCents: number,
  reason: string
) {
  const { data, error } = await supabase.rpc('fn_admin_adjust_credits', {
    p_user_id: userId,
    p_amount_cents: amountCents,
    p_reason: reason,
  });

  if (error) throw error;
  return data;
}

// ADMIN: Update user profile (name, role, active status)
export async function adminUpdateUser(
  userId: string,
  updates: { full_name?: string; role?: 'army' | 'admin' | 'client'; is_active?: boolean }
) {
  const { data, error } = await supabase.rpc('admin_update_user_extended', {
    p_user_id: userId,
    p_full_name: updates.full_name ?? null,
    p_role: updates.role ?? null,
    p_is_active: updates.is_active ?? null,
  });
  if (error) throw error;
  return data;
}

// ADMIN: Hard delete user (cascades through orders, transactions, etc.)
export async function adminDeleteUser(userId: string) {
  const { data, error } = await supabase.rpc('admin_delete_member', {
    p_user_id: userId,
  });
  if (error) throw error;
  return data;
}

// ============ Reviews ============

export interface SubmitInternalReviewInput {
  orderId: number;
  rating: number;
  reviewerName: string;
  reviewerRole?: string;
  reviewerWebsite?: string;
  profilePicConsent?: boolean;
  profilePicFile?: File;
  dofollowLinkRequested?: boolean;
  title?: string;
  body?: string;
}

export interface SubmitProofReviewInput {
  type: 'trustpilot' | 'advise';
  orderId?: number;
  reviewerName: string;
  proofUrl?: string;
  screenshotFile?: File;
}

async function uploadReviewImage(file: File, prefix: string): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const ext = file.name.split('.').pop() || 'png';
  const path = `${user.id}/${prefix}-${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from('review-screenshots')
    .upload(path, file, { upsert: false });
  if (uploadError) throw uploadError;
  const { data: urlData } = supabase.storage
    .from('review-screenshots')
    .getPublicUrl(path);
  return urlData.publicUrl;
}

export async function submitInternalReview(input: SubmitInternalReviewInput) {
  let profilePicUrl: string | null = null;
  if (input.profilePicFile) {
    profilePicUrl = await uploadReviewImage(input.profilePicFile, 'profile');
  }

  const { data, error } = await supabase.rpc('fn_submit_review', {
    p_order_id: input.orderId,
    p_type: 'internal',
    p_rating: input.rating,
    p_reviewer_name: input.reviewerName,
    p_title: input.title ?? null,
    p_body: input.body ?? null,
    p_trustpilot_url: null,
    p_trustpilot_screenshot_url: null,
    p_reviewer_role: input.reviewerRole ?? null,
    p_reviewer_website: input.reviewerWebsite ?? null,
    p_reviewer_profile_pic_url: profilePicUrl,
    p_profile_pic_consent: input.profilePicConsent ?? false,
    p_dofollow_link_requested: input.dofollowLinkRequested ?? false,
  });
  if (error) throw error;
  return data;
}

export async function submitProofReview(input: SubmitProofReviewInput) {
  let screenshotUrl: string | null = null;
  if (input.screenshotFile) {
    screenshotUrl = await uploadReviewImage(input.screenshotFile, input.type);
  }

  const { data, error } = await supabase.rpc('fn_submit_review', {
    p_order_id: input.orderId ?? null,
    p_type: input.type,
    p_rating: null,
    p_reviewer_name: input.reviewerName,
    p_title: null,
    p_body: null,
    p_trustpilot_url: input.proofUrl ?? null,
    p_trustpilot_screenshot_url: screenshotUrl,
    p_reviewer_role: null,
    p_reviewer_website: null,
    p_reviewer_profile_pic_url: null,
    p_profile_pic_consent: false,
    p_dofollow_link_requested: false,
  });
  if (error) throw error;
  return data;
}

// Backwards-compat alias for any callers still using submitTrustpilotReview
export const submitTrustpilotReview = (input: { orderId?: number; reviewerName: string; trustpilotUrl?: string; screenshotFile?: File }) =>
  submitProofReview({
    type: 'trustpilot',
    orderId: input.orderId,
    reviewerName: input.reviewerName,
    proofUrl: input.trustpilotUrl,
    screenshotFile: input.screenshotFile,
  });

export async function getMyReviews() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function hasReviewedOrder(orderId: number, type: 'internal' | 'trustpilot' = 'internal') {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data, error } = await supabase
    .from('reviews')
    .select('id')
    .eq('user_id', user.id)
    .eq('order_id', orderId)
    .eq('type', type)
    .maybeSingle();
  if (error) return false;
  return !!data;
}

// ADMIN: Get all reviews
export async function getAdminReviews() {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return await enrichWithUsers(data || []);
}

// ADMIN: Approve review and award credit
export async function adminApproveReview(reviewId: number, creditCents: number) {
  const { data, error } = await supabase.rpc('fn_admin_approve_review', {
    p_review_id: reviewId,
    p_credit_cents: creditCents,
  });
  if (error) throw error;
  return data;
}

// ADMIN: Reject review
export async function adminRejectReview(reviewId: number, notes: string) {
  const { data, error } = await supabase
    .from('reviews')
    .update({ status: 'rejected', admin_notes: notes, reviewed_at: new Date().toISOString() })
    .eq('id', reviewId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ============ Notifications ============

export async function getMyNotifications(targetRole: 'user' | 'admin' = 'user', limit = 20) {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('target_role', targetRole)
    .eq('is_read', false)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function getUnreadNotificationsCount(targetRole: 'user' | 'admin' = 'user') {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('target_role', targetRole)
    .eq('is_read', false);
  if (error) return 0;
  return count || 0;
}

export async function markNotificationRead(notificationId: number) {
  const { error } = await supabase.rpc('fn_mark_notification_read', {
    p_notification_id: notificationId,
  });
  if (error) throw error;
}

export async function markAllNotificationsRead(targetRole: 'user' | 'admin' = 'user') {
  const { error } = await supabase.rpc('fn_mark_all_notifications_read', {
    p_target_role: targetRole,
  });
  if (error) throw error;
}

export type NotificationPreferences = {
  email_progress_notifications: boolean;
  dashboard_progress_notifications: boolean;
};

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const { data, error } = await supabase.rpc('get_my_notification_preferences');
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) || {
    email_progress_notifications: true,
    dashboard_progress_notifications: true,
  };
}

export async function updateNotificationPreferences(input: NotificationPreferences): Promise<NotificationPreferences> {
  const { data, error } = await supabase.rpc('update_my_notification_preferences', {
    p_email_progress_notifications: input.email_progress_notifications,
    p_dashboard_progress_notifications: input.dashboard_progress_notifications,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) || input;
}

export async function getOrderCommentDrafts(orderId: number): Promise<Array<{ id: string; draft_index: number; comment_text: string }>> {
  const { data, error } = await supabase
    .from('reddit_order_comment_drafts')
    .select('id, draft_index, comment_text')
    .eq('order_id', orderId)
    .order('draft_index', { ascending: true });
  if (error) return [];
  return (data || []) as Array<{ id: string; draft_index: number; comment_text: string }>;
}

export type OrderProgressEvent = {
  id: number;
  order_id: number;
  activity_type: string;
  title: string;
  body: string;
  progress_units: number;
  requested_units: number | null;
  delivered_units: number | null;
  email_queued: boolean;
  created_at: string;
};

export async function getOrderProgress(orderId?: number): Promise<OrderProgressEvent[]> {
  const { data, error } = await supabase.rpc('get_order_progress', {
    p_order_id: orderId ?? null,
  });
  if (error) return [];
  return (data || []) as OrderProgressEvent[];
}

// Count unread order_status notifications for current user (for nav badge)
export async function getUnreadOrderNotificationsCount() {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('target_role', 'user')
    .eq('type', 'order_status')
    .eq('is_read', false);
  if (error) return 0;
  return count || 0;
}

// Count orders that are completed but user hasn't reviewed (for CRO banner)
export async function getReviewableOrders() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: orders, error } = await supabase
    .from('reddit_upvote_orders')
    .select('id, requested_upvotes, completed_at, thread_url')
    .eq('user_id', user.id)
    .eq('status', 'completed')
    .order('completed_at', { ascending: false });
  if (error) return [];

  const { data: reviews } = await supabase
    .from('reviews')
    .select('order_id')
    .eq('user_id', user.id)
    .eq('type', 'internal');

  const reviewedIds = new Set((reviews || []).map((r: any) => r.order_id));
  return (orders || []).filter((o: any) => !reviewedIds.has(o.id));
}

// Helper: Get price per upvote in cents
export function getPricePerUpvoteCents() {
  return PRICE_PER_UPVOTE_CENTS;
}

// Helper: Get price per upvote in USD
export function getPricePerUpvoteUSD() {
  return PRICE_PER_UPVOTE_CENTS / 100;
}

// Helper: Format cents as USD string
export function formatUSD(cents: number, opts: { compact?: boolean } = {}): string {
  const dollars = cents / 100;
  if (opts.compact && dollars >= 1000) {
    return `$${(dollars / 1000).toFixed(1)}K`;
  }
  return `$${dollars.toFixed(2)}`;
}

// Helper: Calculate cost in cents for given upvotes
export function calculateCost(upvotes: number): number {
  return upvotes * PRICE_PER_UPVOTE_CENTS;
}

// ============ Feature Requests ============

export interface FeatureRequestInput {
  category: 'platform' | 'service' | 'feature' | 'integration' | 'other';
  platform?: string;
  serviceType?: string;
  description: string;
  estimatedVolume?: number;
  urgency?: 'low' | 'normal' | 'high' | 'urgent';
  contactMethod?: string;
}

export async function submitFeatureRequest(input: FeatureRequestInput) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('feature_requests')
    .insert({
      user_id: user.id,
      category: input.category,
      platform: input.platform || null,
      service_type: input.serviceType || null,
      description: input.description,
      estimated_volume: input.estimatedVolume || null,
      urgency: input.urgency || 'normal',
      contact_method: input.contactMethod || null,
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getMyFeatureRequests() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('feature_requests')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function getAdminFeatureRequests() {
  const { data, error } = await supabase
    .from('feature_requests')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return await enrichWithUsers(data || []);
}

// ============ Tickets & Messages ============

export async function getMyTickets() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('order_tickets')
    .select('*, order:order_id(*)')
    .eq('user_id', user.id)
    .order('last_message_at', { ascending: false, nullsFirst: false });

  if (error) throw error;
  return data || [];
}

export async function getTicketByOrderId(orderId: number) {
  const { data, error } = await supabase
    .from('order_tickets')
    .select('*, order:order_id(*)')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function getTicketMessages(ticketId: number) {
  const { data, error } = await supabase
    .from('ticket_messages')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return data || [];
}

export async function sendTicketMessage(
  ticketId: number,
  body: string,
  asAdmin: boolean = false
) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not authenticated');

  const { data, error } = await supabase
    .from('ticket_messages')
    .insert({
      ticket_id: ticketId,
      sender_id: user.id,
      sender_role: asAdmin ? 'admin' : 'user',
      body: body.trim(),
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function markTicketRead(ticketId: number, asRole: 'user' | 'admin') {
  const { error } = await supabase.rpc('fn_mark_ticket_read', {
    p_ticket_id: ticketId,
    p_as_role: asRole,
  });
  if (error) throw error;
}

export async function getAdminAllTickets() {
  const { data, error } = await supabase
    .from('order_tickets')
    .select('*, order:reddit_upvote_orders!order_id(*)')
    .order('last_message_at', { ascending: false, nullsFirst: false });

  if (error) throw error;
  if (!data || data.length === 0) return [];

  // Fetch users separately
  const userIds = [...new Set(data.map((t: any) => t.user_id))];
  const { data: users } = await supabase
    .from('users')
    .select('id, email, full_name, credit_balance, created_at')
    .in('id', userIds);
  const userMap = new Map((users || []).map((u: any) => [u.id, u]));

  return data.map((t: any) => ({ ...t, user: userMap.get(t.user_id) || null }));
}

export async function getAdminUnreadTicketsCount() {
  const { data, error } = await supabase
    .from('order_tickets')
    .select('id, unread_admin', { count: 'exact', head: false })
    .gt('unread_admin', 0);

  if (error) throw error;
  return data?.length || 0;
}

// ============ Admin: User Management ============

export async function getAdminAllUsers() {
  const { data, error } = await supabase
    .from('users')
    .select('id, email, full_name, role, is_active, credit_balance, created_at')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function getAdminUserDetail(userId: string) {
  const { data: user, error } = await supabase
    .from('users')
    .select('*')
    .eq('id', userId)
    .single();

  if (error) throw error;

  const { data: orders } = await supabase
    .from('reddit_upvote_orders')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  const { data: topups } = await supabase
    .from('reddit_topup_requests')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  const { data: transactions } = await supabase
    .from('credit_transactions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);

  return {
    user,
    orders: orders || [],
    topups: topups || [],
    transactions: transactions || [],
  };
}

// ============ Admin: Finance & Analytics ============

export async function getAdminFinanceStats() {
  const { data: topups } = await supabase
    .from('reddit_topup_requests')
    .select('amount_cents, created_at, payment_status')
    .eq('payment_status', 'completed');

  const { data: orders } = await supabase
    .from('reddit_upvote_orders')
    .select('cost_credits, requested_upvotes, status, created_at');

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const totalRevenue = (topups || []).reduce((sum, t) => sum + t.amount_cents, 0);
  const monthlyRevenue = (topups || [])
    .filter((t) => new Date(t.created_at) >= monthStart)
    .reduce((sum, t) => sum + t.amount_cents, 0);
  const todayRevenue = (topups || [])
    .filter((t) => new Date(t.created_at) >= today)
    .reduce((sum, t) => sum + t.amount_cents, 0);

  const totalOrders = (orders || []).length;
  const pendingOrders = (orders || []).filter((o) => ['pending', 'processing'].includes(o.status)).length;
  const completedOrders = (orders || []).filter((o) => o.status === 'completed').length;
  const totalUpvotesDelivered = (orders || [])
    .filter((o) => o.status === 'completed')
    .reduce((sum, o) => sum + o.requested_upvotes, 0);

  return {
    totalRevenue,
    monthlyRevenue,
    todayRevenue,
    totalOrders,
    pendingOrders,
    completedOrders,
    totalUpvotesDelivered,
  };
}

export async function updateOrderDetail(
  orderId: number,
  updates: Partial<{
    status: string;
    delivered_upvotes: number;
    admin_notes: string;
    delivery_proof_text: string;
    delivery_proof_url: string;
    cancel_reason: string;
    cancelled_at: string;
  }>
) {
  const payload: any = { ...updates, updated_at: new Date().toISOString() };
  if (updates.status === 'completed') {
    payload.completed_at = new Date().toISOString();
  }
  const { data, error } = await supabase
    .from('reddit_upvote_orders')
    .update(payload)
    .eq('id', orderId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

// Pause an order (Admin)
export async function adminPauseOrder(orderId: number, reason?: string) {
  const { data, error } = await supabase.rpc('admin_pause_order', {
    p_order_id: orderId,
    p_reason: reason || null,
  });
  if (error) throw error;
  return data;
}

// Resume an order (Admin)
export async function adminResumeOrder(orderId: number) {
  const { data, error } = await supabase.rpc('admin_resume_order', {
    p_order_id: orderId,
  });
  if (error) throw error;
  return data;
}

// Client pause their own order
export async function clientPauseOrder(orderId: number, reason?: string) {
  const { data, error } = await supabase.rpc('fn_client_pause_order', {
    p_order_id: orderId,
    p_reason: reason || null,
  });
  if (error) throw error;
  return data;
}

// Client resume their own order
export async function clientResumeOrder(orderId: number) {
  const { data, error } = await supabase.rpc('fn_client_resume_order', {
    p_order_id: orderId,
  });
  if (error) throw error;
  return data;
}

// Client cancel their own order (subject to 6-hour window and cancellation lock guard)
export async function clientCancelOrder(orderId: number, reason: string) {
  const { data, error } = await supabase.rpc('fn_client_cancel_order', {
    p_order_id: orderId,
    p_reason: reason || null,
  });
  if (error) throw error;
  return data;
}

// ADMIN: Upload delivery proof image
export async function adminUploadDeliveryProof(orderId: number, file: File): Promise<string> {
  const ext = file.name.split('.').pop() || 'png';
  const path = `${orderId}/${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from('delivery-proofs')
    .upload(path, file, { upsert: false });
  if (uploadError) throw uploadError;
  const { data: urlData } = supabase.storage
    .from('delivery-proofs')
    .getPublicUrl(path);
  return urlData.publicUrl;
}

// ============================================================
// DYNAMIC SERVICE CATALOG & LIVE PROOFS API
// ============================================================

export interface StraightServiceRecord {
  id: number;
  slug: string;
  name: string;
  badge_text?: string | null;
  platform: string;
  category: string;
  task_type: string;
  unit_price_cents: number;
  worker_reward_idr: number;
  min_quantity: number;
  max_quantity: number;
  url_pattern?: string | null;
  url_placeholder?: string | null;
  form_config: {
    requires_url?: boolean;
    url_label?: string;
    url_helper?: string;
    requires_business_name?: boolean;
    allows_brief?: boolean;
    allows_custom_drafts?: boolean;
    min_draft_length?: number;
    allows_location?: boolean;
    requires_location?: boolean;
    allows_drip_feed?: boolean;
    default_drip_hours?: number;
    requires_customer_attestation?: boolean;
    requires_public_review_proof?: boolean;
    requires_custom_drafts?: boolean;
  };
  worker_sop: string;
  worker_brief_template?: string | null;
  icon: string;
  theme_color: string;
  enabled: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface OrderDeliveryProof {
  assignment_id: string;
  status: string;
  proof_url: string;
  proof_image_url: string;
  submitted_username: string;
  submitted_at: string;
  approved_at: string;
  item_index?: number;
}

// Fetch all active services for client
export async function getStraightServices(): Promise<StraightServiceRecord[]> {
  const { data, error } = await supabase
    .from('straight_services')
    .select('*')
    .eq('enabled', true)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) {
    console.error('Failed to fetch straight services:', error);
    return [];
  }
  return (data || []) as StraightServiceRecord[];
}

// Fetch all services for admin
export async function getAdminAllStraightServices(): Promise<StraightServiceRecord[]> {
  const { data, error } = await supabase
    .from('straight_services')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;
  return (data || []) as StraightServiceRecord[];
}

// Admin upsert service
export async function adminUpsertStraightService(
  service: Partial<StraightServiceRecord> & { slug: string; name: string; platform: string; unit_price_cents: number; worker_reward_idr: number }
): Promise<StraightServiceRecord> {
  const { data, error } = await supabase.rpc('admin_upsert_straight_service', {
    p_slug: service.slug,
    p_name: service.name,
    p_platform: service.platform,
    p_category: service.category || 'review',
    p_task_type: service.task_type || 'comment',
    p_unit_price_cents: service.unit_price_cents,
    p_worker_reward_idr: service.worker_reward_idr,
    p_min_quantity: service.min_quantity || 1,
    p_max_quantity: service.max_quantity || 100,
    p_badge_text: service.badge_text || null,
    p_url_pattern: service.url_pattern || null,
    p_url_placeholder: service.url_placeholder || null,
    p_form_config: service.form_config || {},
    p_worker_sop: service.worker_sop || '',
    p_worker_brief_template: service.worker_brief_template || null,
    p_icon: service.icon || 'Star',
    p_theme_color: service.theme_color || 'emerald',
    p_enabled: service.enabled !== false,
    p_sort_order: service.sort_order || 0,
  });

  if (error) throw error;
  return data as StraightServiceRecord;
}

// Admin toggle service
export async function adminToggleStraightService(slug: string, enabled: boolean): Promise<StraightServiceRecord> {
  const { data, error } = await supabase.rpc('admin_toggle_straight_service', {
    p_slug: slug,
    p_enabled: enabled,
  });
  if (error) throw error;
  return data as StraightServiceRecord;
}

// Admin delete service
export async function adminDeleteStraightService(slug: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('admin_delete_straight_service', {
    p_slug: slug,
  });
  if (error) throw error;
  return !!data;
}

// Universal Service Order RPC call
export async function createGenericServiceOrder(params: {
  serviceSlug: string;
  targetUrl: string;
  quantity: number;
  location?: string | null;
  notes?: string | null;
  reviewMode?: 'brief' | 'custom' | null;
  reviewBrief?: string | null;
  reviewDrafts?: { comment_text: string }[] | null;
  dripIntervalHours?: number;
  requestId?: string;
}) {
  const { data, error } = await supabase.rpc('fn_create_generic_service_order', {
    p_service_slug: params.serviceSlug,
    p_target_url: params.targetUrl,
    p_quantity: params.quantity,
    p_location: params.location || null,
    p_notes: params.notes || null,
    p_review_mode: params.reviewMode || null,
    p_review_brief: params.reviewBrief || null,
    p_review_drafts: params.reviewDrafts || null,
    p_drip_interval_hours: params.dripIntervalHours || 0,
    p_request_id: params.requestId || null,
  });

  if (error) throw error;
  return data;
}

// Client / Admin fetch verified live delivery proofs
export async function getOrderDeliveryProofs(orderId: number): Promise<OrderDeliveryProof[]> {
  const { data, error } = await supabase.rpc('fn_get_order_delivery_proofs', {
    p_order_id: orderId,
  });

  if (error) {
    console.warn('Failed to fetch delivery proofs:', error);
    return [];
  }
  return (data || []) as OrderDeliveryProof[];
}

export type ClientOrderHealth = {
  order_id: number;
  task_status: string | null;
  url_status: string | null;
  url_check_error: string | null;
  locked_active_units: number;
  is_broken_url: boolean;
  can_update_url: boolean;
  can_refund_broken: boolean;
};

export async function getClientOrdersHealth(orderId?: number): Promise<ClientOrderHealth[]> {
  const { data, error } = await supabase.rpc('fn_get_client_orders_health', {
    p_order_id: orderId ?? null,
  });
  if (error) {
    console.warn('Failed to fetch client orders health:', error);
    return [];
  }
  return (data || []) as ClientOrderHealth[];
}

export async function clientUpdateBrokenOrderUrl(orderId: number, newUrl: string): Promise<{
  ok: boolean;
  order_id: number;
  new_url: string;
  task_id: string | null;
}> {
  const { data, error } = await supabase.rpc('fn_client_update_broken_order_url', {
    p_order_id: orderId,
    p_new_url: newUrl.trim(),
  });
  if (error) throw new Error(error.message || 'Failed to update target URL');
  return data as { ok: boolean; order_id: number; new_url: string; task_id: string | null };
}

export type BulkLinkActionResult = {
  order_id: number;
  ok: boolean;
  error: string | null;
  new_url?: string | null;
  refund_credits?: number | null;
};

export type BulkLinkActionSummary = {
  ok: boolean;
  processed: number;
  succeeded: number;
  failed: number;
  refund_credits_total?: number;
  results: BulkLinkActionResult[];
};

export async function clientBulkUpdateBrokenUrls(
  updates: { orderId: number; newUrl: string }[]
): Promise<BulkLinkActionSummary> {
  const { data, error } = await supabase.rpc('fn_client_bulk_update_broken_urls', {
    p_updates: updates.map((u) => ({ order_id: u.orderId, new_url: u.newUrl })),
  });
  if (error) throw new Error(error.message || 'Bulk URL replacement failed');
  return data as BulkLinkActionSummary;
}

export async function clientBulkCancelBrokenOrders(orderIds?: number[]): Promise<BulkLinkActionSummary> {
  const { data, error } = await supabase.rpc('fn_client_bulk_cancel_broken_orders', {
    p_order_ids: orderIds && orderIds.length > 0 ? orderIds : null,
  });
  if (error) throw new Error(error.message || 'Bulk cancellation failed');
  return data as BulkLinkActionSummary;
}

export async function getOrderCancellationPreview(orderId: number): Promise<{
  ok: boolean;
  order_id: number;
  requested_units: number;
  delivered_units: number;
  locked_active_units: number;
  total_committed: number;
  refundable_units: number;
  refund_amount: number;
  is_broken_url?: boolean;
  bypass_window?: boolean;
  can_cancel: boolean;
  error?: string;
} | null> {
  const { data, error } = await supabase.rpc('get_order_cancellation_preview', {
    p_order_id: orderId,
  });
  if (error) {
    console.warn('Failed to fetch cancellation preview:', error);
    return null;
  }
  return data;
}

// ============================================================
// USER MCP ACCESS TOKENS (PAT)
// ============================================================

export type McpTokenScope = 'read_only' | 'full_access';

export interface StraightMcpToken {
  id: string;
  name: string;
  token_prefix: string;
  scope: McpTokenScope;
  is_revoked: boolean;
  revoked_at: string | null;
  expires_at: string | null;
  last_used_at: string | null;
  use_count: number;
  created_at: string;
}

export interface CreatedStraightMcpToken {
  id: string;
  name: string;
  scope: McpTokenScope;
  token_prefix: string;
  expires_at: string | null;
  created_at: string;
  raw_token: string;
}

export async function listMyMcpTokens(): Promise<StraightMcpToken[]> {
  const { data, error } = await supabase.rpc('list_my_straight_mcp_tokens');
  if (error) throw new Error(error.message || 'Failed to load MCP tokens');
  return (data || []) as StraightMcpToken[];
}

export async function createMyMcpToken(input: {
  name: string;
  scope: McpTokenScope;
  expiresDays?: number | null;
}): Promise<CreatedStraightMcpToken> {
  const { data, error } = await supabase.rpc('create_straight_mcp_token', {
    p_name: input.name.trim(),
    p_scope: input.scope,
    p_expires_days: input.expiresDays ?? null,
  });
  if (error) throw new Error(error.message || 'Failed to create MCP token');
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.raw_token) throw new Error('Token creation returned empty secret');
  return row as CreatedStraightMcpToken;
}

export async function revokeMyMcpToken(tokenId: string): Promise<{ ok: boolean; id: string }> {
  const { data, error } = await supabase.rpc('revoke_my_straight_mcp_token', {
    p_token_id: tokenId,
  });
  if (error) throw new Error(error.message || 'Failed to revoke MCP token');
  return data as { ok: boolean; id: string };
}
