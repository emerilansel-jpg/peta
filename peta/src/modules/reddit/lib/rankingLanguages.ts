export type RankingKeywordIdea = {
  keyword: string;
  volume: number;
  competition: 'Low' | 'Medium' | 'High';
  intent: string;
};

export type RankingLanguageOption = {
  code: string;
  label: string;
  languageName: string;
  locationCode: number;
  gl: string;
  lr?: string;
  placeholder: string;
  seedExamples: readonly string[];
};

export const RANKING_LANGUAGES: readonly RankingLanguageOption[] = [
  {
    code: 'en',
    label: 'English (US)',
    languageName: 'English',
    locationCode: 2840,
    gl: 'us',
    lr: 'lang_en',
    placeholder: 'Example: SEO content, CRM software, AI writing tool...',
    seedExamples: ['crm software', 'ai writing tool', 'email marketing', 'project management'],
  },
  {
    code: 'id',
    label: 'Indonesian (ID)',
    languageName: 'Indonesian',
    locationCode: 2360,
    gl: 'id',
    lr: 'lang_id',
    placeholder: 'Contoh: jasa seo, aplikasi kasir, software akuntansi...',
    seedExamples: ['jasa seo', 'aplikasi kasir', 'software akuntansi', 'jasa pembuatan website'],
  },
  {
    code: 'ms',
    label: 'Malay (MY)',
    languageName: 'Malay',
    locationCode: 2458,
    gl: 'my',
    placeholder: 'Example: servis seo, sistem pos, hosting malaysia...',
    seedExamples: ['servis seo', 'sistem pos', 'hosting malaysia', 'perisian akaun'],
  },
  {
    code: 'es',
    label: 'Spanish (ES)',
    languageName: 'Spanish',
    locationCode: 2724,
    gl: 'es',
    lr: 'lang_es',
    placeholder: 'Ejemplo: agencia seo, software crm, email marketing...',
    seedExamples: ['agencia seo', 'software crm', 'email marketing', 'gestion de proyectos'],
  },
  {
    code: 'pt',
    label: 'Portuguese (BR)',
    languageName: 'Portuguese',
    locationCode: 2076,
    gl: 'br',
    lr: 'lang_pt',
    placeholder: 'Exemplo: agencia seo, software crm, automacao marketing...',
    seedExamples: ['agencia seo', 'software crm', 'automacao de marketing', 'sistema erp'],
  },
  {
    code: 'fr',
    label: 'French (FR)',
    languageName: 'French',
    locationCode: 2250,
    gl: 'fr',
    lr: 'lang_fr',
    placeholder: 'Exemple: agence seo, logiciel crm, outil emailing...',
    seedExamples: ['agence seo', 'logiciel crm', 'outil emailing', 'gestion de projet'],
  },
  {
    code: 'de',
    label: 'German (DE)',
    languageName: 'German',
    locationCode: 2276,
    gl: 'de',
    lr: 'lang_de',
    placeholder: 'Beispiel: seo agentur, crm software, projektmanagement...',
    seedExamples: ['seo agentur', 'crm software', 'email marketing tool', 'projektmanagement'],
  },
  {
    code: 'it',
    label: 'Italian (IT)',
    languageName: 'Italian',
    locationCode: 2380,
    gl: 'it',
    lr: 'lang_it',
    placeholder: 'Esempio: agenzia seo, software crm, gestionale...',
    seedExamples: ['agenzia seo', 'software crm', 'email marketing', 'software gestionale'],
  },
  {
    code: 'nl',
    label: 'Dutch (NL)',
    languageName: 'Dutch',
    locationCode: 2528,
    gl: 'nl',
    lr: 'lang_nl',
    placeholder: 'Voorbeeld: seo bureau, crm software, email marketing...',
    seedExamples: ['seo bureau', 'crm software', 'email marketing', 'projectmanagement'],
  },
  {
    code: 'ja',
    label: 'Japanese (JP)',
    languageName: 'Japanese',
    locationCode: 2392,
    gl: 'jp',
    lr: 'lang_ja',
    placeholder: '例: seo対策, crm ツール, メール配信...',
    seedExamples: ['seo対策', 'crm ツール', 'メール配信システム', 'プロジェクト管理'],
  },
  {
    code: 'ko',
    label: 'Korean (KR)',
    languageName: 'Korean',
    locationCode: 2410,
    gl: 'kr',
    lr: 'lang_ko',
    placeholder: '예: seo 대행, crm 솔루션, 협업 툴...',
    seedExamples: ['seo 대행', 'crm 솔루션', '이메일 마케팅', '협업 툴'],
  },
  {
    code: 'th',
    label: 'Thai (TH)',
    languageName: 'Thai',
    locationCode: 2764,
    gl: 'th',
    lr: 'lang_th',
    placeholder: 'ตัวอย่าง: รับทำ seo, ระบบ crm, โปรแกรมบัญชี...',
    seedExamples: ['รับทำ seo', 'ระบบ crm', 'โปรแกรมบัญชี', 'อีเมลมาร์เก็ตติ้ง'],
  },
  {
    code: 'vi',
    label: 'Vietnamese (VN)',
    languageName: 'Vietnamese',
    locationCode: 2704,
    gl: 'vn',
    lr: 'lang_vi',
    placeholder: 'Ví dụ: dịch vụ seo, phần mềm crm, email marketing...',
    seedExamples: ['dịch vụ seo', 'phần mềm crm', 'email marketing', 'quản lý dự án'],
  },
  {
    code: 'ar',
    label: 'Arabic (SA)',
    languageName: 'Arabic',
    locationCode: 2682,
    gl: 'sa',
    lr: 'lang_ar',
    placeholder: 'مثال: شركة سيو, نظام crm, التسويق الالكتروني...',
    seedExamples: ['شركة سيو', 'برنامج إدارة العملاء', 'تسويق الكتروني', 'إدارة المشاريع'],
  },
  {
    code: 'tr',
    label: 'Turkish (TR)',
    languageName: 'Turkish',
    locationCode: 2792,
    gl: 'tr',
    lr: 'lang_tr',
    placeholder: 'Örnek: seo ajansı, crm yazılımı, proje yönetimi...',
    seedExamples: ['seo ajansı', 'crm yazılımı', 'e-posta pazarlama', 'proje yönetimi'],
  },
  {
    code: 'pl',
    label: 'Polish (PL)',
    languageName: 'Polish',
    locationCode: 2616,
    gl: 'pl',
    lr: 'lang_pl',
    placeholder: 'Przykład: agencja seo, system crm, email marketing...',
    seedExamples: ['agencja seo', 'system crm', 'email marketing', 'zarządzanie projektami'],
  },
];

const LANGUAGE_ALIASES: Record<string, string> = {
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

const BY_CODE = new Map(RANKING_LANGUAGES.map((item) => [item.code, item]));

export function normalizeRankingLanguage(input?: string | null): string {
  const raw = (input || '').trim().toLowerCase();
  if (!raw) return 'en';
  if (BY_CODE.has(raw)) return raw;
  const primary = raw.split(/[-_]/)[0];
  if (BY_CODE.has(primary)) return primary;
  return LANGUAGE_ALIASES[raw] || 'en';
}

export function getRankingLanguageOption(input?: string | null): RankingLanguageOption {
  return BY_CODE.get(normalizeRankingLanguage(input)) || RANKING_LANGUAGES[0];
}

type TemplatePack = {
  questions: (base: string) => string[];
  prefixes: string[];
  suffixes: string[];
  forums: (base: string) => string[];
};

const TEMPLATE_PACKS: Record<string, TemplatePack> = {
  en: {
    questions: (b) => [
      `is ${b} worth it`,
      `how to choose ${b}`,
      `${b} pros and cons`,
      `${b} problems`,
      `${b} pricing`,
      `${b} reviews`,
      `${b} alternatives`,
      `${b} comparison`,
      `${b} vs competitors`,
      `${b} recommendations`,
    ],
    prefixes: ['best', 'top', 'cheap', 'affordable', 'recommended', 'trusted'],
    suffixes: ['for small business', 'for startups', 'for agencies', 'for freelancers', 'for ecommerce', 'for b2b'],
    forums: (b) => [`${b} forum`, `${b} discussion`, `${b} community`, `${b} quora`, `${b} stack exchange`, `${b} hubspot community`, `${b} indie hackers`],
  },
  id: {
    questions: (b) => [
      `rekomendasi ${b}`,
      `pengalaman pakai ${b}`,
      `review ${b}`,
      `harga ${b}`,
      `biaya ${b}`,
      `${b} terbaik`,
      `${b} terpercaya`,
      `${b} murah`,
      `cara memilih ${b}`,
      `kelebihan kekurangan ${b}`,
      `perbandingan ${b}`,
      `apakah ${b} bagus`,
    ],
    prefixes: ['rekomendasi', 'review', 'pengalaman', 'harga', 'pilihan', 'layanan'],
    suffixes: ['terbaik', 'terpercaya', 'murah', 'untuk umkm', 'untuk bisnis', 'indonesia'],
    forums: (b) => [
      `tanya ${b}`,
      `${b} quora indonesia`,
      `${b} diskusi`,
      `${b} kaskus`,
      `review ${b}`,
      `pengalaman ${b}`,
      `${b} bersosial`,
      `${b} ads.id`,
      `forum indonesia ${b}`,
    ],
  },
  ms: {
    questions: (b) => [`cadangan ${b}`, `pengalaman ${b}`, `ulasan ${b}`, `harga ${b}`, `${b} terbaik`, `${b} murah`, `cara pilih ${b}`],
    prefixes: ['cadangan', 'ulasan', 'harga', 'pilihan'],
    suffixes: ['terbaik', 'murah', 'malaysia', 'untuk perniagaan'],
    forums: (b) => [`${b} forum`, `${b} lowyat`, `${b} quora`, `${b} perbincangan`],
  },
  es: {
    questions: (b) => [`opiniones ${b}`, `recomendaciones ${b}`, `precio ${b}`, `mejor ${b}`, `como elegir ${b}`, `comparativa ${b}`, `alternativas ${b}`],
    prefixes: ['mejor', 'opiniones', 'precio', 'recomendacion'],
    suffixes: ['para empresas', 'para pymes', 'barato', 'espana'],
    forums: (b) => [`${b} foro`, `${b} foros`, `${b} quora`, `${b} comunidad`],
  },
  pt: {
    questions: (b) => [`recomendacao ${b}`, `avaliacoes ${b}`, `preco ${b}`, `melhor ${b}`, `como escolher ${b}`, `vale a pena ${b}`],
    prefixes: ['melhor', 'preco', 'opiniao', 'recomendacao'],
    suffixes: ['para empresas', 'para pequenas empresas', 'brasil', 'barato'],
    forums: (b) => [`${b} forum`, `${b} quora`, `${b} comunidade`, `${b} clube do hardware`],
  },
  fr: {
    questions: (b) => [`avis ${b}`, `tarif ${b}`, `meilleur ${b}`, `comment choisir ${b}`, `comparatif ${b}`, `retour experience ${b}`],
    prefixes: ['meilleur', 'avis', 'tarif', 'comparatif'],
    suffixes: ['pour entreprise', 'pour pme', 'france', 'pas cher'],
    forums: (b) => [`${b} forum`, `${b} quora`, `${b} discussion`, `${b} communaute`],
  },
  de: {
    questions: (b) => [`${b} erfahrungen`, `${b} bewertungen`, `${b} preise`, `${b} vergleich`, `empfehlung ${b}`, `${b} kosten`],
    prefixes: ['beste', 'erfahrungen', 'vergleich', 'empfehlung'],
    suffixes: ['fuer unternehmen', 'fuer kmu', 'deutschland', 'guenstig'],
    forums: (b) => [`${b} forum`, `${b} gutefrage`, `${b} diskussion`, `${b} quora`],
  },
  it: {
    questions: (b) => [`opinioni ${b}`, `recensioni ${b}`, `prezzi ${b}`, `miglior ${b}`, `come scegliere ${b}`, `confronto ${b}`],
    prefixes: ['miglior', 'opinioni', 'prezzi', 'recensioni'],
    suffixes: ['per aziende', 'per pmi', 'italia', 'economico'],
    forums: (b) => [`${b} forum`, `${b} quora`, `${b} discussione`, `${b} community`],
  },
  nl: {
    questions: (b) => [`${b} ervaringen`, `${b} reviews`, `${b} kosten`, `beste ${b}`, `${b} vergelijken`, `advies ${b}`],
    prefixes: ['beste', 'ervaringen', 'kosten', 'advies'],
    suffixes: ['voor bedrijven', 'voor mkb', 'nederland', 'goedkoop'],
    forums: (b) => [`${b} forum`, `${b} tweakers`, `${b} discussie`, `${b} quora`],
  },
  ja: {
    questions: (b) => [`${b} おすすめ`, `${b} 口コミ`, `${b} 評判`, `${b} 料金`, `${b} 比較`, `${b} 選び方`],
    prefixes: ['おすすめ', '比較', '評判'],
    suffixes: ['おすすめ', '口コミ', '料金', '比較'],
    forums: (b) => [`${b} 知恵袋`, `${b} 質問`, `${b} 掲示板`, `${b} フォーラム`],
  },
  ko: {
    questions: (b) => [`${b} 추천`, `${b} 후기`, `${b} 가격`, `${b} 비교`, `${b} 장단점`],
    prefixes: ['추천', '비교', '후기'],
    suffixes: ['추천', '후기', '비용', '비교'],
    forums: (b) => [`${b} 커뮤니티`, `${b} 질문`, `${b} 포럼`, `${b} 지식인`],
  },
  th: {
    questions: (b) => [`${b} แนะนำ`, `${b} รีวิว`, `${b} ราคา`, `เลือก ${b} ยังไง`],
    prefixes: ['แนะนำ', 'รีวิว', 'ราคา'],
    suffixes: ['แนะนำ', 'รีวิว', 'ราคาถูก', 'Pantip'],
    forums: (b) => [`${b} pantip`, `${b} ฟอรั่ม`, `${b} รีวิว`],
  },
  vi: {
    questions: (b) => [`đánh giá ${b}`, `kinh nghiệm ${b}`, `giá ${b}`, `${b} tốt nhất`, `nên chọn ${b}`],
    prefixes: ['đánh giá', 'kinh nghiệm', 'báo giá'],
    suffixes: ['tốt nhất', 'uy tín', 'cho doanh nghiệp'],
    forums: (b) => [`${b} diễn đàn`, `${b} thảo luận`, `${b} voz`, `${b} review`],
  },
  ar: {
    questions: (b) => [`افضل ${b}`, `تجارب ${b}`, `اسعار ${b}`, `مراجعة ${b}`, `توصيات ${b}`],
    prefixes: ['افضل', 'اسعار', 'تجارب'],
    suffixes: ['للشركات', 'موثوق', 'مراجعة'],
    forums: (b) => [`${b} منتدى`, `${b} نقاش`, `${b} تجارب`, `${b} كورا`],
  },
  tr: {
    questions: (b) => [`${b} tavsiye`, `${b} yorumları`, `${b} fiyatları`, `en iyi ${b}`, `${b} karşılaştırma`],
    prefixes: ['en iyi', 'tavsiye', 'yorumları'],
    suffixes: ['tavsiyesi', 'yorumları', 'fiyatları', 'forum'],
    forums: (b) => [`${b} forum`, `${b} ekşi`, `${b} tavsiye`, `${b} tartışma`],
  },
  pl: {
    questions: (b) => [`${b} opinie`, `${b} cena`, `najlepsze ${b}`, `${b} forum`, `polecane ${b}`],
    prefixes: ['najlepsze', 'opinie', 'polecane'],
    suffixes: ['opinie', 'dla firm', 'cena', 'forum'],
    forums: (b) => [`${b} forum`, `${b} dyskusja`, `${b} wykop`, `${b} opinie`],
  },
};

const FORUM_INTENT_RE = /\b(forum|forums|community|komunitas|discussion|diskusi|tanya|pertanyaan|rekomendasi|pengalaman|review|ulasan|kaskus|quora|bersosial|ads\.id|diskusiwebhosting|stack\s*exchange|indie\s*hackers|hubspot|lowyat|foro|foros|comunidad|preguntas|recomendaciones|opiniones|experiencias|communaute|avis|conseils|frage|fragen|bewertungen|erfahrungen|duvidas|perguntas|recomendacoes|yorum|tavsiye|opinie|recenzje|diễn đàn|thảo luận|đánh giá|pantip)\b|口コミ|評判|質問|掲示板|知恵袋|후기|추천|포럼|커뮤니티|รีวิว|แนะนำ|منتدى|نقاش/i;

export function buildLocalizedKeywordIdeas(seed: string, language?: string | null): RankingKeywordIdea[] {
  const lang = normalizeRankingLanguage(language);
  const pack = TEMPLATE_PACKS[lang] || TEMPLATE_PACKS.en;
  const base = seed.trim().toLowerCase() || 'growth tool';
  const score = Array.from(base).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const volumeBase = 900 + (score % 9) * 260;

  const generated: Array<{ keyword: string; volumeOffset: number; competition: 'Low' | 'Medium' | 'High'; intent: string }> = [];
  const seen = new Set<string>();
  const push = (keyword: string, volumeOffset: number, competition: 'Low' | 'Medium' | 'High', intent: string) => {
    const clean = keyword.replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    generated.push({ keyword: clean, volumeOffset, competition, intent });
  };

  push(base, 1950, 'Medium', 'Exact seed query.');
  for (const q of pack.questions(base)) {
    push(q, 1850 - generated.length * 18, 'Low', 'Decision-stage query that often surfaces public discussions.');
  }
  for (const prefix of pack.prefixes) {
    const joinedPrefix = base.startsWith(`${prefix.toLowerCase()} `) ? base : `${prefix} ${base}`;
    for (const suffix of pack.suffixes) {
      const candidate = base.includes(suffix.toLowerCase()) ? joinedPrefix : `${joinedPrefix} ${suffix}`;
      push(candidate, 1550 - generated.length * 10, 'Low', 'Localized modifier query.');
    }
  }
  for (const f of pack.forums(base)) {
    push(f, 950 - generated.length * 4, 'Low', 'Forum/community modifier increases chance of discussion pages.');
  }

  return generated.map((item, index) => ({
    keyword: item.keyword,
    volume: Math.max(20, volumeBase + item.volumeOffset - index * 15),
    competition: item.competition,
    intent: item.intent,
  }));
}

export function buildLocalizedForumProbes(seed: string, language?: string | null): RankingKeywordIdea[] {
  const lang = normalizeRankingLanguage(language);
  const pack = TEMPLATE_PACKS[lang] || TEMPLATE_PACKS.en;
  const base = seed.trim();
  if (!base) return [];
  const seen = new Set<string>();
  return [...pack.forums(base), ...pack.questions(base).slice(0, 3)]
    .map((kw) => kw.replace(/\s+/g, ' ').trim())
    .filter((kw) => {
      const k = kw.toLowerCase();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((keyword) => ({
      keyword,
      volume: 0,
      competition: 'Low' as const,
      intent: 'Localized discussion probe for Google top 10 forum discovery.',
    }));
}

export function selectKeywordsToScan(
  ideas: RankingKeywordIdea[],
  seed: string,
  language?: string | null,
  limit = 20,
): RankingKeywordIdea[] {
  const seedText = seed.trim();
  const seedKey = seedText.toLowerCase();
  const byVolume = [...ideas].sort((a, b) => b.volume - a.volume);
  const exact = byVolume.find((idea) => idea.keyword.trim().toLowerCase() === seedKey);
  const exactSeed: RankingKeywordIdea = exact || {
    keyword: seedText,
    volume: 0,
    competition: 'Medium',
    intent: 'Exact seed query supplied by the client.',
  };

  const realForumIntent = byVolume.filter((idea) => idea.volume > 0 && FORUM_INTENT_RE.test(idea.keyword));
  const realOther = byVolume.filter((idea) => idea.volume > 0 && !FORUM_INTENT_RE.test(idea.keyword));
  const fallbackIdeas = byVolume.filter((idea) => idea.volume <= 0);
  const probes = buildLocalizedForumProbes(seedText, language);

  // Keep real high-volume keywords dominant, while ensuring localized
  // discussion probes are scanned when live keyword data lacks forum intent.
  const minDiscussionProbes = normalizeRankingLanguage(language) === 'en' ? 4 : 6;
  const missingDiscussionProbes = realForumIntent.length < minDiscussionProbes
    ? probes.slice(0, minDiscussionProbes - realForumIntent.length)
    : [];
  const reservedProbeSlots = missingDiscussionProbes.length;
  const realSlots = Math.max(0, limit - 1 - reservedProbeSlots);

  const realForumItems = realForumIntent.filter((idea) => idea.keyword.trim().toLowerCase() !== seedKey);
  const realOtherItems = realOther.filter((idea) => idea.keyword.trim().toLowerCase() !== seedKey);

  const ordered = [
    exactSeed,
    ...realForumItems,
    ...missingDiscussionProbes,
    ...realOtherItems.slice(0, realSlots),
    ...realOtherItems,
    ...fallbackIdeas,
    ...probes,
  ];

  const seen = new Set<string>();
  return ordered.filter((idea) => {
    const key = idea.keyword.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit);
}
