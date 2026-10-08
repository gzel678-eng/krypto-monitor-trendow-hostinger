import { getScrapedArticle, cacheScrapedArticle } from "./alertsStore";
import { fetchWithRetry } from "./fetchUtils";
import { getProviderSecret } from "./llm/providerCatalog";

export interface RagDocument {
  id: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  category: string;
  timestamp: string;
  embedding: number[];
}

export interface RagHit {
  id: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  score: number;
}

export interface RagSeedItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  url?: string;
  category?: string;
  timestamp?: string;
}

const RAG_ENABLED = process.env.RAG_ENABLED !== "false";
const RAG_REFRESH_MS = Number(process.env.RAG_REFRESH_MS || 60 * 60 * 1000);
const LOCAL_LLM_BASE_URL = (process.env.LOCAL_LLM_BASE_URL || "http://127.0.0.1:11434/v1").replace(/\/$/, "");
const OLLAMA_HOST = (process.env.OLLAMA_HOST || LOCAL_LLM_BASE_URL.replace(/\/v1$/, "")).replace(/\/$/, "");
const LOCAL_EMBED_MODEL = process.env.LOCAL_EMBED_MODEL || "nomic-embed-text";

const RSS_FEEDS = [
  { url: process.env.BANKIER_RSS_URL || "https://www.bankier.pl/rss/wiadomosci.xml", source: "Bankier.pl" },
  { url: process.env.PARKIET_RSS_URL || "https://www.parkiet.com/rss/gielda.xml", source: "Parkiet" },
  { url: process.env.BIZNESRADAR_RSS_URL || "https://www.biznesradar.pl/rss/news.xml", source: "BiznesRadar" },
];

let documents: RagDocument[] = [];
let lastIndexedAt: string | null = null;
let lastIndexError: string | null = null;
let indexing = false;

// Trzymamy informacje, jakim modelem zostaly zindeksowane dokumenty
let activeEmbedModel: "gemini" | "local" = process.env.RAG_EMBED_PROVIDER === "gemini" ? "gemini" : "local";
let indexedEmbedModel: "gemini" | "local" = activeEmbedModel;

export function areEmbeddingsCompatible(
  query: number[], document: number[], queryProvider: "gemini" | "local", documentProvider: "gemini" | "local"
): boolean {
  return queryProvider === documentProvider && query.length === document.length;
}

function stripHtml(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function parseRssItems(xml: string): Array<{ title: string; link: string; description: string; pubDate: string }> {
  const items: Array<{ title: string; link: string; description: string; pubDate: string }> = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = stripHtml(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
    const link = stripHtml(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || "");
    const description = stripHtml(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || ""
    );
    const pubDate = stripHtml(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || "");
    if (title) items.push({ title, link, description, pubDate });
  }
  return items;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function embedText(text: string, forceProvider?: "gemini" | "local", apiKey?: string | null): Promise<number[] | null> {
  const provider = forceProvider || activeEmbedModel;
  const activeKey = provider === "gemini" ? apiKey || await getProviderSecret("gemini") : null;

  if (provider === "gemini" && activeKey) {
    try {
      const { GoogleGenAI } = await import("@google/genai");
      const genAI = new GoogleGenAI({ apiKey: activeKey });
      const response = (await genAI.models.embedContent({
        model: "gemini-embedding-2",
        contents: text,
      })) as any;
      const values = response?.embeddings?.[0]?.values;
      if (values && values.length > 0) {
        return values;
      }
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      console.log(`[RAG] Gemini embedding not available, falling back to local: ${errMsg.slice(0, 150)}${errMsg.length > 150 ? '...' : ''}`);
      return null;
    }
  }

  // Lokalny fallback przez Ollama
  try {
    const response = await fetchWithRetry(`${OLLAMA_HOST}/api/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: LOCAL_EMBED_MODEL,
        prompt: text.slice(0, 4000),
      }),
    }, { timeoutMs: 30000, retries: 1, retryDelayMs: 800 });
    if (!response.ok) return null;
    const json = (await response.json()) as { embedding?: number[] };
    return json.embedding && json.embedding.length > 0 ? json.embedding : null;
  } catch (err) {
    console.error("[RAG] Local embedding failed:", err);
    return null;
  }
}

async function scrapeUrl(url: string): Promise<string> {
  if (!url) return "";
  
  const cached = getScrapedArticle(url);
  if (cached) {
    return cached;
  }

  try {
    const res = await fetchWithRetry(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
      },
    }, { timeoutMs: 6000, retries: 1, retryDelayMs: 500 });

    if (!res.ok) return "";
    const html = await res.text();

    const pRegex = /<p[^>]*>([\s\S]*?)<\/p>/gi;
    let match;
    const paragraphs: string[] = [];
    while ((match = pRegex.exec(html)) !== null) {
      const cleanP = stripHtml(match[1]).trim();
      if (cleanP.length > 30) {
        paragraphs.push(cleanP);
      }
    }

    const fullText = paragraphs.join("\n");
    if (fullText.length > 50) {
      cacheScrapedArticle(url, fullText);
      return fullText;
    }
  } catch (err: any) {
    // Silent fallback to default summary/title when scraping is blocked or fails
  }

  return "";
}

function chunkText(text: string, size = 500, overlap = 100): string[] {
  if (text.length <= size) return [text];
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + size, text.length);
    chunks.push(text.slice(start, end));
    if (end === text.length) break;
    start += (size - overlap);
  }
  return chunks;
}

function calculateLexicalScore(query: string, title: string, summary: string): number {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 2);
  if (terms.length === 0) return 0;
  const docText = `${title} ${summary}`.toLowerCase();
  
  let matches = 0;
  for (const term of terms) {
    if (docText.includes(term)) {
      matches += title.toLowerCase().includes(term) ? 1.5 : 1.0;
    }
  }
  return matches / terms.length;
}

async function fetchRssDocuments(): Promise<RagSeedItem[]> {
  const collected: RagSeedItem[] = [];

  for (const feed of RSS_FEEDS) {
    try {
      const response = await fetchWithRetry(feed.url, {
        headers: { "User-Agent": "KryptoTrends-RAG/1.0" },
      }, { timeoutMs: 8000, retries: 2, retryDelayMs: 700 });
      if (!response.ok) continue;
      const xml = await response.text();
      const items = parseRssItems(xml).slice(0, 40);
      items.forEach((item, idx) => {
        collected.push({
          id: `${feed.source}-${idx}-${item.link.slice(-20)}`,
          title: item.title,
          summary: item.description || item.title,
          source: feed.source,
          url: item.link,
          category: "Giełda",
          timestamp: item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
        });
      });
    } catch (err) {
      console.warn(`RAG RSS fetch failed for ${feed.source}:`, err);
    }
  }

  return collected;
}

async function indexDocuments(seeds: RagSeedItem[]) {
  const nextDocs: RagDocument[] = [];
  
  // Jeden indeks może zawierać wektory tylko jednego modelu osadzania.
  activeEmbedModel = process.env.RAG_EMBED_PROVIDER === "gemini" ? "gemini" : "local";

  for (const seed of seeds) {
    let fullText = "";
    if (seed.url) {
      fullText = await scrapeUrl(seed.url);
    }

    const textToChunk = fullText || seed.summary || seed.title;
    const chunks = chunkText(textToChunk, 500, 100);

    let chunkIndex = 0;
    for (const chunk of chunks) {
      const textToEmbed = `${seed.title}\n${chunk}\n${seed.source}`;
      const embedding = await embedText(textToEmbed);
      if (!embedding) continue;
      nextDocs.push({
        id: `${seed.id}-chunk-${chunkIndex++}`,
        title: seed.title,
        summary: chunk,
        source: seed.source,
        url: seed.url || "",
        category: seed.category || "Giełda",
        timestamp: seed.timestamp || new Date().toISOString(),
        embedding,
      });
    }
  }

  if (nextDocs.length > 0) {
    documents = nextDocs;
    indexedEmbedModel = activeEmbedModel;
    lastIndexedAt = new Date().toISOString();
    lastIndexError = null;
    console.log(`[RAG] Baza zindeksowana: ${documents.length} chunks przy uzyciu modelu ${activeEmbedModel}`);
  } else if (documents.length === 0) {
    lastIndexError = "Brak embeddingów — uruchom Ollama i pobierz model: ollama pull nomic-embed-text LUB ustaw klucz GEMINI_API_KEY";
  }
}

export async function initRagIndex(seedNews: RagSeedItem[] = []) {
  if (!RAG_ENABLED || indexing) return;
  indexing = true;
  try {
    const rssItems = await fetchRssDocuments();
    const merged = [...seedNews, ...rssItems];
    const unique = new Map<string, RagSeedItem>();
    merged.forEach((item) => unique.set(`${item.title}-${item.url}`, item));
    await indexDocuments([...unique.values()]);
  } catch (err: any) {
    lastIndexError = err.message || String(err);
    console.error("RAG init failed:", err);
  } finally {
    indexing = false;
  }
}

export function scheduleRagRefresh(seedNews: RagSeedItem[] = []) {
  if (!RAG_ENABLED) return;
  initRagIndex(seedNews);
  setInterval(() => initRagIndex(seedNews), RAG_REFRESH_MS);
}

export async function retrieveRelevantContext(query: string, topK = 4, apiKey?: string | null): Promise<RagHit[]> {
  if (!RAG_ENABLED || documents.length === 0) return [];

  // Wymuszamy providera zgodnego z modelem, ktorym zindeksowano baze
  const queryEmbedding = await embedText(query, activeEmbedModel, apiKey);
  if (!queryEmbedding) {
    return keywordFallback(query, topK);
  }

  const queryWords = query.toUpperCase().split(/[\s,_.\-\/]+/).filter(w => w.length >= 2);

  const hits = documents.map((doc) => {
    const semanticScore = areEmbeddingsCompatible(queryEmbedding, doc.embedding, activeEmbedModel, indexedEmbedModel)
      ? cosineSimilarity(queryEmbedding, doc.embedding) : 0;
    const lexicalScore = calculateLexicalScore(query, doc.title, doc.summary);
    const hybridScore = 0.7 * semanticScore + 0.3 * lexicalScore;

    // Słownikowe podbijanie priorytetu (boosting)
    let boost = 1.0;
    const docTextUpper = `${doc.title} ${doc.summary}`.toUpperCase();
    for (const word of queryWords) {
      const skipWords = ["GPW", "GIEŁDA", "GIELDA", "KRYPTOWALUTA", "KRYPTO", "NEWS", "TIPS", "ANALIZA", "USDT"];
      if (skipWords.includes(word)) continue;
      if (docTextUpper.includes(word)) {
        boost += 0.25; // +25% za każde dopasowanie słowa kluczowego
      }
    }

    return {
      id: doc.id,
      title: doc.title,
      summary: doc.summary,
      source: doc.source,
      url: doc.url,
      score: hybridScore * boost,
    };
  });

  hits.sort((a, b) => b.score - a.score);

  const uniqueHits: RagHit[] = [];
  const seenUrls = new Set<string>();

  for (const hit of hits) {
    if (hit.score < 0.2) continue;
    if (hit.url && seenUrls.has(hit.url)) continue;
    if (hit.url) seenUrls.add(hit.url);
    uniqueHits.push(hit);
    if (uniqueHits.length >= topK) break;
  }

  return uniqueHits;
}

function keywordFallback(query: string, topK: number): RagHit[] {
  const queryWords = query.toUpperCase().split(/[\s,_.\-\/]+/).filter(w => w.length >= 2);

  const hits = documents.map((doc) => {
    const lexicalScore = calculateLexicalScore(query, doc.title, doc.summary);

    // Słownikowe podbijanie priorytetu (boosting)
    let boost = 1.0;
    const docTextUpper = `${doc.title} ${doc.summary}`.toUpperCase();
    for (const word of queryWords) {
      const skipWords = ["GPW", "GIEŁDA", "GIELDA", "KRYPTOWALUTA", "KRYPTO", "NEWS", "TIPS", "ANALIZA", "USDT"];
      if (skipWords.includes(word)) continue;
      if (docTextUpper.includes(word)) {
        boost += 0.25;
      }
    }

    return {
      id: doc.id,
      title: doc.title,
      summary: doc.summary,
      source: doc.source,
      url: doc.url,
      score: lexicalScore * boost,
    };
  });

  hits.sort((a, b) => b.score - a.score);

  const uniqueHits: RagHit[] = [];
  const seenUrls = new Set<string>();

  for (const hit of hits) {
    if (hit.score <= 0) continue;
    if (hit.url && seenUrls.has(hit.url)) continue;
    if (hit.url) seenUrls.add(hit.url);
    uniqueHits.push(hit);
    if (uniqueHits.length >= topK) break;
  }

  return uniqueHits;
}

export async function addDynamicDocuments(items: RagSeedItem[], apiKey?: string | null) {
  if (!RAG_ENABLED) return;
  const nextDocs: RagDocument[] = [];

  for (const item of items) {
    if (!item.title) continue;

    // Zapobiegamy dublowaniu tych samych linków lub tytułów
    const alreadyExists = documents.some((d) => (item.url && d.url === item.url) || d.title === item.title);
    if (alreadyExists) continue;

    let fullText = "";
    if (item.url) {
      fullText = await scrapeUrl(item.url);
    }
    
    const textToChunk = fullText || item.summary || item.title;
    const chunks = chunkText(textToChunk, 500, 100);

    let chunkIndex = 0;
    for (const chunk of chunks) {
      const textToEmbed = `${item.title}\n${chunk}\n${item.source}`;
      const embedding = await embedText(textToEmbed, activeEmbedModel, apiKey);
      if (!embedding) continue;
      
      nextDocs.push({
        id: `dynamic-${Date.now()}-${Math.random()}-chunk-${chunkIndex++}`,
        title: item.title,
        summary: chunk,
        source: item.source,
        url: item.url || "",
        category: item.category || "Giełda",
        timestamp: item.timestamp || new Date().toISOString(),
        embedding,
      });
    }
  }

  if (nextDocs.length > 0) {
    documents.push(...nextDocs);
    console.log(`[RAG] Dynamically added ${nextDocs.length} new chunks. Total RAG chunks: ${documents.length}`);
  }
}

export function getRagStatus() {
  return {
    enabled: RAG_ENABLED,
    documentCount: documents.length,
    lastIndexedAt,
    lastIndexError,
    embedModel: activeEmbedModel === "gemini" ? "gemini-embedding-2" : LOCAL_EMBED_MODEL,
    ollamaHost: OLLAMA_HOST,
    feeds: RSS_FEEDS.map((f) => f.url),
  };
}
