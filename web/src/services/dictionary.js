/* Offline ECDICT lookup ported from obsidian-study-companion LocalDictionary.ts to browser ESM. */

const letterCache = new Map();
const shardCache = new Map();
const suggestionCache = new Map();

// source: obsidian-study-companion/src/core/dictionary.ts max token bounds
const MAX_TERM_CHARS = 64;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts LRU bounds
const MAX_SHARD_CACHE = 24;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts suggestion cache limit
const MAX_SUGGEST_CACHE = 256;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts suggestion bounds
const MIN_SUGGEST_LEN = 3;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts suggestion bounds
const MAX_SUGGEST_LEN = 48;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts max completion suffix
const MAX_COMPLETION_EXTRA = 8;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts min length for typo edit
const MIN_TYPO_LEN = 5;
// source: obsidian-study-companion/src/adapters/dictionary/LocalDictionary.ts top suggestions cap
const MAX_SUGGESTIONS = 5;

export function normalizeDictionaryTerm(text) {
  const cleaned = String(text ?? '')
    .trim()
    .replace(/^[^a-zA-Z]+|[^a-zA-Z'-]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > MAX_TERM_CHARS) return '';
  if (!/^[a-zA-Z][a-zA-Z' -]*$/.test(cleaned)) return '';
  return cleaned;
}

async function gunzipBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream is unavailable in this browser.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const text = await new Response(stream).text();
  return JSON.parse(text);
}

async function loadShard(prefix) {
  if (!prefix) return {};
  if (shardCache.has(prefix)) {
    const val = shardCache.get(prefix);
    shardCache.delete(prefix);
    shardCache.set(prefix, val);
    return val;
  }
  const first = prefix[0].toLowerCase();
  const bucket = first >= 'a' && first <= 'z' ? first : 'other';
  if (!letterCache.has(bucket)) {
    const req = fetch(`./assets/dict/${bucket}.json`)
      .then((res) => (res.ok ? res.json() : {}))
      .catch(() => ({}));
    letterCache.set(bucket, req);
  }
  const map = await letterCache.get(bucket);
  const encoded = map?.[prefix];
  if (!encoded) return {};
  const promise = gunzipBase64(encoded).catch(() => ({}));
  shardCache.set(prefix, promise);
  if (shardCache.size > MAX_SHARD_CACHE) {
    shardCache.delete(shardCache.keys().next().value);
  }
  return promise;
}

function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let left = 0;
  let right = 0;
  let edits = 0;
  while (left < a.length && right < b.length) {
    if (a[left] === b[right]) {
      left++;
      right++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length === b.length && a[left] === b[right + 1] && a[left + 1] === b[right]) {
      left += 2;
      right += 2;
      continue;
    }
    if (a.length >= b.length) left++;
    if (b.length >= a.length) right++;
  }
  return edits + Number(left < a.length || right < b.length) === 1;
}

export async function lookupWord(text) {
  const term = normalizeDictionaryTerm(text);
  if (!term) return null;
  const word = term.toLowerCase();
  const prefix = word.slice(0, 2);
  const shard = await loadShard(prefix);
  let entry = Object.hasOwn(shard, term) ? shard[term] : shard[word];
  let headword = Object.hasOwn(shard, term) ? term : word;
  if (typeof entry === 'string') {
    headword = entry;
    const orig = await loadShard(headword.toLowerCase().slice(0, 2));
    entry = orig[headword];
  }
  if (!Array.isArray(entry)) return null;
  return { word: headword, phonetic: entry[0] || '', translation: entry[1] || '' };
}

export async function suggestWords(text) {
  const term = normalizeDictionaryTerm(text).toLowerCase();
  if (!term || term.length < MIN_SUGGEST_LEN || term.length > MAX_SUGGEST_LEN || !/^[a-z]+$/.test(term)) {
    return [];
  }
  if (suggestionCache.has(term)) {
    const val = suggestionCache.get(term);
    suggestionCache.delete(term);
    suggestionCache.set(term, val);
    return val;
  }
  const promise = (async () => {
    const shard = await loadShard(term.slice(0, 2));
    const completions = [];
    const corrections = [];
    const seen = new Set();
    for (const [word, entry] of Object.entries(shard)) {
      if (!Array.isArray(entry) || !/^[a-z]+$/i.test(word)) continue;
      const cand = word.toLowerCase();
      if (cand === term || seen.has(cand)) continue;
      const completion = cand.startsWith(term) && cand.length - term.length <= MAX_COMPLETION_EXTRA;
      const correction = !completion && term.length >= MIN_TYPO_LEN && oneEditApart(term, cand);
      if (!completion && !correction) continue;
      seen.add(cand);
      (completion ? completions : corrections).push({
        word,
        phonetic: entry[0] || '',
        translation: entry[1] || '',
      });
    }
    const rank = (a, b) => Math.abs(a.word.length - term.length) - Math.abs(b.word.length - term.length) || a.word.localeCompare(b.word);
    return [...completions.sort(rank), ...corrections.sort(rank)].slice(0, MAX_SUGGESTIONS);
  })();
  suggestionCache.set(term, promise);
  if (suggestionCache.size > MAX_SUGGEST_CACHE) {
    suggestionCache.delete(suggestionCache.keys().next().value);
  }
  return promise;
}
