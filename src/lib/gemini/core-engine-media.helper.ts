import { GoogleGenAI } from "@google/genai";
import { geminiKeyRotator } from "../../server/services/gemini-key-rotator";
import { normalizeGeminiModel } from "./gemini-model-config.helper";

export interface KeyedGeminiClient {
  ai: GoogleGenAI;
  key: string;
  index: number;
}

export async function uploadResearchFileWithKey(
  slot: KeyedGeminiClient,
  fileBlobOrPath: string | Blob,
  mimeType: string,
  displayName: string
): Promise<{ fileUri: string; mimeType: string } | undefined> {
  try {
    const ai = slot.ai;
    const uploaded = await ai.files.upload({
      file: fileBlobOrPath,
      config: { mimeType, displayName }
    });
    if (!uploaded || !uploaded.name) return undefined;

    for (let i = 0; i < 20; i++) {
      const info = await ai.files.get({ name: uploaded.name });
      if (info.state === "ACTIVE") {
        geminiKeyRotator.clearKeyCooldown(slot.key);
        return { fileUri: info.uri || uploaded.uri || "", mimeType: info.mimeType || mimeType };
      }
      if (info.state === "FAILED") return undefined;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return uploaded.uri ? { fileUri: uploaded.uri, mimeType } : undefined;
  } catch (err) {
    geminiKeyRotator.markKeyCooldown(slot.key, err);
    return undefined;
  }
}

export async function createContextCacheWithKey(
  slot: KeyedGeminiClient,
  proModel: string,
  displayName: string,
  systemInstruction: string,
  referenceTexts: string[],
  fileUris: { fileUri: string; mimeType: string }[] = [],
  ttlSeconds = 7200
): Promise<string | undefined> {
  if ((!referenceTexts || referenceTexts.length === 0) && (!fileUris || fileUris.length === 0)) {
    return undefined;
  }
  try {
    const ai = slot.ai;
    const parts: any[] = [];
    for (const f of fileUris) {
      parts.push({ fileData: { fileUri: f.fileUri, mimeType: f.mimeType } });
    }
    for (const t of referenceTexts) {
      if (t && t.trim()) parts.push({ text: t });
    }
    const contents = [{ role: "user", parts }];

    const tokenCheck = await ai.models.countTokens({ model: proModel, contents });
    if ((tokenCheck.totalTokens || 0) < 32768) {
      return undefined;
    }

    const cache = await ai.caches.create({
      model: proModel,
      config: {
        displayName,
        systemInstruction,
        contents,
        ttl: `${ttlSeconds}s`
      }
    });
    geminiKeyRotator.clearKeyCooldown(slot.key);
    return cache.name;
  } catch (err) {
    geminiKeyRotator.markKeyCooldown(slot.key, err);
    return undefined;
  }
}

export async function renewContextCacheWithKey(
  slot: KeyedGeminiClient,
  cacheName: string,
  ttlSeconds = 7200
): Promise<boolean> {
  try {
    await slot.ai.caches.update({ name: cacheName, config: { ttl: `${ttlSeconds}s` } });
    geminiKeyRotator.clearKeyCooldown(slot.key);
    return true;
  } catch (err) {
    geminiKeyRotator.markKeyCooldown(slot.key, err);
    return false;
  }
}

export async function countTokensWithKey(
  slot: KeyedGeminiClient,
  contents: any,
  model: string
): Promise<number> {
  try {
    const targetModel = normalizeGeminiModel(model);
    const res = await slot.ai.models.countTokens({ model: targetModel, contents });
    geminiKeyRotator.clearKeyCooldown(slot.key);
    return res.totalTokens || 0;
  } catch (err) {
    geminiKeyRotator.markKeyCooldown(slot.key, err);
    return 0;
  }
}

export async function pollFileUntilActiveWithKey(
  slot: KeyedGeminiClient,
  fileName: string,
  maxWaitMs = 30000
): Promise<boolean> {
  try {
    const ai = slot.ai;
    const startTime = Date.now();
    while (Date.now() - startTime < maxWaitMs) {
      const file = await ai.files.get({ name: fileName });
      if (file.state === "ACTIVE") return true;
      if (file.state === "FAILED") return false;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return false;
  } catch (err) {
    geminiKeyRotator.markKeyCooldown(slot.key, err);
    return false;
  }
}

export async function fetchOpenAlexWorksMarkdown(query: string, limit = 10): Promise<string> {
  const results: string[] = [];
  const seenTitles = new Set<string>();
  const endpoints = [
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}&filter=type:dissertation|book|monograph|book-chapter&per-page=${Math.max(4, Math.ceil(limit / 2))}`,
    `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${limit}`,
  ];
  try {
    const payloads = await Promise.all(
      endpoints.map((url) =>
        fetch(url, { signal: AbortSignal.timeout(8000) })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    );
    for (const payload of payloads) {
      for (const item of payload?.results || []) {
        const authors = (item.authorships || [])
          .map((entry: any) => entry?.author?.display_name?.trim())
          .filter(Boolean)
          .slice(0, 3)
          .join("، ");
        const year = item.publication_year;
        const title = String(item.title || item.display_name || "").trim();
        const key = title.toLowerCase().slice(0, 80);
        if (!title || seenTitles.has(key)) continue;
        const venue = String(item.primary_location?.source?.display_name || item.host_venue?.display_name || item.authorships?.[0]?.institutions?.[0]?.display_name || "").trim();
        const landingPage = String(item.primary_location?.landing_page_url || item.id || "").trim();
        const publicationLocation = venue || landingPage;
        const doi = String(item.doi || "").trim();
        if (!authors || !year || !publicationLocation) continue;
        seenTitles.add(key);
        results.push(`- ${authors} (${year})، *${title}*، ${publicationLocation}${doi ? `, DOI: ${doi}` : ""}.`);
        if (results.length >= limit) break;
      }
      if (results.length >= limit) break;
    }
  } catch {
    return "";
  }
  return results.join("\n");
}
