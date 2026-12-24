// 2.1 One-click paper metadata auto-fetcher: arXiv ID/URL, DOI, Semantic Scholar URL
// Supports local server / Cloudflare Pages Function proxy AND direct browser CORS fallbacks (Crossref, Semantic Scholar, OpenAlex).

export function parseIdentifier(rawInput = '') {
  const s = rawInput.trim();
  if (!s) return null;

  // arXiv URL or ID (e.g., 2303.08774, arXiv:1706.03762v5, https://arxiv.org/abs/2205.14135)
  const arxivMatch = s.match(/(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)/i);
  if (arxivMatch) {
    return { type: 'arxiv', id: arxivMatch[1].replace(/v\d+$/i, '') };
  }

  // Semantic Scholar URL
  const s2Match = s.match(/semanticscholar\.org\/paper\/(?:[^/]+\/)?([a-f0-9]{40})/i);
  if (s2Match) {
    return { type: 's2', id: s2Match[1] };
  }

  // DOI (e.g., 10.1145/..., https://doi.org/10.xxxx/...)
  const doiMatch = s.match(/(?:doi\.org\/|doi:)?(10\.\d{4,9}\/[^\s"<>]+)/i);
  if (doiMatch) {
    return { type: 'doi', id: doiMatch[1].replace(/[.,;)]$/, '') };
  }

  // Fallback: treat as paper title search query
  return { type: 'query', id: s };
}

function cleanText(t = '') {
  return String(t).replace(/\s+/g, ' ').trim();
}

async function tryLocalProxy(parsed) {
  try {
    const res = await fetch(`/api/fetch-paper?type=${encodeURIComponent(parsed.type)}&id=${encodeURIComponent(parsed.id)}`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.title) return data;
  } catch {
    // Running statically without proxy; fall back to direct CORS APIs
  }
  return null;
}

async function fetchFromSemanticScholar(paperIdQuery) {
  const fields = 'title,authors,year,venue,abstract,externalIds,openAccessPdf,url';
  const res = await fetch(`https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(paperIdQuery)}?fields=${fields}`);
  if (!res.ok) throw new Error(`Semantic Scholar 返回 ${res.status}`);
  const d = await res.json();
  return {
    title: cleanText(d.title),
    authors: (d.authors || []).map(a => a.name).filter(Boolean),
    year: d.year || new Date().getFullYear(),
    venue: cleanText(d.venue || (d.externalIds?.ArXiv ? `arXiv ${d.year || ''}` : '')),
    arxivId: d.externalIds?.ArXiv || '',
    doi: d.externalIds?.DOI || '',
    url: d.externalIds?.ArXiv ? `https://arxiv.org/abs/${d.externalIds.ArXiv}` : (d.url || ''),
    pdfUrl: d.openAccessPdf?.url || (d.externalIds?.ArXiv ? `https://arxiv.org/pdf/${d.externalIds.ArXiv}.pdf` : ''),
    abstract: cleanText(d.abstract || ''),
  };
}

async function fetchFromCrossref(doi) {
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (!res.ok) throw new Error(`Crossref 返回 ${res.status}`);
  const json = await res.json();
  const m = json.message;
  const year = m.published?.['date-parts']?.[0]?.[0] || m.created?.['date-parts']?.[0]?.[0] || '';
  const abstract = (m.abstract || '').replace(/<[^>]+>/g, ' ');
  return {
    title: cleanText((m.title || [])[0] || ''),
    authors: (m.author || []).map(a => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
    year,
    venue: cleanText((m['container-title'] || [])[0] || m.publisher || ''),
    arxivId: '',
    doi,
    url: m.URL || `https://doi.org/${doi}`,
    pdfUrl: '',
    abstract: cleanText(abstract),
  };
}

async function fetchFromOpenAlex(parsed) {
  let url;
  if (parsed.type === 'doi') {
    url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(parsed.id)}`;
  } else if (parsed.type === 'arxiv') {
    url = `https://api.openalex.org/works?filter=ids.openalex:*&search=${encodeURIComponent(parsed.id)}&per-page=1`;
    // OpenAlex supports doi 10.48550/arXiv.<id>
    const arxDoiUrl = `https://api.openalex.org/works/https://doi.org/10.48550/arXiv.${encodeURIComponent(parsed.id)}`;
    const r = await fetch(arxDoiUrl);
    if (r.ok) return mapOpenAlexWork(await r.json(), parsed.id);
  } else {
    url = `https://api.openalex.org/works?search=${encodeURIComponent(parsed.id)}&per-page=1`;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`OpenAlex 返回 ${res.status}`);
  const data = await res.json();
  const work = data.results ? data.results[0] : data;
  if (!work || !work.title) throw new Error('未找到匹配的论文');
  return mapOpenAlexWork(work, parsed.type === 'arxiv' ? parsed.id : '');
}

function reconstructInvertedAbstract(inv) {
  if (!inv || typeof inv !== 'object') return '';
  const words = [];
  for (const [word, positions] of Object.entries(inv)) {
    for (const pos of positions) words[pos] = word;
  }
  return cleanText(words.filter(Boolean).join(' '));
}

function mapOpenAlexWork(w, fallbackArxiv = '') {
  const doi = (w.doi || '').replace(/^https?:\/\/doi\.org\//i, '');
  const arxivId = fallbackArxiv || (doi.match(/10\.48550\/arXiv\.(.+)/i)?.[1] || '');
  return {
    title: cleanText(w.title || ''),
    authors: (w.authorships || []).map(a => a.author?.display_name).filter(Boolean),
    year: w.publication_year || '',
    venue: cleanText(w.primary_location?.source?.display_name || (arxivId ? `arXiv ${w.publication_year || ''}` : '')),
    arxivId,
    doi,
    url: arxivId ? `https://arxiv.org/abs/${arxivId}` : (w.primary_location?.landing_page_url || w.doi || ''),
    pdfUrl: w.open_access?.oa_url || (arxivId ? `https://arxiv.org/pdf/${arxivId}.pdf` : ''),
    abstract: reconstructInvertedAbstract(w.abstract_inverted_index),
  };
}

export async function fetchPaperMetadata(rawInput) {
  const parsed = parseIdentifier(rawInput);
  if (!parsed) throw new Error('请输入 arXiv 链接/ID、DOI、Semantic Scholar 链接或论文标题');

  // 1. Try local/Cloudflare proxy first (handles arXiv XML cleanly without CORS issues)
  const proxied = await tryLocalProxy(parsed);
  if (proxied) return proxied;

  // 2. Direct browser CORS fallbacks
  const errors = [];
  if (parsed.type === 'arxiv') {
    try { return await fetchFromSemanticScholar(`ARXIV:${parsed.id}`); } catch (e) { errors.push(e.message); }
    try { return await fetchFromOpenAlex(parsed); } catch (e) { errors.push(e.message); }
    try { return await fetchFromCrossref(`10.48550/arXiv.${parsed.id}`); } catch (e) { errors.push(e.message); }
  } else if (parsed.type === 'doi') {
    try { return await fetchFromCrossref(parsed.id); } catch (e) { errors.push(e.message); }
    try { return await fetchFromSemanticScholar(`DOI:${parsed.id}`); } catch (e) { errors.push(e.message); }
    try { return await fetchFromOpenAlex(parsed); } catch (e) { errors.push(e.message); }
  } else if (parsed.type === 's2') {
    try { return await fetchFromSemanticScholar(parsed.id); } catch (e) { errors.push(e.message); }
  } else {
    // Title search
    try {
      const res = await fetch(`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(parsed.id)}&limit=1&fields=title,authors,year,venue,abstract,externalIds,openAccessPdf,url`);
      if (res.ok) {
        const json = await res.json();
        const d = json.data?.[0];
        if (d) {
          return {
            title: cleanText(d.title),
            authors: (d.authors || []).map(a => a.name).filter(Boolean),
            year: d.year || '',
            venue: cleanText(d.venue || ''),
            arxivId: d.externalIds?.ArXiv || '',
            doi: d.externalIds?.DOI || '',
            url: d.externalIds?.ArXiv ? `https://arxiv.org/abs/${d.externalIds.ArXiv}` : (d.url || ''),
            pdfUrl: d.openAccessPdf?.url || '',
            abstract: cleanText(d.abstract || ''),
          };
        }
      }
    } catch (e) { errors.push(e.message); }
    try { return await fetchFromOpenAlex(parsed); } catch (e) { errors.push(e.message); }
  }

  throw new Error(`抓取失败，请检查链接或网络（${errors[0] || '未找到匹配论文'}）`);
}
