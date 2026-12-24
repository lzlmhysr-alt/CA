// Optional Cloudflare Pages Function for server-side arXiv/DOI metadata fetching
export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const type = url.searchParams.get('type') || '';
  const id = url.searchParams.get('id') || '';

  if (type === 'arxiv' && id) {
    const res = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`);
    if (!res.ok) return new Response(JSON.stringify({ error: 'arXiv fetch failed' }), { status: 502 });
    const xml = await res.text();
    const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/)?.[1];
    if (!entry) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    const clean = (s = '') => s.replace(/\s+/g, ' ').trim();
    const title = clean(entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]);
    const abstract = clean(entry.match(/<summary>([\s\S]*?)<\/summary>/)?.[1]);
    const published = entry.match(/<published>([\s\S]*?)<\/published>/)?.[1] || '';
    const year = published ? Number(published.slice(0, 4)) : null;
    const authors = [...entry.matchAll(/<name>([\s\S]*?)<\/name>/g)].map(m => clean(m[1]));

    return Response.json({
      title,
      authors,
      year,
      venue: year ? `arXiv ${year}` : 'arXiv',
      arxivId: id,
      doi: `10.48550/arXiv.${id}`,
      url: `https://arxiv.org/abs/${id}`,
      pdfUrl: `https://arxiv.org/pdf/${id}.pdf`,
      abstract,
    });
  }

  return new Response(JSON.stringify({ error: 'Unsupported query' }), { status: 400 });
}
