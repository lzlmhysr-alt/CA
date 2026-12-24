#!/usr/bin/env python3
"""
PaperAtlas local server:
- Serves static files cleanly (zero Node.js required!)
- Provides /api/fetch-paper proxy for arXiv XML & Crossref & Semantic Scholar (no CORS errors)
"""
import http.server
import json
import os
import socketserver
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

PORT = int(os.environ.get("PORT", "8765"))
ROOT = os.path.dirname(os.path.abspath(__file__))


def fetch_arxiv(arxiv_id: str):
    url = f"https://export.arxiv.org/api/query?id_list={urllib.parse.quote(arxiv_id)}"
    req = urllib.request.Request(url, headers={"User-Agent": "PaperAtlas/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        xml_data = resp.read()
    root = ET.fromstring(xml_data)
    ns = {"a": "http://www.w3.org/2005/Atom"}
    entry = root.find("a:entry", ns)
    if entry is None:
        return None
    title = " ".join((entry.findtext("a:title", "", ns) or "").split())
    abstract = " ".join((entry.findtext("a:summary", "", ns) or "").split())
    published = entry.findtext("a:published", "", ns) or ""
    year = int(published[:4]) if len(published) >= 4 and published[:4].isdigit() else None
    authors = [
        " ".join((a.findtext("a:name", "", ns) or "").split())
        for a in entry.findall("a:author", ns)
    ]
    return {
        "title": title,
        "authors": [a for a in authors if a],
        "year": year,
        "venue": f"arXiv {year}" if year else "arXiv",
        "arxivId": arxiv_id,
        "doi": f"10.48550/arXiv.{arxiv_id}",
        "url": f"https://arxiv.org/abs/{arxiv_id}",
        "pdfUrl": f"https://arxiv.org/pdf/{arxiv_id}.pdf",
        "abstract": abstract,
    }


def fetch_crossref(doi: str):
    url = f"https://api.crossref.org/works/{urllib.parse.quote(doi)}"
    req = urllib.request.Request(url, headers={"User-Agent": "PaperAtlas/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    m = data.get("message", {})
    year = None
    for k in ("published", "created"):
        parts = m.get(k, {}).get("date-parts", [[]])
        if parts and parts[0]:
            year = parts[0][0]
            break
    authors = [
        " ".join(filter(None, [a.get("given"), a.get("family")]))
        for a in m.get("author", [])
    ]
    import re
    abstract = re.sub(r"<[^>]+>", " ", m.get("abstract", ""))
    return {
        "title": " ".join(((m.get("title") or [""])[0]).split()),
        "authors": [a for a in authors if a],
        "year": year,
        "venue": ((m.get("container-title") or [""])[0] or m.get("publisher") or "").strip(),
        "arxivId": "",
        "doi": doi,
        "url": m.get("URL") or f"https://doi.org/{doi}",
        "pdfUrl": "",
        "abstract": " ".join(abstract.split()),
    }


class PaperAtlasHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/fetch-paper":
            qs = urllib.parse.parse_qs(parsed.query)
            ftype = (qs.get("type") or [""])[0]
            fid = (qs.get("id") or [""])[0]
            try:
                result = None
                if ftype == "arxiv" and fid:
                    result = fetch_arxiv(fid)
                elif ftype == "doi" and fid:
                    result = fetch_crossref(fid)
                if result and result.get("title"):
                    body = json.dumps(result, ensure_ascii=False).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_error(404, "Paper not found")
            except Exception as exc:
                body = json.dumps({"error": str(exc)}).encode("utf-8")
                self.send_response(502)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)
            return

        return super().do_GET()


if __name__ == "__main__":
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), PaperAtlasHandler) as httpd:
        print(f"PaperAtlas running at http://localhost:{PORT}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
