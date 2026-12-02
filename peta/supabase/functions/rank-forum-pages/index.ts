import "jsr:@supabase/functions-js/edge-runtime.d.ts";

type KeywordIdea = {
  keyword: string;
  volume: number;
  competition: 'Low' | 'Medium' | 'High';
  intent: string;
};

type SerpResult = {
  title: string;
  url: string;
  platform: string;
  reason: string;
  eligible: boolean;
};

type GoogleSearchItem = {
  title?: string;
  link?: string;
  snippet?: string;
};

type GoogleSearchResponse = {
  items?: GoogleSearchItem[];
  searchInformation?: {
    totalResults?: string;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
    errors?: Array<{
      reason?: string;
      message?: string;
    }>;
  };
};

type SerpApiOrganicResult = {
  title?: string;
  link?: string;
  snippet?: string;
  position?: number;
};

type SerpApiSearchResponse = {
  organic_results?: SerpApiOrganicResult[];
  error?: string;
};

type DataForSeoSerpItem = {
  type?: string;
  title?: string;
  url?: string;
  description?: string;
  rank_group?: number;
};

type DataForSeoKeywordItem = {
  keyword?: string;
  search_volume?: number | null;
  competition?: string | null;
  competition_index?: number | null;
};

type DataForSeoLabsKeywordItem = {
  keyword?: string;
  items?: DataForSeoLabsKeywordItem[];
  keyword_info?: {
    search_volume?: number | null;
    competition?: number | null;
    competition_level?: string | null;
  } | null;
  keyword_properties?: {
    keyword_difficulty?: number | null;
  } | null;
};

type DataForSeoResponse<T> = {
  status_code?: number;
  status_message?: string;
  tasks?: Array<{
    status_code?: number;
    status_message?: string;
    result?: T[];
  }>;
};

type ProviderHealth = {
  status: 'ok' | 'missing' | 'error';
  detail?: string;
};

type DataForSeoUserDataResult = {
  money?: {
    balance?: number | null;
    total?: number | null;
  };
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const FORUM_HOSTS = [
  'quora.com',
  'community.hubspot.com',
  'indiehackers.com',
  'blackhatworld.com',
  'warriorforum.com',
  'stackexchange.com',
  'stackoverflow.com',
  'producthunt.com',
  'news.ycombinator.com',
  'city-data.com',
  'proboards.com',
  'forumotion.',
  'tapatalk.com',
  'lemmy.',
  'discourse.',
  'bersosial.com',
  'ads.id',
  'diskusiwebhosting.com',
  'gutefrage.net',
  'chiebukuro.yahoo.co.jp',
  'okwave.jp',
  'forocoches.com',
];

// Generic forum-software URL fingerprints (phpBB / vBulletin / XenForo / SMF /
// Discourse / Vanilla / localized forums) — so small/niche & regional forums
// are caught too, not just English platforms.
const FORUM_PATH_RE = /(\/forums?\b|\/community\b|\/communities\b|\/discussions?\b|\/questions?\b|\/threads?\b|\/topic[\/=]|\/board[\/s]|\/viewtopic|\/showthread|\/viewforum|\/forumdisplay|index\.php\?topic=|\/t\/(?:[^/]+\/)?\d+|\/posts?\/\d|\/diskusi\b|\/komunitas\b|\/tanya\b|\/pertanyaan\b|\/foros?\b|\/comunidad(?:es?)?\b|\/preguntas?\b|\/perguntas?\b|\/fragen?\b|\/sujets?\b|\/thema\b|\/temas?\b|\/topik\b|\/utasan\b)/i;
const FORUM_SUBDOMAIN_RE = /^(forums?|community|communities|discuss|discussion|boards?|talk|bbs|answers|ask|diskusi|tanya|komunitas|foros?|comunidad(?:e)?|fragen?)\./i;
const FORUM_HOST_HINT_RE = /(forum|phpbb|vbulletin|discourse|proboards|tapatalk|smf|xenforo|flarum|mybb|komunitas|diskusi|foros?)/i;

type SearchMarket = {
  code: string;
  languageCode: string;
  languageName: string;
  locationCode: number;
  seDomain: string;
  gl: string;
  lr?: string;
};

const SEARCH_MARKETS: readonly SearchMarket[] = [
  { code: 'en', languageCode: 'en', languageName: 'English', locationCode: 2840, seDomain: 'google.com', gl: 'us', lr: 'lang_en' },
  { code: 'id', languageCode: 'id', languageName: 'Indonesian', locationCode: 2360, seDomain: 'google.co.id', gl: 'id', lr: 'lang_id' },
  { code: 'ms', languageCode: 'ms', languageName: 'Malay', locationCode: 2458, seDomain: 'google.com.my', gl: 'my' },
  { code: 'es', languageCode: 'es', languageName: 'Spanish', locationCode: 2724, seDomain: 'google.es', gl: 'es', lr: 'lang_es' },
  { code: 'pt', languageCode: 'pt', languageName: 'Portuguese', locationCode: 2076, seDomain: 'google.com.br', gl: 'br', lr: 'lang_pt' },
  { code: 'fr', languageCode: 'fr', languageName: 'French', locationCode: 2250, seDomain: 'google.fr', gl: 'fr', lr: 'lang_fr' },
  { code: 'de', languageCode: 'de', languageName: 'German', locationCode: 2276, seDomain: 'google.de', gl: 'de', lr: 'lang_de' },
  { code: 'it', languageCode: 'it', languageName: 'Italian', locationCode: 2380, seDomain: 'google.it', gl: 'it', lr: 'lang_it' },
  { code: 'nl', languageCode: 'nl', languageName: 'Dutch', locationCode: 2528, seDomain: 'google.nl', gl: 'nl', lr: 'lang_nl' },
  { code: 'ja', languageCode: 'ja', languageName: 'Japanese', locationCode: 2392, seDomain: 'google.co.jp', gl: 'jp', lr: 'lang_ja' },
  { code: 'ko', languageCode: 'ko', languageName: 'Korean', locationCode: 2410, seDomain: 'google.co.kr', gl: 'kr', lr: 'lang_ko' },
  { code: 'th', languageCode: 'th', languageName: 'Thai', locationCode: 2764, seDomain: 'google.co.th', gl: 'th', lr: 'lang_th' },
  { code: 'vi', languageCode: 'vi', languageName: 'Vietnamese', locationCode: 2704, seDomain: 'google.com.vn', gl: 'vn', lr: 'lang_vi' },
  { code: 'ar', languageCode: 'ar', languageName: 'Arabic', locationCode: 2682, seDomain: 'google.com.sa', gl: 'sa', lr: 'lang_ar' },
  { code: 'tr', languageCode: 'tr', languageName: 'Turkish', locationCode: 2792, seDomain: 'google.com.tr', gl: 'tr', lr: 'lang_tr' },
  { code: 'pl', languageCode: 'pl', languageName: 'Polish', locationCode: 2616, seDomain: 'google.pl', gl: 'pl', lr: 'lang_pl' },
];

const MARKET_BY_CODE = new Map(SEARCH_MARKETS.map((m) => [m.code, m]));
const MARKET_ALIASES: Record<string, string> = {
  bahasa: 'id',
  'bahasa indonesia': 'id',
  indonesian: 'id',
  'bahasa melayu': 'ms',
  malay: 'ms',
  english: 'en',
  spanish: 'es',
  espanol: 'es',
  español: 'es',
  portuguese: 'pt',
  portugues: 'pt',
  português: 'pt',
  french: 'fr',
  francais: 'fr',
  français: 'fr',
  german: 'de',
  deutsch: 'de',
  italian: 'it',
  italiano: 'it',
  dutch: 'nl',
  nederlands: 'nl',
  japanese: 'ja',
  korean: 'ko',
  thai: 'th',
  vietnamese: 'vi',
  arabic: 'ar',
  turkish: 'tr',
  polish: 'pl',
};

function resolveSearchMarket(languageInput?: unknown): SearchMarket {
  const raw = String(languageInput || '').trim().toLowerCase();
  if (!raw) return SEARCH_MARKETS[0];
  if (MARKET_BY_CODE.has(raw)) return MARKET_BY_CODE.get(raw)!;
  const primary = raw.split(/[-_]/)[0];
  if (MARKET_BY_CODE.has(primary)) return MARKET_BY_CODE.get(primary)!;
  const aliased = MARKET_ALIASES[raw];
  return (aliased && MARKET_BY_CODE.get(aliased)) || SEARCH_MARKETS[0];
}

const FORUM_KEYWORD_MODIFIER_RE = /\b(forum|forums|reddit|quora|community|komunitas|discussion|diskusi|kaskus|bersosial|ads\.id|diskusiwebhosting|rekomendasi|pengalaman|review|ulasan|tanya|lowyat|foro|foros|comunidad|preguntas|opiniones|frage|fragen|bewertungen|erfahrungen|communaute|avis|duvidas|perguntas|yorum|tavsiye|opinie|diễn đàn|thảo luận|pantip)\b|口コミ|評判|質問|知恵袋|후기|추천|포럼|รีวิว|แนะนำ|منتدى|نقاش/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function buildKeywordIdeas(seed: string, languageCode = 'en'): KeywordIdea[] {
  const base = seed.trim().toLowerCase() || 'growth tool';
  const score = Array.from(base).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const volumeBase = 900 + (score % 9) * 260;
  return keywordTemplates(base, languageCode).map((template, index) => ({
    keyword: template.keyword,
    volume: Math.max(0, volumeBase + template.volume - (index * 35)),
    competition: template.competition,
    intent: template.intent,
  }));
}

function candidateKeywords(seed: string, languageCode = 'en') {
  const base = seed.trim().toLowerCase() || 'growth tool';
  return keywordTemplates(base, languageCode).map((item) => item.keyword);
}

type EdgeTemplateConfig = {
  prefixes: string[];
  suffixes: Array<{ suffix: string; intent: string }>;
  questions: (base: string) => string[];
  forums: (base: string) => string[];
};

const EDGE_TEMPLATE_CONFIGS: Record<string, EdgeTemplateConfig> = {
  en: {
    prefixes: ['best', 'top', 'cheap', 'affordable', 'recommended', 'trusted', 'easy', 'simple', 'professional', 'white label', 'outsourced', 'managed'],
    suffixes: [
      { suffix: 'for small business', intent: 'Segment query with room for practical recommendations.' },
      { suffix: 'for startups', intent: 'Startup context often appears in operator forums.' },
      { suffix: 'for agencies', intent: 'Agency use case fits comparison and tool discussions.' },
      { suffix: 'for freelancers', intent: 'Solo-operator pain points often surface in public threads.' },
      { suffix: 'for ecommerce', intent: 'Vertical-specific query with practical decision intent.' },
      { suffix: 'for b2b', intent: 'B2B query helps filter generic content.' },
      { suffix: 'for marketing teams', intent: 'Team workflow questions can generate forum discussion.' },
    ],
    questions: (base) => [
      `is ${base} worth it`, `how to choose ${base}`, `${base} pros and cons`, `${base} problems`,
      `${base} pricing`, `${base} reviews`, `${base} alternatives`, `${base} comparison`,
      `${base} vs competitors`, `${base} recommendations`, `${base} tools`, `${base} software`, `${base} service`,
    ],
    forums: (base) => [
      `${base} forum`, `${base} discussion`, `${base} community`, `${base} quora`,
      `${base} stack exchange`, `${base} hubspot community`, `${base} product hunt`, `${base} indie hackers`,
    ],
  },
  id: {
    prefixes: ['rekomendasi', 'review', 'pengalaman', 'harga', 'pilihan', 'layanan', 'paket'],
    suffixes: [
      { suffix: 'terbaik', intent: 'Query keputusan yang sering memunculkan diskusi pengguna.' },
      { suffix: 'terpercaya', intent: 'Query kepercayaan dengan peluang thread rekomendasi.' },
      { suffix: 'murah', intent: 'Query perbandingan harga di forum atau Q&A.' },
      { suffix: 'untuk umkm', intent: 'Segmen UMKM yang sering dibahas di komunitas.' },
      { suffix: 'untuk bisnis', intent: 'Konteks bisnis dengan kebutuhan rekomendasi nyata.' },
      { suffix: 'indonesia', intent: 'Query lokal Indonesia untuk hasil pencarian berbahasa Indonesia.' },
      { suffix: 'jakarta', intent: 'Query regional yang sering memicu pertanyaan forum.' },
    ],
    questions: (base) => [
      base, `harga ${base}`, `biaya ${base}`, `rekomendasi ${base}`, `review ${base}`,
      `pengalaman pakai ${base}`, `${base} terbaik`, `${base} terpercaya`, `${base} murah`,
      `cara memilih ${base}`, `kelebihan kekurangan ${base}`, `perbandingan ${base}`, `apakah ${base} bagus`,
    ],
    forums: (base) => [
      `${base} forum`, `${base} kaskus`, `${base} quora`, `${base} diskusi`,
      `${base} bersosial`, `${base} ads.id`, `tanya ${base}`, `komunitas ${base}`,
    ],
  },
  ms: {
    prefixes: ['cadangan', 'ulasan', 'harga', 'pilihan'],
    suffixes: [
      { suffix: 'terbaik', intent: 'Localized comparison query.' },
      { suffix: 'murah', intent: 'Localized pricing query.' },
      { suffix: 'malaysia', intent: 'Local market query.' },
      { suffix: 'untuk perniagaan', intent: 'Business segment query.' },
    ],
    questions: (base) => [base, `cadangan ${base}`, `pengalaman ${base}`, `ulasan ${base}`, `harga ${base}`, `${base} terbaik`, `cara pilih ${base}`],
    forums: (base) => [`${base} forum`, `${base} lowyat`, `${base} quora`, `${base} perbincangan`],
  },
  es: {
    prefixes: ['mejor', 'opiniones', 'precio', 'recomendacion'],
    suffixes: [
      { suffix: 'para empresas', intent: 'Segment query for discussions.' },
      { suffix: 'para pymes', intent: 'SMB query.' },
      { suffix: 'barato', intent: 'Pricing comparison query.' },
      { suffix: 'espana', intent: 'Local Spanish query.' },
    ],
    questions: (base) => [base, `opiniones ${base}`, `recomendaciones ${base}`, `precio ${base}`, `mejor ${base}`, `como elegir ${base}`, `comparativa ${base}`],
    forums: (base) => [`${base} foro`, `${base} foros`, `${base} quora`, `${base} comunidad`],
  },
  pt: {
    prefixes: ['melhor', 'preco', 'opiniao', 'recomendacao'],
    suffixes: [
      { suffix: 'para empresas', intent: 'Segment query for discussions.' },
      { suffix: 'para pequenas empresas', intent: 'SMB query.' },
      { suffix: 'brasil', intent: 'Local Brazilian Portuguese query.' },
      { suffix: 'barato', intent: 'Pricing query.' },
    ],
    questions: (base) => [base, `recomendacao ${base}`, `avaliacoes ${base}`, `preco ${base}`, `melhor ${base}`, `como escolher ${base}`, `vale a pena ${base}`],
    forums: (base) => [`${base} forum`, `${base} quora`, `${base} comunidade`, `${base} clube do hardware`],
  },
  fr: {
    prefixes: ['meilleur', 'avis', 'tarif', 'comparatif'],
    suffixes: [
      { suffix: 'pour entreprise', intent: 'Business segment query.' },
      { suffix: 'pour pme', intent: 'SMB query.' },
      { suffix: 'france', intent: 'Local French query.' },
      { suffix: 'pas cher', intent: 'Budget query.' },
    ],
    questions: (base) => [base, `avis ${base}`, `tarif ${base}`, `meilleur ${base}`, `comment choisir ${base}`, `comparatif ${base}`],
    forums: (base) => [`${base} forum`, `${base} quora`, `${base} discussion`, `${base} communaute`],
  },
  de: {
    prefixes: ['beste', 'erfahrungen', 'vergleich', 'empfehlung'],
    suffixes: [
      { suffix: 'fuer unternehmen', intent: 'Business segment query.' },
      { suffix: 'fuer kmu', intent: 'SMB query.' },
      { suffix: 'deutschland', intent: 'Local German query.' },
      { suffix: 'guenstig', intent: 'Budget query.' },
    ],
    questions: (base) => [base, `${base} erfahrungen`, `${base} bewertungen`, `${base} preise`, `${base} vergleich`, `empfehlung ${base}`],
    forums: (base) => [`${base} forum`, `${base} gutefrage`, `${base} diskussion`, `${base} quora`],
  },
};

function templateConfigFor(languageCode: string): EdgeTemplateConfig {
  if (EDGE_TEMPLATE_CONFIGS[languageCode]) return EDGE_TEMPLATE_CONFIGS[languageCode];
  return {
    prefixes: [],
    suffixes: [],
    questions: (base) => [base, `${base} review`, `${base} pricing`, `${base} comparison`],
    forums: (base) => [`${base} forum`, `${base} quora`, `${base} discussion`],
  };
}

function keywordTemplates(base: string, languageCode = 'en'): Array<KeywordIdea & { volume: number }> {
  const cfg = templateConfigFor(languageCode);
  const generated: Array<KeywordIdea & { volume: number }> = [];
  const seen = new Set<string>();
  const push = (keyword: string, volume: number, competition: 'Low' | 'Medium' | 'High', intent: string) => {
    const clean = keyword.replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    generated.push({ keyword: clean, volume, competition, intent });
  };

  for (const angle of cfg.questions(base)) {
    push(
      angle,
      1900 - generated.length * 20,
      angle.includes('software') || angle.includes('tools') ? 'High' : angle.includes('pricing') || angle.includes('reviews') || angle.includes('harga') ? 'Medium' : 'Low',
      'Decision-stage query that can support helpful non-salesy forum replies.',
    );
  }
  for (const prefix of cfg.prefixes) {
    const joinedPrefix = base.startsWith(`${prefix.toLowerCase()} `) ? base : `${prefix} ${base}`;
    for (const item of cfg.suffixes) {
      const candidate = base.includes(item.suffix.toLowerCase()) ? joinedPrefix : `${joinedPrefix} ${item.suffix}`;
      push(
        candidate,
        1600 - generated.length * 8,
        prefix === 'best' || prefix === 'top' || prefix === 'rekomendasi' ? 'Medium' : 'Low',
        item.intent,
      );
    }
  }
  for (const angle of cfg.forums(base)) {
    push(
      angle,
      900 - generated.length * 3,
      'Low',
      'Forum/community modifier increases chance of discussion pages.',
    );
  }

  return generated.map((item) => ({ ...item, volume: Math.max(20, item.volume) }));
}

function platformForUrl(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('reddit.com')) return 'Reddit';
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
    if (host.includes('community.hubspot.com')) return 'HubSpot';
    if (host.includes('indiehackers.com')) return 'Indie Hackers';
    if (host.includes('stack')) return 'Stack Exchange';
    if (host.includes('producthunt.com')) return 'Product Hunt';
    if (host.includes('forum')) return 'Forum';
    return host.split('.')[0] || 'Result';
  } catch {
    return 'Result';
  }
}

const GOOGLE_REDIRECT_URL_RE = /^https?:\/\/(?:[a-z0-9-]+\.)*google\.[a-z.]+\/(?:goto|url|aclk)(?:[/?#]|$)/i;
const SEARCH_OR_NON_THREAD_RE = /google\.[a-z.]+\/search|bing\.com\/search|search\.yahoo\.com|duckduckgo\.com\/|quora\.com\/search|indiehackers\.com\/search|kaskus\.co\.id\/(?:search|product)|fjb\.kaskus\.co\.id|community\.hubspot\.com\/t5\/forums\/searchpage|\/(?:search|searchpage)(?:[/?#]|$)/i;
const CLOSED_THREAD_HTML_RE = /this topic was automatically closed|this topic has been closed|this topic is closed|comments are closed|commenting has been closed|this thread is closed|this thread has been locked|locked for new replies|no longer accepting (?:new )?(?:replies|comments|answers)|not open for further replies|this question has been closed|this post is archived|topik ini telah ditutup|diskusi ini sudah ditutup|komentar telah ditutup|thread ini telah ditutup|<i[^>]*fa-lock[^>]*><\/i>\s*closed|wpforo-topic-closed|"closed"\s*:\s*true|"archived"\s*:\s*true/i;

function isForumUrl(url: string) {
  const low = url.toLowerCase();
  // Reddit is hard-excluded from all client-facing surfaces.
  if (low.includes('reddit.com')) return false;
  // A Google redirect wrapper is not an orderable discussion URL.
  if (GOOGLE_REDIRECT_URL_RE.test(low)) return false;
  // Never accept search-result pages or non-thread directories
  if (SEARCH_OR_NON_THREAD_RE.test(low)) return false;
  try {
    const parsed = new URL(url);
    if (!parsed.pathname || parsed.pathname === '/') return false;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (FORUM_HOSTS.some((entry) => (entry.endsWith('.') ? host.includes(entry) : host === entry || host.endsWith(`.${entry}`)))) {
      return true;
    }
    if (FORUM_PATH_RE.test(low)) return true;
    if (FORUM_SUBDOMAIN_RE.test(host)) return true;
    if (FORUM_HOST_HINT_RE.test(host)) return true;
  } catch {
    return false;
  }
  return false;
}

const QUORA_LOCALIZED_SUBDOMAINS = new Set([
  'id', 'es', 'pt', 'fr', 'de', 'it', 'nl', 'jp', 'hi', 'ar',
  'bn', 'ta', 'te', 'mr', 'kn', 'ml', 'gu', 'pa', 'fi', 'sv', 'no', 'da', 'pl', 'he',
]);
const QUORA_LANGUAGES_WITH_EDITION = new Set(['id', 'es', 'pt', 'fr', 'de', 'it', 'nl', 'ja', 'ar']);
const ENGLISH_FIRST_FORUM_HOSTS = [
  'blackhatworld.com',
  'warriorforum.com',
  'news.ycombinator.com',
  'indiehackers.com',
  'producthunt.com',
  'community.hubspot.com',
  'stackexchange.com',
  'stackoverflow.com',
];

const LANG_STOPWORDS: Record<string, Set<string>> = {
  en: new Set([
    'the', 'is', 'are', 'was', 'were', 'which', 'what', 'who', 'whom', 'whose',
    'when', 'where', 'why', 'how', 'with', 'for', 'from', 'that', 'this', 'these',
    'those', 'would', 'could', 'should', 'have', 'has', 'had', 'can', 'will',
    'my', 'your', 'our', 'their', 'some', 'any', 'best', 'help', 'about', 'into',
    'between', 'do', 'does', 'did',
  ]),
  id: new Set([
    'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'pada', 'adalah', 'ini',
    'itu', 'tidak', 'gak', 'nggak', 'bisa', 'dapat', 'atau', 'apa', 'bagaimana',
    'gimana', 'mengapa', 'kenapa', 'dimana', 'siapa', 'cara', 'rekomendasi',
    'pengalaman', 'terbaik', 'murah', 'harga', 'biaya', 'jasa', 'saya', 'aku',
    'gue', 'kamu', 'anda', 'kita', 'kami', 'kalau', 'kalo', 'jika', 'agar',
    'supaya', 'sudah', 'udah', 'belum', 'akan', 'mau', 'ingin', 'lebih', 'sangat',
    'banget', 'banyak', 'juga', 'sebagai', 'tentang', 'dalam', 'karena', 'soalnya',
    'apakah', 'buat', 'pakai', 'pake', 'saran', 'tanya', 'diskusi', 'terpercaya',
    'bagus', 'mantap', 'hasil', 'bisnis', 'toko', 'jual', 'beli', 'mana', 'saja',
    'aja', 'sih', 'dong', 'nih', 'ya', 'gan', 'agan', 'om', 'min', 'saat',
  ]),
  ms: new Set([
    'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'pada', 'adalah', 'ini',
    'itu', 'tidak', 'tak', 'boleh', 'dapat', 'atau', 'apa', 'bagaimana', 'macam',
    'mana', 'kenapa', 'siapa', 'cara', 'cadangan', 'pengalaman', 'terbaik', 'murah',
    'harga', 'kos', 'servis', 'saya', 'anda', 'kita', 'kami', 'kalau', 'jika',
    'sudah', 'belum', 'akan', 'mahu', 'hendak', 'lebih', 'sangat', 'banyak', 'juga',
    'mengenai', 'dalam', 'kerana', 'perkhidmatan', 'perniagaan', 'malaysia',
  ]),
  es: new Set([
    'que', 'de', 'el', 'la', 'los', 'las', 'en', 'y', 'para', 'con', 'por', 'como',
    'cual', 'cuales', 'es', 'son', 'mejor', 'mejores', 'opiniones', 'precio',
    'precios', 'recomendacion', 'recomendaciones', 'experiencia', 'experiencias',
    'empresa', 'empresas', 'foro', 'foros', 'ayuda', 'sobre', 'sin', 'pero', 'mas',
    'muy', 'tu', 'su', 'mi', 'cual', 'donde', 'cuando',
  ]),
  pt: new Set([
    'que', 'de', 'o', 'a', 'os', 'as', 'em', 'e', 'para', 'com', 'por', 'como',
    'qual', 'quais', 'sao', 'melhor', 'melhores', 'opiniao', 'opinioes', 'preco',
    'precos', 'recomendacao', 'recomendacoes', 'experiencia', 'empresa', 'empresas',
    'forum', 'ajuda', 'sobre', 'sem', 'mas', 'muito', 'seu', 'sua', 'meu', 'minha',
    'voce', 'vale', 'pena',
  ]),
  fr: new Set([
    'le', 'la', 'les', 'de', 'des', 'du', 'et', 'en', 'pour', 'avec', 'par', 'dans',
    'sur', 'est', 'sont', 'quel', 'quelle', 'quels', 'quelles', 'comment', 'pourquoi',
    'meilleur', 'meilleure', 'meilleurs', 'avis', 'tarif', 'tarifs', 'prix',
    'entreprise', 'entreprises', 'forum', 'aide', 'sans', 'mais', 'tres', 'mon', 'votre',
  ]),
  de: new Set([
    'der', 'die', 'das', 'und', 'in', 'zu', 'den', 'von', 'mit', 'ist', 'sind',
    'war', 'wie', 'was', 'welche', 'welcher', 'welches', 'warum', 'fuer', 'für',
    'auf', 'bei', 'nach', 'ueber', 'über', 'erfahrungen', 'bewertungen', 'bewertung',
    'preise', 'preis', 'empfehlung', 'vergleich', 'unternehmen', 'frage', 'fragen',
    'hilfe', 'beste', 'guenstig', 'günstig',
  ]),
  it: new Set([
    'che', 'di', 'il', 'la', 'i', 'gli', 'le', 'un', 'una', 'per', 'con', 'su',
    'come', 'quale', 'quali', 'perche', 'perché', 'migliore', 'migliori', 'opinioni',
    'recensioni', 'prezzi', 'prezzo', 'aziende', 'azienda', 'confronto', 'consiglio',
    'consigli', 'aiuto',
  ]),
  nl: new Set([
    'de', 'het', 'een', 'en', 'van', 'in', 'voor', 'met', 'op', 'is', 'zijn', 'wat',
    'welke', 'hoe', 'waarom', 'beste', 'ervaringen', 'kosten', 'prijs', 'prijzen',
    'advies', 'bedrijven', 'bedrijf', 'vergelijken', 'hulp',
  ]),
  vi: new Set([
    'của', 'và', 'là', 'cho', 'với', 'trong', 'có', 'không', 'được', 'các', 'những',
    'này', 'đó', 'như', 'thế', 'nào', 'tại', 'sao', 'đánh', 'giá', 'kinh', 'nghiệm',
    'tốt', 'nhất', 'uy', 'tín', 'dịch', 'vụ', 'diễn', 'đàn',
  ]),
  tr: new Set([
    've', 'bir', 'için', 'ile', 'bu', 'ne', 'nasıl', 'neden', 'hangi', 'en', 'iyi',
    'tavsiye', 'yorumları', 'yorum', 'fiyatları', 'fiyat', 'hakkında', 'yardım', 'forum',
  ]),
  pl: new Set([
    'i', 'w', 'na', 'z', 'do', 'nie', 'to', 'jest', 'są', 'jak', 'co', 'jaki',
    'jaka', 'jakie', 'dlaczego', 'dla', 'czy', 'najlepsze', 'opinie', 'cena',
    'ceny', 'forum', 'polecane', 'firm',
  ]),
};

const SCRIPT_PATTERNS: Record<string, RegExp> = {
  ja: /[\u3040-\u30ff\u4e00-\u9faf]/,
  ko: /[\uac00-\ud7af]/,
  th: /[\u0e00-\u0e7f]/,
  ar: /[\u0600-\u06ff]/,
};
const NON_LATIN_ANY_RE = /[\u3040-\u30ff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff]/;

function tokenizeWords(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function countStopwordHits(words: string[], lang: string): number {
  const set = LANG_STOPWORDS[lang];
  if (!set) return 0;
  let hits = 0;
  for (const w of words) {
    if (set.has(w)) hits += 1;
  }
  return hits;
}

function urlSlugText(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/[-_/]+/g, ' ');
  } catch {
    return '';
  }
}

function checkSerpLanguageEligibility(
  url: string,
  title: string,
  snippet: string,
  market: SearchMarket,
): { ok: boolean; reason?: string } {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return { ok: false, reason: 'Invalid URL.' };
  }
  const bareHost = host.replace(/^www\./, '');
  const sample = `${title} ${snippet} ${urlSlugText(url)}`.trim();

  // 1. Quora subdomain check
  const quoraSubMatch = host.match(/^([a-z]{2})\.quora\.com$/);
  if (quoraSubMatch) {
    const subCode = quoraSubMatch[1] === 'jp' ? 'ja' : quoraSubMatch[1];
    if (QUORA_LOCALIZED_SUBDOMAINS.has(quoraSubMatch[1]) && subCode !== market.code) {
      return { ok: false, reason: `Excluded: Quora thread (${quoraSubMatch[1]}.quora.com) is not in ${market.languageName}.` };
    }
  }

  // 2. Script-based languages vs Latin-script languages
  const targetScript = SCRIPT_PATTERNS[market.code];
  if (targetScript) {
    if (!targetScript.test(`${title} ${snippet}`)) {
      return { ok: false, reason: `Excluded: result text is not in ${market.languageName}.` };
    }
    return { ok: true };
  }
  if (NON_LATIN_ANY_RE.test(title)) {
    return { ok: false, reason: `Excluded: result script does not match ${market.languageName}.` };
  }

  const words = tokenizeWords(sample);
  const enHits = countStopwordHits(words, 'en');

  if (market.code === 'en') {
    for (const [lang, set] of Object.entries(LANG_STOPWORDS)) {
      if (lang === 'en') continue;
      let foreignHits = 0;
      for (const w of words) if (set.has(w)) foreignHits += 1;
      if (foreignHits >= 2 && enHits === 0) {
        return { ok: false, reason: 'Excluded: result appears to be in a non-English language.' };
      }
    }
    return { ok: true };
  }

  const targetHits = countStopwordHits(words, market.code);
  const isBareMainQuora = host === 'www.quora.com' || host === 'quora.com';
  if (isBareMainQuora && QUORA_LANGUAGES_WITH_EDITION.has(market.code) && !(targetHits >= 2 && enHits === 0)) {
    return { ok: false, reason: `Excluded: main English Quora thread is not in ${market.languageName}.` };
  }

  if (enHits >= 2 && targetHits === 0) {
    return { ok: false, reason: `Excluded: result appears to be English rather than ${market.languageName}.` };
  }
  if (enHits >= 3 && enHits > targetHits * 2) {
    return { ok: false, reason: `Excluded: result appears to be English rather than ${market.languageName}.` };
  }

  const isEnglishFirstHost =
    ENGLISH_FIRST_FORUM_HOSTS.some((h) => bareHost === h || bareHost.endsWith(`.${h}`)) ||
    (bareHost.endsWith('.quora.com') && !quoraSubMatch && !isBareMainQuora);
  if (isEnglishFirstHost && enHits >= 1 && targetHits === 0) {
    return { ok: false, reason: `Excluded: forum result is not in ${market.languageName}.` };
  }

  return { ok: true };
}

function checkHtmlLanguageMatches(html: string, title: string, market: SearchMarket): boolean {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);

  const targetScript = SCRIPT_PATTERNS[market.code];
  if (targetScript) {
    return targetScript.test(`${title} ${stripped}`);
  }

  const langAttr = html.match(/<html[^>]*\slang=["']([^"']+)["']/i)?.[1]?.split(/[-_]/)[0]?.toLowerCase() || '';
  const words = tokenizeWords(`${title} ${stripped}`);
  const enHits = countStopwordHits(words, 'en');

  if (market.code === 'en') {
    if (langAttr && langAttr !== 'en' && enHits <= 2) return false;
    return true;
  }

  const targetHits = countStopwordHits(words, market.code);
  if (langAttr === 'en' && targetHits < 4 && enHits >= 4) return false;
  if (enHits >= 6 && targetHits <= 1) return false;
  if (enHits >= 8 && enHits > targetHits * 2) return false;
  return true;
}

async function filterLiveForumResults(results: SerpResult[], market: SearchMarket = SEARCH_MARKETS[0]): Promise<SerpResult[]> {
  return await Promise.all(
    results.map(async (item) => {
      if (!item.eligible) return item;
      const url = item.url;
      try {
        // Check Discourse JSON first if URL matches Discourse topic pattern
        const discMatch = url.match(/^(https?:\/\/[^/]+\/t\/[^/?#]+\/\d+)(?:\/\d+)?(?:[?#].*)?$/i);
        if (discMatch) {
          const dr = await fetch(`${discMatch[1]}.json`, {
            signal: AbortSignal.timeout(4500),
            headers: { 'User-Agent': 'StraightSerpValidator/1.0', Accept: 'application/json' },
          }).catch(() => null);
          if (dr) {
            if (dr.status === 410 || dr.status === 404) {
              return { ...item, eligible: false, reason: `Excluded: HTTP ${dr.status} (thread removed)` };
            }
            if (dr.ok) {
              const dj = await dr.json().catch(() => null) as { closed?: boolean; archived?: boolean; deleted_at?: string | null; title?: string } | null;
              if (dj && (dj.closed || dj.archived || dj.deleted_at)) {
                return { ...item, eligible: false, reason: 'Excluded: thread is closed or archived' };
              }
              return item;
            }
          }
        }

        const r = await fetch(url, {
          signal: AbortSignal.timeout(4500),
          redirect: 'follow',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          },
        }).catch(() => null);
        if (!r) return item;
        if (r.status === 410 || r.status === 404) {
          return { ...item, eligible: false, reason: `Excluded: HTTP ${r.status} (dead thread URL)` };
        }
        if (r.ok) {
          const html = (await r.text().catch(() => '')).slice(0, 120_000);
          if (CLOSED_THREAD_HTML_RE.test(html)) {
            return { ...item, eligible: false, reason: 'Excluded: topic/comments are closed on this thread' };
          }
          if (html.length >= 200 && !checkHtmlLanguageMatches(html, item.title, market)) {
            return { ...item, eligible: false, reason: `Excluded: thread content is not in ${market.languageName}` };
          }
        }
      } catch {
        // timeout on bot probe — keep item if URL is a valid thread URL
      }
      return item;
    })
  );
}

function dataForSeoAuth() {
  const login = Deno.env.get('DATAFORSEO_LOGIN');
  const password = Deno.env.get('DATAFORSEO_PASSWORD');
  if (!login || !password) return null;
  return `Basic ${btoa(`${login}:${password}`)}`;
}

async function providerHealthCheck() {
  const dataforseo: ProviderHealth = !Deno.env.get('DATAFORSEO_LOGIN') || !Deno.env.get('DATAFORSEO_PASSWORD')
    ? { status: 'missing', detail: 'DATAFORSEO_LOGIN or DATAFORSEO_PASSWORD missing' }
    : { status: 'ok' };
  const google: ProviderHealth = !Deno.env.get('GOOGLE_SEARCH_API_KEY') || !Deno.env.get('GOOGLE_SEARCH_CX')
    ? { status: 'missing', detail: 'GOOGLE_SEARCH_API_KEY or GOOGLE_SEARCH_CX missing' }
    : { status: 'ok' };
  const serpapi: ProviderHealth = !Deno.env.get('SERPAPI_API_KEY')
    ? { status: 'missing', detail: 'SERPAPI_API_KEY missing' }
    : { status: 'ok' };

  if (dataforseo.status === 'ok') {
    const userData = await dataForSeoGet<DataForSeoUserDataResult>('appendix/user_data')
      .catch((error) => ({ health_error: (error as Error).message }));
    const userDataError = (userData as { health_error?: string })?.health_error;
    const money = (userData as DataForSeoResponse<DataForSeoUserDataResult>)?.tasks?.[0]?.result?.[0]?.money;
    const balance = typeof money?.balance === 'number' ? money.balance : null;

    const dfs = await dataForSeoPost<DataForSeoLabsKeywordItem>(
      'dataforseo_labs/google/keyword_suggestions/live',
      [{
        keyword: 'crm software',
        location_code: 2840,
        language_code: 'en',
        include_serp_info: true,
        include_seed_keyword: true,
        limit: 1,
      }]
    ).catch((error) => ({ health_error: (error as Error).message }));
    const error = (dfs as { health_error?: string })?.health_error;
    const task = (dfs as DataForSeoResponse<DataForSeoLabsKeywordItem>)?.tasks?.[0];
    const resultCount = task?.result?.length || 0;
    if (error) {
      dataforseo.status = 'error';
      dataforseo.detail = error === 'dataforseo_http_402'
        ? `Payment required. ${balance !== null ? `Balance: $${balance.toFixed(2)}. ` : ''}Check DataForSEO balance, subscription access, or cost limits.`
        : userDataError
          ? `${error}; account check also failed: ${userDataError}`
          : error;
    } else if (resultCount < 1) {
      dataforseo.status = 'error';
      dataforseo.detail = task?.status_message || 'No keyword rows returned';
    } else if (balance !== null) {
      dataforseo.detail = `Balance: $${balance.toFixed(2)}`;
    }
  }

  if (google.status === 'ok') {
    const result = await googleSearch('crm software', SEARCH_MARKETS[0])
      .then((data) => ({ count: data?.items?.length || 0 }))
      .catch((error) => ({ health_error: (error as Error).message }));
    if ('health_error' in result) {
      google.status = 'error';
      google.detail = result.health_error;
    } else if (result.count < 1) {
      google.status = 'error';
      google.detail = 'No search results returned';
    }
  }

  if (serpapi.status === 'ok') {
    const result = await serpApiSearch('crm software', SEARCH_MARKETS[0])
      .then((data) => ({ count: data?.organic_results?.length || 0, error: data?.error }))
      .catch((error) => ({ health_error: (error as Error).message }));
    if ('health_error' in result) {
      serpapi.status = 'error';
      serpapi.detail = result.health_error;
    } else if (result.error) {
      serpapi.status = 'error';
      serpapi.detail = result.error;
    } else if (result.count < 1) {
      serpapi.status = 'error';
      serpapi.detail = 'No organic results returned';
    }
  }

  return { dataforseo, google, serpapi };
}

async function dataForSeoPost<T>(path: string, body: unknown): Promise<DataForSeoResponse<T> | null> {
  const auth = dataForSeoAuth();
  if (!auth) return null;

  const r = await fetch(`https://api.dataforseo.com/v3/${path}`, {
    method: 'POST',
    headers: {
      'Authorization': auth,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`dataforseo_http_${r.status}`);
  const dfs = data as DataForSeoResponse<T>;
  if (dfs.status_code && dfs.status_code >= 40000) {
    throw new Error(`dataforseo_${dfs.status_code}_${dfs.status_message || 'error'}`);
  }
  const task = dfs.tasks?.[0];
  if (task?.status_code && task.status_code >= 40000) {
    throw new Error(`dataforseo_task_${task.status_code}_${task.status_message || 'error'}`);
  }
  return dfs;
}

async function dataForSeoGet<T>(path: string): Promise<DataForSeoResponse<T> | null> {
  const auth = dataForSeoAuth();
  if (!auth) return null;

  const r = await fetch(`https://api.dataforseo.com/v3/${path}`, {
    method: 'GET',
    headers: {
      'Authorization': auth,
      'Content-Type': 'application/json',
    },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`dataforseo_http_${r.status}`);
  const dfs = data as DataForSeoResponse<T>;
  if (dfs.status_code && dfs.status_code >= 40000) {
    throw new Error(`dataforseo_${dfs.status_code}_${dfs.status_message || 'error'}`);
  }
  const task = dfs.tasks?.[0];
  if (task?.status_code && task.status_code >= 40000) {
    throw new Error(`dataforseo_task_${task.status_code}_${task.status_message || 'error'}`);
  }
  return dfs;
}

function extractRedirectTargetFromQuery(wrapperUrl: string): string | null {
  try {
    const u = new URL(wrapperUrl);
    for (const param of ['url', 'q', 'u']) {
      const val = u.searchParams.get(param);
      if (val && /^https?:\/\//i.test(val) && !GOOGLE_REDIRECT_URL_RE.test(val)) {
        return val;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function resolveGoogleWrapperUrl(wrapperUrl: string): Promise<string | null> {
  const fromQuery = extractRedirectTargetFromQuery(wrapperUrl);
  if (fromQuery) return fromQuery;

  let current = wrapperUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    try {
      const resp = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      const loc = resp.headers.get('location');
      if (!loc) return null;
      const next = new URL(loc, current).href;
      if (!/^https?:\/\//i.test(next)) return null;
      if (!GOOGLE_REDIRECT_URL_RE.test(next)) return next;
      current = next;
    } catch {
      return null;
    }
  }
  return null;
}

async function resolveDataForSeoItems(items: DataForSeoSerpItem[] = []): Promise<DataForSeoSerpItem[]> {
  const organic = items
    .filter((item) => {
      const url = String(item?.url || '');
      return url && (!item?.type || item.type === 'organic');
    })
    .sort((a, b) => (a.rank_group || 999) - (b.rank_group || 999))
    .slice(0, 10);

  return await Promise.all(organic.map(async (item) => {
    const rawUrl = String(item.url || '');
    if (!GOOGLE_REDIRECT_URL_RE.test(rawUrl)) return item;
    const resolved = await resolveGoogleWrapperUrl(rawUrl);
    return resolved ? { ...item, url: resolved } : item;
  }));
}

function classifySerpItem(
  url: string,
  title: string,
  snippet: string,
  market: SearchMarket,
  liveLabel: string,
): SerpResult {
  const forumOk = isForumUrl(url);
  if (!forumOk) {
    return {
      title: title || url,
      url,
      platform: platformForUrl(url),
      reason: `Skipped because this ${liveLabel} result does not look like a public discussion page.`,
      eligible: false,
    };
  }
  const langCheck = checkSerpLanguageEligibility(url, title, snippet, market);
  return {
    title: title || url,
    url,
    platform: platformForUrl(url),
    reason: langCheck.ok
      ? `Forum or discussion-style result from ${liveLabel}.`
      : (langCheck.reason || `Skipped because result does not match ${market.languageName}.`),
    eligible: langCheck.ok,
  };
}

function mapDataForSeoSerpItems(items: DataForSeoSerpItem[] = [], market: SearchMarket = SEARCH_MARKETS[0]): SerpResult[] {
  return items
    .filter((item) => {
      const url = String(item?.url || '');
      return url && (!item?.type || item.type === 'organic') && !GOOGLE_REDIRECT_URL_RE.test(url);
    })
    .sort((a, b) => (a.rank_group || 999) - (b.rank_group || 999))
    .slice(0, 10)
    .map((item) => classifySerpItem(
      String(item.url || ''),
      String(item.title || item.url || ''),
      String(item.description || ''),
      market,
      'live Google SERP data',
    ));
}

async function dataForSeoTop10(keyword: string, market: SearchMarket): Promise<SerpResult[] | null> {
  const fetchTop10 = async (resolveGotoUrls: boolean) => {
    const taskBody = resolveGotoUrls
      ? [{
          keyword,
          location_code: market.locationCode,
          language_code: market.languageCode,
          se_domain: market.seDomain,
          depth: 10,
          // DataForSEO may return Google /goto wrappers by default. Resolve them
          // server-side before forum classification and live-thread validation.
          resolve_goto_urls: true,
        }]
      : [{
          keyword,
          location_code: market.locationCode,
          language_code: market.languageCode,
          se_domain: market.seDomain,
          depth: 10,
          resolve_goto_urls: false,
        }];
    const data = await dataForSeoPost<{ items?: DataForSeoSerpItem[] }>(
      'serp/google/organic/live/advanced',
      taskBody,
    ).catch((error) => {
      console.error('dataforseo_top10_failed', (error as Error).message);
      return null;
    });
    const rawItems = data?.tasks?.[0]?.result?.[0]?.items || [];
    const directMapped = mapDataForSeoSerpItems(rawItems, market);
    if (directMapped.length) return directMapped;
    if (!rawItems.length) return null;
    const resolvedItems = await resolveDataForSeoItems(rawItems);
    const resolvedMapped = mapDataForSeoSerpItems(resolvedItems, market);
    return resolvedMapped.length ? resolvedMapped : null;
  };

  const primary = await fetchTop10(true);
  if (primary) return primary;

  // Retry once without resolve_goto_urls when DataForSEO throttles redirect resolution.
  const mapped = await fetchTop10(false);
  return mapped && mapped.length ? mapped : null;
}

// ---- AI / Google visibility (GEO) citation check ----
type CitationResult = {
  keyword: string;
  language: string;
  brand: string | null;
  domain: string | null;
  google_organic: { found: boolean; position: number | null; url: string | null };
  ai_overview: { present: boolean; brand_mentioned: boolean };
  provider: string;
  checked_at: string;
};

function normHost(value: string): string {
  return value
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .trim();
}

// Given a keyword + brand/domain, check whether the brand is visible in Google's
// organic top 10 AND in Google's AI Overview (an LLM-generated answer) for that
// query. Uses the same DataForSEO live SERP call as dataForSeoTop10.
async function checkCitation(keyword: string, brand: string, domain: string, market: SearchMarket): Promise<CitationResult> {
  const checked_at = new Date().toISOString();
  const brandNorm = brand.trim().toLowerCase();
  const brandSlug = brandNorm.replace(/\s+/g, '');
  const domainNorm = domain ? normHost(domain) : '';
  const result: CitationResult = {
    keyword,
    language: market.code,
    brand: brand || null,
    domain: domain || null,
    google_organic: { found: false, position: null, url: null },
    ai_overview: { present: false, brand_mentioned: false },
    provider: 'live_serp',
    checked_at,
  };

  const data = await dataForSeoPost<{ items?: DataForSeoSerpItem[] }>(
    'serp/google/organic/live/advanced',
    [{
      keyword,
      location_code: market.locationCode,
      language_code: market.languageCode,
      se_domain: market.seDomain,
      depth: 10,
      resolve_goto_urls: true,
    }]
  ).catch((error) => {
    console.error('citation_check_failed', (error as Error).message);
    return null;
  });
  if (!data) return { ...result, provider: 'unavailable' };

  const items = (data?.tasks?.[0]?.result?.[0]?.items || []) as Array<DataForSeoSerpItem & { description?: string }>;

  for (const item of items) {
    if (item?.type !== 'organic') continue;
    const url = String(item.url || '');
    if (!url || GOOGLE_REDIRECT_URL_RE.test(url)) continue;
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { host = ''; }
    const haystack = `${String(item.title || '')} ${String(item.description || '')} ${url}`.toLowerCase();
    const domainMatch = !!domainNorm && host.includes(domainNorm);
    const brandMatch = !!brandNorm && (haystack.includes(brandNorm) || (brandSlug.length > 2 && host.includes(brandSlug)));
    if (domainMatch || brandMatch) {
      result.google_organic = { found: true, position: Number(item.rank_group) || null, url };
      break;
    }
  }

  const aiItem = items.find((it) => it?.type === 'ai_overview');
  if (aiItem) {
    result.ai_overview.present = true;
    const blob = JSON.stringify(aiItem).toLowerCase();
    result.ai_overview.brand_mentioned = !!(
      (domainNorm && blob.includes(domainNorm)) ||
      (brandNorm && blob.includes(brandNorm))
    );
  }

  return result;
}

async function dataForSeoKeywordIdeas(seed: string, market: SearchMarket): Promise<KeywordIdea[] | null> {
  const labsIdeas = await dataForSeoLabsKeywordIdeas(seed, market);
  if (labsIdeas?.length) return labsIdeas;

  const keywords = candidateKeywords(seed, market.code).slice(0, 100);
  const volumeData = await dataForSeoPost<DataForSeoKeywordItem>(
    'keywords_data/google_ads/search_volume/live',
    [{
      keywords,
      location_code: market.locationCode,
      language_code: market.languageCode,
    }]
  ).catch((error) => {
    console.error('dataforseo_keyword_volume_failed', (error as Error).message);
    return null;
  });
  const volumeRows = volumeData?.tasks?.[0]?.result || [];
  if (!volumeRows.length) return null;

  const rowsByKeyword = new Map(
    volumeRows.map((row) => [String(row.keyword || '').toLowerCase(), row])
  );
  const analyzed: Array<KeywordIdea & { score: number }> = [];

  for (const keyword of keywords) {
    const volumeRow = rowsByKeyword.get(keyword.toLowerCase());
    const volume = Math.max(0, Number(volumeRow?.search_volume || 0));
    const competitionIndex = Number(volumeRow?.competition_index ?? 50);
    const competition: 'Low' | 'Medium' | 'High' = competitionIndex <= 35 ? 'Low' : competitionIndex <= 70 ? 'Medium' : 'High';
    const forumModifier = FORUM_KEYWORD_MODIFIER_RE.test(keyword) ? 900 : 0;
    const score = volume + forumModifier - (competitionIndex * 8);

    analyzed.push({
      keyword,
      volume,
      competition,
      intent: `Google Ads competition is ${String(volumeRow?.competition || 'available').toLowerCase()}. Select it to scan Google top 10 for forum URLs.`,
      score,
    });
  }

  return analyzed
    .sort((a, b) => b.score - a.score)
    .map(({ keyword, volume, competition, intent }) => ({ keyword, volume, competition, intent }));
}

async function dataForSeoLabsKeywordIdeas(seed: string, market: SearchMarket): Promise<KeywordIdea[] | null> {
  const data = await dataForSeoPost<DataForSeoLabsKeywordItem>(
    'dataforseo_labs/google/keyword_suggestions/live',
    [{
      keyword: seed,
      location_code: market.locationCode,
      language_code: market.languageCode,
      include_seed_keyword: true,
      include_serp_info: true,
      limit: 100,
    }]
  ).catch((error) => {
    console.error('dataforseo_labs_keyword_suggestions_failed', (error as Error).message);
    return null;
  });
  const resultRows = data?.tasks?.[0]?.result || [];
  const rows = resultRows.flatMap((row) => Array.isArray(row.items) ? row.items : [row]);
  if (!rows.length) return null;

  const analyzed = rows
    .map((row) => {
      const keyword = String(row.keyword || '').trim();
      const volume = Math.max(0, Number(row.keyword_info?.search_volume || 0));
      const competitionScore = Number(row.keyword_info?.competition ?? 0.5);
      const difficulty = Number(row.keyword_properties?.keyword_difficulty ?? 50);
      const competitionLevel = String(row.keyword_info?.competition_level || '').toLowerCase();
      const competition: 'Low' | 'Medium' | 'High' = competitionLevel.includes('low') || competitionScore <= 0.35
        ? 'Low'
        : competitionLevel.includes('high') || competitionScore >= 0.7
          ? 'High'
          : 'Medium';
      const forumModifier = FORUM_KEYWORD_MODIFIER_RE.test(keyword) ? 900 : 0;
      const score = volume + forumModifier - (competitionScore * 700) - (difficulty * 12);

      return {
        keyword,
        volume,
        competition,
        intent: `DataForSEO reports ${volume.toLocaleString()} monthly searches with ${competition.toLowerCase()} paid competition. Select it to scan Google top 10 for forum URLs.`,
        score,
      };
    })
    .filter((idea) => idea.keyword && idea.volume > 0);

  return analyzed
    .sort((a, b) => b.score - a.score)
    .map(({ keyword, volume, competition, intent }) => ({ keyword, volume, competition, intent }));
}

async function googleSearch(keyword: string, market: SearchMarket = SEARCH_MARKETS[0]): Promise<GoogleSearchResponse | null> {
  const key = Deno.env.get('GOOGLE_SEARCH_API_KEY');
  const cx = Deno.env.get('GOOGLE_SEARCH_CX');
  if (!key || !cx) return null;

  const url = new URL('https://www.googleapis.com/customsearch/v1');
  url.searchParams.set('key', key);
  url.searchParams.set('cx', cx);
  url.searchParams.set('q', keyword);
  url.searchParams.set('num', '10');
  url.searchParams.set('hl', market.languageCode);
  url.searchParams.set('gl', market.gl);
  if (market.lr) url.searchParams.set('lr', market.lr);

  const r = await fetch(url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const googleError = (data as GoogleSearchResponse)?.error;
    const reason = googleError?.errors?.[0]?.reason || googleError?.status;
    const message = googleError?.message || googleError?.errors?.[0]?.message;
    throw new Error([
      `google_search_${r.status}`,
      reason ? `reason=${reason}` : '',
      message ? `message=${message}` : '',
    ].filter(Boolean).join('; '));
  }
  return data as GoogleSearchResponse;
}

function mapGoogleResults(data: GoogleSearchResponse, market: SearchMarket = SEARCH_MARKETS[0]): SerpResult[] {
  return (data.items || []).slice(0, 10).map((item) => {
    const resultUrl = String(item.link || '');
    return classifySerpItem(
      resultUrl,
      String(item.title || resultUrl),
      String(item.snippet || ''),
      market,
      'Google top 10',
    );
  });
}

async function googleTop10(keyword: string, market: SearchMarket): Promise<SerpResult[] | null> {
  const data = await googleSearch(keyword, market).catch((error) => {
    console.error('google_top10_failed', (error as Error).message);
    return null;
  });
  if (!data) return null;
  const mapped = mapGoogleResults(data, market);
  return mapped.length ? mapped : null;
}

async function serpApiSearch(keyword: string, market: SearchMarket = SEARCH_MARKETS[0]): Promise<SerpApiSearchResponse | null> {
  const apiKey = Deno.env.get('SERPAPI_API_KEY');
  if (!apiKey) return null;

  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google');
  url.searchParams.set('q', keyword);
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('hl', market.languageCode);
  url.searchParams.set('gl', market.gl);
  url.searchParams.set('num', '10');

  const r = await fetch(url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const message = (data as SerpApiSearchResponse)?.error;
    throw new Error(message ? `serpapi_http_${r.status}; message=${message}` : `serpapi_http_${r.status}`);
  }
  const serp = data as SerpApiSearchResponse;
  if (serp.error) throw new Error(`serpapi_${serp.error}`);
  return serp;
}

function mapSerpApiResults(data: SerpApiSearchResponse, market: SearchMarket = SEARCH_MARKETS[0]): SerpResult[] {
  return (data.organic_results || [])
    .filter((item) => item.link)
    .sort((a, b) => (a.position || 999) - (b.position || 999))
    .slice(0, 10)
    .map((item) => {
      const resultUrl = String(item.link || '');
      return classifySerpItem(
        resultUrl,
        String(item.title || resultUrl),
        String(item.snippet || ''),
        market,
        'live Google SERP data',
      );
    });
}

async function serpApiTop10(keyword: string, market: SearchMarket): Promise<SerpResult[] | null> {
  const data = await serpApiSearch(keyword, market).catch((error) => {
    console.error('serpapi_top10_failed', (error as Error).message);
    return null;
  });
  if (!data) return null;
  const results = mapSerpApiResults(data, market);
  return results.length ? results : null;
}

async function googleKeywordIdeas(seed: string, market: SearchMarket): Promise<KeywordIdea[] | null> {
  const keywords = candidateKeywords(seed, market.code).slice(0, 30);
  const analyzed: Array<KeywordIdea & { score: number }> = [];

  for (const keyword of keywords) {
    const data = await googleSearch(keyword, market).catch((error) => {
      console.error('google_keyword_failed', (error as Error).message);
      return null;
    });
    if (!data) return null;

    const results = mapGoogleResults(data, market);
    const totalResults = Number(data.searchInformation?.totalResults || 0);
    const forumCount = results.filter((result) => result.eligible).length;
    const lowCompetition = forumCount >= 2 && totalResults < 8_000_000;
    const mediumCompetition = forumCount >= 1 || totalResults < 20_000_000;
    const estimatedVolume = Math.max(
      250,
      Math.min(12_000, Math.round((Math.log10(Math.max(totalResults, 10)) * 850) + (forumCount * 420)))
    );
    const score = estimatedVolume + (forumCount * 900) - (lowCompetition ? 0 : 1200);

    analyzed.push({
      keyword,
      volume: estimatedVolume,
      competition: lowCompetition ? 'Low' : mediumCompetition ? 'Medium' : 'Medium',
      intent: forumCount > 0
        ? `${forumCount} forum-style result${forumCount === 1 ? '' : 's'} appeared in the top 10, so this has discussion-page potential.`
        : 'Search demand exists, but forum surfaces are weaker in the top 10.',
      score,
    });
  }

  return analyzed
    .sort((a, b) => b.score - a.score)
    .map((idea) => ({
      keyword: idea.keyword,
      volume: idea.volume,
      competition: idea.competition,
      intent: idea.intent,
    }));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.replace(/^Bearer\s+/i, '')) {
    return json({ error: 'unauthorized' }, 401);
  }

  const auth = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey!, Authorization: authHeader },
  });
  if (!auth.ok) return json({ error: 'unauthorized' }, 401);
  const user = await auth.json().catch(() => ({}));
  if (!user?.id) return json({ error: 'unauthorized' }, 401);

  try {
    const body = await req.json();
    if (body?.health === 'providers') {
      return json(await providerHealthCheck());
    }
    const market = resolveSearchMarket(body?.language);
    if (body?.citation_check) {
      const checkKeyword = String(body?.keyword || '').trim();
      if (!checkKeyword) return json({ error: 'keyword required' }, 400);
      return json(await checkCitation(
        checkKeyword,
        String(body?.brand || '').trim(),
        String(body?.domain || '').trim(),
        market,
      ));
    }
    const seed = String(body?.seed || '').trim();
    const keyword = String(body?.keyword || '').trim();
    if (!seed && !keyword) return json({ error: 'seed or keyword required' }, 400);

    if (!keyword) {
      const dataForSeoIdeas = await dataForSeoKeywordIdeas(seed, market);
      if (dataForSeoIdeas) {
        return json({
          keyword_ideas: dataForSeoIdeas,
          language: market.code,
          provider: 'live_keyword_data',
          provider_notice: null,
        });
      }

      const googleIdeas = await googleKeywordIdeas(seed, market);
      return json({
        keyword_ideas: googleIdeas || buildKeywordIdeas(seed, market.code),
        language: market.code,
        provider: googleIdeas ? 'live_keyword_data' : 'heuristic_keyword_model',
        provider_notice: googleIdeas
          ? null
          : 'Live keyword data is unavailable right now, so this is an estimated preview rather than live search volume.',
      });
    }

    const dataForSeoResults = await dataForSeoTop10(keyword, market);
    if (dataForSeoResults) {
      return json({
        serp_results: await filterLiveForumResults(dataForSeoResults, market),
        provider: 'live_serp',
        keyword,
        language: market.code,
        provider_notice: null,
      });
    }

    const googleResults = await googleTop10(keyword, market);
    if (googleResults) {
      return json({
        serp_results: await filterLiveForumResults(googleResults, market),
        provider: 'live_serp',
        keyword,
        language: market.code,
        provider_notice: null,
      });
    }

    const serpApiResults = await serpApiTop10(keyword, market);
    if (serpApiResults) {
      return json({
        serp_results: await filterLiveForumResults(serpApiResults, market),
        provider: 'live_serp',
        keyword,
        language: market.code,
        provider_notice: null,
      });
    }

    return json({
      serp_results: [],
      provider: 'unavailable',
      keyword,
      language: market.code,
      provider_notice: 'Live Google SERP access is temporarily unavailable right now. Please add direct forum thread URLs via New Order.',
    });
  } catch (e) {
    // Log the real error server-side; return a generic message (no vendor names).
    console.error('rank_forum_pages_failed', (e as Error).message);
    return json({ error: 'rank_forum_pages_failed' }, 500);
  }
});
