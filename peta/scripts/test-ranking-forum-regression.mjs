import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../supabase/functions/rank-forum-pages/index.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source.replace(/^import .*;\s*/m, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

let handler;
let dataForSeoMode = 'direct';
let googleFallback = false;
let serpApiFallback = false;
let dataForSeoKeywordMode = 'labs';
let capturedRequests = [];
const directForumUrl = 'https://community.hubspot.com/t5/CRM/How-do-I-choose-a-CRM/td-p/123456';
const idKaskusUrl = 'https://www.kaskus.co.id/thread/5f123abc/rekomendasi-jasa-seo-terbaik';
const idQuoraUrl = 'https://id.quora.com/Apa-jasa-SEO-terbaik-di-Indonesia';
const idBersosialUrl = 'https://www.bersosial.com/threads/review-jasa-seo-terpercaya.12345/';
const idAdsIdUrl = 'https://ads.id/forums/index.php?threads/jasa-seo-indonesia.777/';
const idDiskusiUrl = 'https://www.diskusiwebhosting.com/threads/tanya-jasa-seo.456/';
const idDiscourseUrl = 'https://komunitas.example.id/t/diskusi-seo-lokal/42';
const enQuoraForumUrl1 = 'https://www.quora.com/Which-are-the-best-forums-for-SEO';
const enQuoraForumUrl2 = 'https://www.quora.com/What-are-the-best-forums-to-help-my-websites-SEO';
const enQuoraForumUrl3 = 'https://www.quora.com/What-are-some-of-the-best-SEO-forums';
const enHtmlBodyForumUrl = 'https://forum.example.com/topic/12345';
const nonForumLeadsIdUrl = 'https://leads.id/pricing';
const kaskusProductUrl = 'https://www.kaskus.co.id/product/12345/jasa-seo';
const gotoUrl = 'https://google.com/goto?url=encoded-destination';
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });

const idForumUrls = [
  idKaskusUrl,
  idQuoraUrl,
  idBersosialUrl,
  idAdsIdUrl,
  idDiskusiUrl,
  idDiscourseUrl,
];

const idThreadHtml = '<html><html lang="id"><body><p>Diskusi ini membahas cara memilih jasa seo yang bagus untuk bisnis online di Indonesia agar hasil pencarian Google lebih baik dan aman jangka panjang tanpa melanggar pedoman.</p></body></html>';
const enThreadHtml = '<html lang="en"><body><p>Which are the best forums for SEO and how should you evaluate them for your website? Here is a detailed breakdown of the best English communities where you can ask questions and share your thoughts with other marketers.</p></body></html>';

vm.runInNewContext(code, {
  Request,
  Response,
  URL,
  AbortSignal,
  btoa: (value) => Buffer.from(value, 'binary').toString('base64'),
  console,
  Deno: {
    env: {
      get: (key) => ({
        SUPABASE_URL: 'https://db.test',
        SUPABASE_ANON_KEY: 'anon',
        DATAFORSEO_LOGIN: 'login',
        DATAFORSEO_PASSWORD: 'password',
        GOOGLE_SEARCH_API_KEY: googleFallback ? 'google-key' : undefined,
        GOOGLE_SEARCH_CX: googleFallback ? 'google-cx' : undefined,
        SERPAPI_API_KEY: serpApiFallback ? 'serpapi-key' : undefined,
      })[key],
    },
    serve: (fn) => { handler = fn; },
  },
  fetch: async (requestUrl, init) => {
    const url = String(requestUrl);
    const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
    capturedRequests.push({ url, body: parsedBody });
    if (url.endsWith('/auth/v1/user')) return response({ id: 'user-1' });

    if (url.includes('api.dataforseo.com/v3/dataforseo_labs/google/keyword_suggestions/live')) {
      if (dataForSeoKeywordMode === 'error' || dataForSeoKeywordMode === 'empty_labs') {
        return dataForSeoKeywordMode === 'error'
          ? response({ error: 'provider down' }, 500)
          : response({ status_code: 20000, tasks: [{ status_code: 20000, result: [] }] });
      }
      const reqTask = parsedBody?.[0] || {};
      const items = reqTask.language_code === 'id'
        ? [
            { keyword: 'jasa seo', keyword_info: { search_volume: 5400, competition: 0.4, competition_level: 'MEDIUM' }, keyword_properties: { keyword_difficulty: 35 } },
            { keyword: 'rekomendasi jasa seo', keyword_info: { search_volume: 170, competition: 0.2, competition_level: 'LOW' }, keyword_properties: { keyword_difficulty: 20 } },
          ]
        : [
            { keyword: 'crm software', keyword_info: { search_volume: 12000, competition: 0.7, competition_level: 'HIGH' }, keyword_properties: { keyword_difficulty: 65 } },
          ];
      return response({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ items }] }] });
    }

    if (url.includes('api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live')) {
      if (dataForSeoKeywordMode === 'error') return response({ error: 'provider down' }, 500);
      const keywords = parsedBody?.[0]?.keywords || [];
      return response({
        status_code: 20000,
        tasks: [{
          status_code: 20000,
          result: keywords.slice(0, 5).map((kw, idx) => ({
            keyword: kw,
            search_volume: 500 - idx * 50,
            competition: 'LOW',
            competition_index: 20,
          })),
        }],
      });
    }

    if (url.includes('api.dataforseo.com')) {
      if (dataForSeoMode === 'error') return response({ error: 'provider down' }, 500);
      const items = dataForSeoMode === 'direct'
        ? [{ type: 'organic', title: 'HubSpot discussion', url: directForumUrl, rank_group: 1 }]
        : dataForSeoMode === 'id_forums'
          ? [
              { type: 'organic', title: 'Rekomendasi Jasa SEO - Kaskus', url: idKaskusUrl, rank_group: 1 },
              { type: 'organic', title: 'Apa jasa SEO terbaik? - Quora', url: idQuoraUrl, rank_group: 2 },
              { type: 'organic', title: 'Review Jasa SEO - Bersosial', url: idBersosialUrl, rank_group: 3 },
              { type: 'organic', title: 'Jasa SEO Indonesia - Ads.id', url: idAdsIdUrl, rank_group: 4 },
              { type: 'organic', title: 'Tanya Jasa SEO - DWH', url: idDiskusiUrl, rank_group: 5 },
              { type: 'organic', title: 'Diskusi SEO Lokal', url: idDiscourseUrl, rank_group: 6 },
              { type: 'organic', title: 'Which are the best forums for SEO?', url: enQuoraForumUrl1, rank_group: 7 },
              { type: 'organic', title: 'What are the best forums to help my websites SEO?', url: enQuoraForumUrl2, rank_group: 8 },
              { type: 'organic', title: 'What are some of the best SEO forums?', url: enQuoraForumUrl3, rank_group: 9 },
              { type: 'organic', title: 'SEO Forum 2026', url: enHtmlBodyForumUrl, rank_group: 10 },
            ]
          : dataForSeoMode === 'id_non_forum'
            ? [
                { type: 'organic', title: 'Leads Pricing (not ads.id)', url: nonForumLeadsIdUrl, rank_group: 1 },
                { type: 'organic', title: 'Kaskus FJB Product (not thread)', url: kaskusProductUrl, rank_group: 2 },
              ]
          : dataForSeoMode === 'mixed'
            ? [{ type: 'organic', title: 'Wrapper', url: gotoUrl, rank_group: 1 }, { type: 'organic', title: 'Direct thread', url: directForumUrl, rank_group: 2 }]
            : dataForSeoMode === 'wrapper'
              ? [{ type: 'organic', title: 'Wrapper', url: gotoUrl, rank_group: 1 }]
              : dataForSeoMode === 'invalid'
                ? [{ type: 'paid', title: 'No URL', rank_group: 1 }, { type: 'organic', title: 'Missing URL', rank_group: 2 }]
                : [];
      return response({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ items }] }] });
    }

    if (url.includes('googleapis.com')) {
      return response({ items: [{ title: 'Fallback forum thread', link: directForumUrl }] });
    }

    if (url.includes('serpapi.com')) {
      return response({ organic_results: [{ title: 'SerpAPI ID Quora', link: idQuoraUrl, position: 1 }] });
    }

    if (url.endsWith('.json') && url.includes('/t/diskusi-seo-lokal/42.json')) {
      return response({ closed: false, archived: false, deleted_at: null });
    }

    if (url === directForumUrl) return new Response('<html><body>Open discussion thread with enough context.</body></html>', { status: 200 });
    if (idForumUrls.includes(url)) return new Response(idThreadHtml, { status: 200 });
    if (url === enHtmlBodyForumUrl || url === enQuoraForumUrl1 || url === enQuoraForumUrl2 || url === enQuoraForumUrl3) {
      return new Response(enThreadHtml, { status: 200 });
    }
    if (url === nonForumLeadsIdUrl || url === kaskusProductUrl) {
      return new Response('<html><body>Open discussion thread with enough context.</body></html>', { status: 200 });
    }
    throw new Error(`Unexpected network boundary: ${url}`);
  },
});

const run = async (body = { keyword: 'crm software' }) => {
  capturedRequests = [];
  const result = await handler(new Request('https://edge.test', {
    method: 'POST',
    headers: { Authorization: 'Bearer test' },
    body: JSON.stringify(body),
  }));
  return result.json();
};

const assertDirect = (payload, message) => {
  assert.equal(payload.provider, 'live_serp', message);
  assert.ok(payload.serp_results.some((item) => item.url === directForumUrl && item.eligible), message);
  assert.ok(payload.serp_results.every((item) => !/google\.[a-z.]+\/(?:goto|url|aclk)/i.test(item.url)), 'Returned SERP URLs must not be Google redirect wrappers');
};

dataForSeoMode = 'direct';
googleFallback = false;
assertDirect(await run(), 'Direct DataForSEO forum result must survive');

dataForSeoMode = 'mixed';
assertDirect(await run(), 'Mixed direct and wrapper results must keep the direct result');

dataForSeoMode = 'wrapper';
const wrapperOnly = await run();
assert.equal(wrapperOnly.provider, 'unavailable', 'Wrapper-only DataForSEO results must not be reported as live SERP data');
assert.equal(wrapperOnly.serp_results.length, 0);

dataForSeoMode = 'invalid';
const invalidOnly = await run();
assert.equal(invalidOnly.provider, 'unavailable', 'Missing/non-organic DataForSEO rows must trigger fallback');

dataForSeoMode = 'error';
googleFallback = true;
const fallback = await run();
assertDirect(fallback, 'Google fallback must run when DataForSEO fails');

dataForSeoMode = 'wrapper';
const citation = await run({ citation_check: true, keyword: 'crm software', brand: 'Example', domain: 'example.com' });
assert.equal(citation.google_organic.found, false, 'Citation checks must ignore unresolved Google redirect URLs');
assert.equal(citation.google_organic.url, null);

// Multi-language keyword research & SERP checks (Indonesian)
dataForSeoKeywordMode = 'labs';
const idSeedResult = await run({ seed: 'jasa seo', language: 'id' });
assert.equal(idSeedResult.language, 'id', 'Keyword ideas response must echo normalized language code');
assert.equal(idSeedResult.provider, 'live_keyword_data');
const labsPayload = capturedRequests.find((r) => r.url.includes('keyword_suggestions/live'))?.body?.[0];
assert.equal(labsPayload.location_code, 2360, 'Indonesian search must query DataForSEO location_code 2360 (Indonesia)');
assert.equal(labsPayload.language_code, 'id', 'Indonesian search must query DataForSEO language_code id');
assert.ok(idSeedResult.keyword_ideas.some((idea) => idea.keyword === 'jasa seo'), 'Indonesian live ideas must survive');

// Empty DataForSEO Labs falls back to Indonesian Google Ads Search Volume candidates (no English templates)
dataForSeoKeywordMode = 'empty_labs';
const idVolumeFallback = await run({ seed: 'jasa seo', language: 'Indonesian' });
assert.equal(idVolumeFallback.language, 'id', 'Alias "Indonesian" must resolve to id');
const adsPayload = capturedRequests.find((r) => r.url.includes('search_volume/live'))?.body?.[0];
assert.equal(adsPayload.location_code, 2360);
assert.equal(adsPayload.language_code, 'id');
assert.ok(adsPayload.keywords.every((kw) => !/\bworth it\b|\bsmall business\b/i.test(kw)), 'Indonesian keyword templates must not inject English phrases');

// Heuristic fallback when all keyword providers fail must also stay localized
dataForSeoKeywordMode = 'error';
googleFallback = false;
const idHeuristic = await run({ seed: 'jasa seo', language: 'id' });
assert.equal(idHeuristic.provider, 'heuristic_keyword_model');
assert.ok(idHeuristic.keyword_ideas.every((idea) => !/\bworth it\b|\bsmall business\b/i.test(idea.keyword)), 'Indonesian heuristic ideas must stay Indonesian');

// Indonesian SERP scan: verifies location_code/language_code and Indonesian forum URL detection
dataForSeoMode = 'id_forums';
const idSerp = await run({ keyword: 'rekomendasi jasa seo', language: 'id' });
assert.equal(idSerp.provider, 'live_serp');
assert.equal(idSerp.language, 'id');
const serpPayload = capturedRequests.find((r) => r.url.includes('serp/google/organic/live/advanced'))?.body?.[0];
assert.equal(serpPayload.location_code, 2360, 'Indonesian SERP scan must target Indonesia (2360)');
assert.equal(serpPayload.language_code, 'id', 'Indonesian SERP scan must use language_code id');
assert.equal(serpPayload.se_domain, 'google.co.id', 'Indonesian SERP scan must use google.co.id');
for (const expectedUrl of idForumUrls) {
  assert.ok(idSerp.serp_results.some((r) => r.url === expectedUrl && r.eligible), `Expected Indonesian forum URL to be eligible: ${expectedUrl}`);
}
for (const enUrl of [enQuoraForumUrl1, enQuoraForumUrl2, enQuoraForumUrl3, enHtmlBodyForumUrl]) {
  assert.ok(!idSerp.serp_results.some((r) => r.url === enUrl && r.eligible), `English forum URL must be excluded when language is Indonesian: ${enUrl}`);
}

dataForSeoMode = 'id_non_forum';
const idNonForum = await run({ keyword: 'jasa seo', language: 'id' });
assert.ok(!idNonForum.serp_results.some((r) => r.url === nonForumLeadsIdUrl && r.eligible), 'Non-forum domain leads.id must NOT falsely match ads.id');
assert.ok(!idNonForum.serp_results.some((r) => r.url === kaskusProductUrl && r.eligible), 'Kaskus FJB product listing must NOT be treated as a forum thread');

// Localized Quora URL (id.quora.com) must be excluded when user searches in English
dataForSeoMode = 'id_forums';
const enSearchOnIdSerp = await run({ keyword: 'seo forum', language: 'en' });
assert.ok(!enSearchOnIdSerp.serp_results.some((r) => r.url === idQuoraUrl && r.eligible), 'id.quora.com must be excluded when language is English');
assert.ok(enSearchOnIdSerp.serp_results.some((r) => r.url === enQuoraForumUrl1 && r.eligible), 'English Quora must remain eligible when language is English');

// Google CSE & SerpAPI fallbacks must forward hl/gl/lr for selected language
dataForSeoMode = 'error';
googleFallback = true;
await run({ keyword: 'jasa seo', language: 'id' });
const googleReq = capturedRequests.find((r) => r.url.includes('googleapis.com/customsearch/v1'))?.url || '';
assert.ok(googleReq.includes('hl=id') && googleReq.includes('gl=id') && googleReq.includes('lr=lang_id'), 'Google CSE fallback must pass hl=id, gl=id, lr=lang_id');

googleFallback = false;
serpApiFallback = true;
const serpApiRes = await run({ keyword: 'jasa seo', language: 'id' });
const serpApiReq = capturedRequests.find((r) => r.url.includes('serpapi.com/search.json'))?.url || '';
assert.ok(serpApiReq.includes('hl=id') && serpApiReq.includes('gl=id'), 'SerpAPI fallback must pass hl=id and gl=id');
assert.ok(serpApiRes.serp_results.some((r) => r.url === idQuoraUrl && r.eligible));

// Citation check in Indonesian must target location_code 2360 and language_code id
dataForSeoMode = 'id_forums';
serpApiFallback = false;
await run({ citation_check: true, keyword: 'jasa seo', brand: 'ContohBrand', domain: 'contoh.id', language: 'id' });
const citationPayload = capturedRequests.find((r) => r.url.includes('serp/google/organic/live/advanced'))?.body?.[0];
assert.equal(citationPayload.location_code, 2360);
assert.equal(citationPayload.language_code, 'id');

// Verify frontend rankingLanguages.ts stays in sync with rank-forum-pages markets and generates localized keywords
const rankingLanguagesSource = readFileSync(new URL('../src/modules/reddit/lib/rankingLanguages.ts', import.meta.url), 'utf8');
const rankingLanguagesJs = ts.transpileModule(rankingLanguagesSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const langMod = { exports: {} };
vm.runInNewContext(rankingLanguagesJs, { module: langMod, exports: langMod.exports, Set, Map, Array, Object, String, Number, Math, RegExp });
const { RANKING_LANGUAGES, buildLocalizedKeywordIdeas, selectKeywordsToScan, normalizeRankingLanguage } = langMod.exports;

assert.equal(normalizeRankingLanguage('Indonesian'), 'id');
assert.equal(normalizeRankingLanguage('id-ID'), 'id');
assert.equal(normalizeRankingLanguage('unknown'), 'en');
assert.ok(RANKING_LANGUAGES.some((l) => l.code === 'id' && l.locationCode === 2360));
const localIdIdeas = buildLocalizedKeywordIdeas('jasa seo', 'id');
assert.ok(localIdIdeas.length >= 15);
assert.ok(localIdIdeas.every((i) => !/\bworth it\b|\bsmall business\b/i.test(i.keyword)), 'Frontend Indonesian ideas must not contain English templates');
const selectedForId = selectKeywordsToScan(
  [
    { keyword: 'jasa seo', volume: 5400, competition: 'Medium', intent: 'live' },
    { keyword: 'harga jasa seo', volume: 1300, competition: 'Medium', intent: 'live' },
    { keyword: 'jasa seo jakarta', volume: 1000, competition: 'High', intent: 'live' },
  ],
  'jasa seo',
  'id',
  20,
);
assert.equal(selectedForId[0].keyword, 'jasa seo');
assert.ok(selectedForId.some((i) => i.keyword === 'harga jasa seo' && i.volume === 1300), 'Real DataForSEO volume must be preserved');
assert.ok(selectedForId.some((i) => /kaskus|forum|quora/i.test(i.keyword)), 'Localized discussion probes should supplement sparse commercial ideas');
assert.ok(selectedForId.every((i) => !/\bworth it\b|\bsmall business\b/i.test(i.keyword)), 'Selected Indonesian scan list must never inject English keywords');

// Verify generate-forum-comment Edge Function honors target language
const genCommentSource = readFileSync(new URL('../supabase/functions/generate-forum-comment/index.ts', import.meta.url), 'utf8');
const genCommentCode = ts.transpileModule(genCommentSource.replace(/^import .*;\s*/m, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
let genHandler;
let capturedDeepSeekMessages = [];
vm.runInNewContext(genCommentCode, {
  Request, Response, URL, AbortSignal, console,
  Deno: {
    env: { get: (k) => ({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', DEEPSEEK_API_KEY: 'test' })[k] },
    serve: (fn) => { genHandler = fn; },
  },
  fetch: async (requestUrl, init) => {
    const url = String(requestUrl);
    if (url.endsWith('/auth/v1/user')) return response({ id: 'user-1' });
    if (url.includes('straight_ai_settings')) return response([]);
    if (url.includes('api.deepseek.com')) {
      const payload = JSON.parse(String(init.body));
      capturedDeepSeekMessages = payload.messages || [];
      return response({ choices: [{ message: { content: 'Kalau cari jasa seo, coba cek portfolio dan laporan bulanannya. Salah satu opsi yang rapi di contoh.id.' } }] });
    }
    if (url === idKaskusUrl) return new Response('<html><body>Diskusi panjang tentang rekomendasi jasa seo di Indonesia untuk bisnis kecil dan menengah agar hasil lebih optimal.</body></html>', { status: 200 });
    throw new Error(`Unexpected URL in generate-forum-comment test: ${url}`);
  },
});
const genRes = await (await genHandler(new Request('https://edge.test', {
  method: 'POST',
  headers: { Authorization: 'Bearer test' },
  body: JSON.stringify({
    target_url: idKaskusUrl,
    platform: 'Kaskus',
    brand_name: 'ContohSEO',
    brand_domain: 'contoh.id',
    mention_mode: 'link',
    language: 'id',
  }),
}))).json();
assert.ok(genRes.comment.includes('contoh.id'));
assert.ok(capturedDeepSeekMessages.some((m) => /Indonesian \(Bahasa Indonesia\)/i.test(m.content)), 'AI comment prompt must specify target language');

console.log('PASS: ranking SERP direct URLs, wrapper filtering, empty-row fallback, provider fallback, citation guard, and multi-language search');
