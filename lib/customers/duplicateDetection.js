/**
 * Pure helpers for suggesting potential duplicate customers and matching CID ticket sources
 * to canonical customers (including previously merged alias names).
 * Results are strictly read-only hints and must be explicitly confirmed by an operator.
 */

const LEGAL_ENTITY_TOKENS = new Set([
  'pt', 'cv', 'ud', 'fa', 'tbk', 'persero', 'ltd', 'inc', 'corp', 'llc', 'co', 'gmbh', 'sdn', 'bhd',
]);

const GENERIC_COMPANY_TOKENS = new Set([
  'telekomunikasi', 'telecom', 'indonesia', 'nusantara', 'network', 'networks',
  'media', 'multimedia', 'teknologi', 'digital', 'solusi', 'solusindo',
  'global', 'mandiri', 'data', 'internet', 'informatika', 'dinas',
  'komunikasi', 'dan', 'kabupaten', 'provinsi', 'kota', 'badan',
]);

export function normalizeCustomerName(name) {
  const raw = String(name || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!raw) return '';
  const tokens = raw.split(/\s+/).filter((t) => t && !LEGAL_ENTITY_TOKENS.has(t));
  return (tokens.length ? tokens : raw.split(/\s+/)).join(' ');
}

function tokenizeNormalized(name) {
  const norm = normalizeCustomerName(name);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

// Banded / early-abort Levenshtein; returns maxDist + 1 whenever distance exceeds maxDist.
function levenshteinBounded(a, b, maxDist = Infinity) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (!la) return lb;
  if (!lb) return la;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  const prev = new Int32Array(lb + 1);
  const curr = new Int32Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const ins = curr[j - 1] + 1;
      const del = prev[j] + 1;
      const sub = prev[j - 1] + cost;
      const v = ins < del ? (ins < sub ? ins : sub) : (del < sub ? del : sub);
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev.set(curr);
  }
  return prev[lb];
}

// 37-bin alnum histogram for O(37) lossless Levenshtein lower bound: max(excessA, excessB) <= levenshtein(A, B).
function buildCharHist(s) {
  const hist = new Uint16Array(37);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 97 && code <= 122) hist[code - 97]++;
    else if (code >= 48 && code <= 57) hist[26 + (code - 48)]++;
    else hist[36]++;
  }
  return hist;
}

function charHistLowerBound(hA, hB) {
  let excessA = 0;
  let excessB = 0;
  for (let k = 0; k < 37; k++) {
    const diff = hA[k] - hB[k];
    if (diff > 0) excessA += diff;
    else if (diff < 0) excessB -= diff;
  }
  return excessA > excessB ? excessA : excessB;
}

function prepareCustomerName(name) {
  const norm = normalizeCustomerName(name);
  const compact = norm.replace(/\s+/g, '');
  const tokens = norm ? norm.split(' ').filter(Boolean) : [];
  const tokenSet = new Set(tokens);
  const distinctTokens = tokens.filter((t) => !GENERIC_COMPANY_TOKENS.has(t));
  const charHist = buildCharHist(compact);
  return { norm, compact, tokens, tokenSet, distinctTokens, charHist };
}

function hasDistinctiveTokenMatchPrepared(distinctA, distinctB) {
  if (!distinctA.length && !distinctB.length) return true;
  if (!distinctA.length || !distinctB.length) return false;
  for (const ta of distinctA) {
    for (const tb of distinctB) {
      if (ta === tb) return true;
      const minLen = Math.min(ta.length, tb.length);
      const maxLen = Math.max(ta.length, tb.length);
      if (minLen >= 4 && (ta.startsWith(tb) || tb.startsWith(ta))) return true;
      if (maxLen >= 4 && minLen / maxLen >= 0.78) {
        const maxDist = Math.floor(maxLen * 0.2200001);
        const dist = levenshteinBounded(ta, tb, maxDist);
        if (dist <= maxDist && 1 - dist / maxLen >= 0.78) {
          return true;
        }
      }
    }
  }
  return false;
}

function scorePreparedNames(a, b, minThreshold = 0) {
  if (!a.norm || !b.norm) return 0;
  if (a.norm === b.norm) return 1;
  if (a.compact === b.compact) return 0.98;

  let overlap = 0;
  for (const t of a.tokenSet) {
    if (b.tokenSet.has(t)) overlap++;
  }
  // Same multiset of tokens in a different word order usually denotes distinct companies
  // (e.g. "Teknologi Agung Nusantara" vs "Agung Teknologi Nusantara").
  if (a.tokenSet.size === b.tokenSet.size && overlap === a.tokenSet.size && a.norm !== b.norm) {
    return 0.6;
  }

  const union = a.tokenSet.size + b.tokenSet.size - overlap;
  const jaccard = union > 0 ? overlap / union : 0;

  const minCompactLen = Math.min(a.compact.length, b.compact.length);
  const maxCompactLen = Math.max(a.compact.length, b.compact.length);
  // Length + char-histogram lower bounds prevent calling Levenshtein when editRatio < 0.84.
  let editRatio = 0;
  if (maxCompactLen >= 4 && minCompactLen / maxCompactLen >= 0.84) {
    const maxDist = Math.floor(maxCompactLen * 0.1600001);
    if (charHistLowerBound(a.charHist, b.charHist) <= maxDist) {
      const dist = levenshteinBounded(a.compact, b.compact, maxDist);
      if (dist <= maxDist) editRatio = 1 - dist / maxCompactLen;
    }
  }

  const minTokens = Math.min(a.tokenSet.size, b.tokenSet.size);
  const containment =
    minTokens > 0 && overlap > 0 && (a.norm.includes(b.norm) || b.norm.includes(a.norm))
      ? overlap / Math.max(a.tokenSet.size, b.tokenSet.size)
      : 0;

  const rawScore = Math.max(jaccard, editRatio >= 0.84 ? editRatio : 0, containment >= 0.66 ? 0.85 : 0);
  if (rawScore < minThreshold) return rawScore;
  if (!hasDistinctiveTokenMatchPrepared(a.distinctTokens, b.distinctTokens)) {
    return Math.min(rawScore, 0.55);
  }
  return rawScore;
}

export function customerSimilarity(nameA, nameB) {
  return scorePreparedNames(prepareCustomerName(nameA), prepareCustomerName(nameB));
}

function serviceCountFor(customer, serviceCountMap) {
  if (serviceCountMap && typeof serviceCountMap.get === 'function') {
    return serviceCountMap.get(Number(customer.id)) || 0;
  }
  return Number(customer?._count?.services || 0);
}

function contactCompleteness(customer) {
  return (customer?.contactEmail ? 1 : 0) + (customer?.contactPhone ? 1 : 0);
}

function addToBucket(map, key, idx) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(idx);
}

/**
 * Finds groups/pairs of active customers with similar names.
 * Pre-indexes exact compact keys, normalized tokens (distinctive tokens when minScore > 0.55),
 * and compact 3-grams using Pigeonhole rarest-3gram-per-interval lookup so only viable
 * candidates are scored (lossless while cutting 638k+ O(N^2) Levenshtein calls to milliseconds).
 * Recommends the canonical customer with higher service count, fuller contact info, or lower ID.
 */
export function findCustomerDuplicateSuggestions(customers = [], { serviceCounts = null, minScore = 0.78 } = {}) {
  const active = customers.filter((c) => c && c.active !== false && !c.archivedAt && Number(c.id) > 0);
  const n = active.length;
  if (n < 2) return [];

  const prepared = active.map((c) => prepareCustomerName(c.name));
  const compactIndex = new Map();
  const tokenIndex = new Map();
  const genericOnlyIndex = new Map();
  const trigramIndex = new Map();

  for (let i = 0; i < n; i++) {
    const p = prepared[i];
    if (!p.norm) continue;
    addToBucket(compactIndex, p.compact, i);
    if (minScore > 0.55) {
      if (p.distinctTokens.length > 0) {
        for (const t of new Set(p.distinctTokens)) addToBucket(tokenIndex, t, i);
      } else {
        for (const t of p.tokenSet) addToBucket(genericOnlyIndex, t, i);
      }
    } else {
      for (const t of p.tokenSet) addToBucket(tokenIndex, t, i);
    }
    if (p.compact.length >= 3) {
      const seenTri = new Set();
      for (let k = 0; k <= p.compact.length - 3; k++) {
        const tri = p.compact.slice(k, k + 3);
        if (seenTri.has(tri)) continue;
        seenTri.add(tri);
        addToBucket(trigramIndex, tri, i);
      }
    }
  }

  const candidatePairs = new Set();
  const recordBuckets = (bucketMap) => {
    for (const list of bucketMap.values()) {
      if (list.length < 2) continue;
      for (let aIdx = 0; aIdx < list.length; aIdx++) {
        const i = list[aIdx];
        for (let bIdx = aIdx + 1; bIdx < list.length; bIdx++) {
          const j = list[bIdx];
          const lo = i < j ? i : j;
          const hi = i < j ? j : i;
          candidatePairs.add(lo * n + hi);
        }
      }
    }
  };

  recordBuckets(compactIndex);
  recordBuckets(tokenIndex);
  recordBuckets(genericOnlyIndex);

  // Pigeonhole Principle for editRatio >= 0.84 (maxLen >= 7):
  // If A (lenA <= lenB) transforms into B in <= d = floor(0.16 * maxLen) edits, dividing A into
  // (d + 1) disjoint slices of length >= 3 guarantees at least one slice appears verbatim in B,
  // hence the rarest 3-gram within that slice MUST appear in B.
  for (let i = 0; i < n; i++) {
    const pi = prepared[i];
    const lenA = pi.compact.length;
    if (lenA < 6) continue;
    const maxLenB = Math.floor(lenA / 0.84);
    if (maxLenB < 7) continue;
    const maxEdits = Math.floor(0.16 * maxLenB);
    const numIntervals = maxEdits + 1;
    // Wait: guarantee every disjoint interval has length >= 3 when lenA >= 3 * numIntervals.
    if (lenA < numIntervals * 3) {
      const seen = new Set();
      for (let k = 0; k <= lenA - 3; k++) {
        const list = trigramIndex.get(pi.compact.slice(k, k + 3));
        if (!list) continue;
        for (const j of list) {
          if (j === i || seen.has(j)) continue;
          const lenB = prepared[j].compact.length;
          if (lenB < lenA || lenB > maxLenB) continue;
          seen.add(j);
          const lo = i < j ? i : j;
          const hi = i < j ? j : i;
          candidatePairs.add(lo * n + hi);
        }
      }
      continue;
    }

    const baseWidth = Math.floor(lenA / numIntervals);
    const extra = lenA % numIntervals;
    let offset = 0;
    for (let r = 0; r < numIntervals; r++) {
      const width = baseWidth + (r < extra ? 1 : 0);
      const end = offset + width;
      let bestList = null;
      let bestLen = Infinity;
      for (let k = offset; k <= end - 3; k++) {
        const list = trigramIndex.get(pi.compact.slice(k, k + 3));
        if (!list) {
          bestList = null;
          break;
        }
        if (list.length < bestLen) {
          bestLen = list.length;
          bestList = list;
        }
      }
      offset = end;
      if (!bestList) continue;
      for (const j of bestList) {
        if (j === i) continue;
        const lenB = prepared[j].compact.length;
        if (lenB < lenA || lenB > maxLenB) continue;
        const lo = i < j ? i : j;
        const hi = i < j ? j : i;
        candidatePairs.add(lo * n + hi);
      }
    }
  }

  const pairs = [];
  for (const key of candidatePairs) {
    const i = Math.floor(key / n);
    const j = key % n;
    const pa = prepared[i];
    const pb = prepared[j];
    const score = scorePreparedNames(pa, pb, minScore);
    if (score < minScore) continue;

    const a = active[i];
    const b = active[j];
    const scoreA = serviceCountFor(a, serviceCounts) * 10 + contactCompleteness(a);
    const scoreB = serviceCountFor(b, serviceCounts) * 10 + contactCompleteness(b);
    const target = scoreB > scoreA || (scoreB === scoreA && Number(b.id) < Number(a.id)) ? b : a;
    const source = target.id === a.id ? b : a;

    pairs.push({
      sourceId: source.id,
      targetId: target.id,
      sourceName: source.name,
      targetName: target.name,
      sourceServiceCount: serviceCountFor(source, serviceCounts),
      targetServiceCount: serviceCountFor(target, serviceCounts),
      score: Number(score.toFixed(2)),
      reason:
        pa.norm === pb.norm
          ? 'Nama identik setelah normalisasi badan usaha/tanda baca'
          : 'Kemiripan nama tinggi',
    });
  }
  return pairs.sort((x, y) => y.score - x.score || x.targetName.localeCompare(y.targetName));
}

/**
 * Suggests up to `limit` active customers matching a ticket candidate's sourceNames.
 * Uses canonical customer names plus previously merged alias names, without guessing IDs from numeric CIDs.
 */
export function suggestCustomerForCircuitSource(sourceNames = [], customers = [], { limit = 3, minScore = 0.5 } = {}) {
  const names = (Array.isArray(sourceNames) ? sourceNames : [sourceNames])
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  if (!names.length) return [];

  // Ticket reporter prose often looks like "PT ABC - Site Jakarta" or "PT ABC / Link Backup"
  const prefixes = new Set();
  for (const raw of names) {
    prefixes.add(raw);
    const segment = raw.split(/\s*[-–|\/]\s*/)[0]?.trim();
    if (segment && segment.length >= 2) prefixes.add(segment);
  }

  const active = customers.filter((c) => c && c.active !== false && !c.archivedAt && Number(c.id) > 0);
  const scored = [];
  for (const customer of active) {
    const candidateNames = [
      { label: customer.name, isAlias: false },
      ...((customer.mergedAliases || []).map((a) => ({ label: a.name, isAlias: true }))),
    ];
    let bestScore = 0;
    let matchedLabel = customer.name;
    let matchedAlias = false;

    for (const source of prefixes) {
      const sourceNorm = normalizeCustomerName(source);
      if (!sourceNorm) continue;
      for (const entry of candidateNames) {
        const entryNorm = normalizeCustomerName(entry.label);
        if (!entryNorm) continue;
        let score = customerSimilarity(source, entry.label);
        if (entryNorm.length >= 3 && sourceNorm.includes(entryNorm)) {
          score = Math.max(score, 0.88);
        } else if (sourceNorm.length >= 3 && entryNorm.includes(sourceNorm)) {
          score = Math.max(score, 0.72);
        }
        if (score > bestScore) {
          bestScore = score;
          matchedLabel = entry.label;
          matchedAlias = entry.isAlias;
        }
      }
    }

    if (bestScore >= minScore) {
      scored.push({
        customerId: customer.id,
        name: customer.name,
        score: Number(bestScore.toFixed(2)),
        matchedViaAlias: matchedAlias ? matchedLabel : null,
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}
