"""Build deterministic local RAG knowledge base for dollhouse Y2K (BKL-007 / ragerizing skill)."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
from typing import Dict, List

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DOCS_DIR = os.path.join(ROOT, "docs")
SCRATCH_SPECS_DIR = r"C:\Users\user\.gemini\antigravity\brain\e9c2dc0b-d59a-4410-a56c-427e3094bfeb\scratch\specs"
RAG_DIR = os.path.join(ROOT, "rag_knowledge")
CARDS_DIR = os.path.join(RAG_DIR, "cards")
INDEX_DIR = os.path.join(RAG_DIR, "index")

DIM = 256

SYNONYMS: Dict[str, List[str]] = {
    "mpesa": ["stk", "daraja", "safaricom", "lipa", "payment", "kes"],
    "payment": ["mpesa", "stripe", "webhook", "checkout", "refund", "stk"],
    "vat": ["tax", "inclusive", "1600", "kes", "cents"],
    "shipping": ["threshold", "2500", "250000", "50", "5000", "free", "zone"],
    "currency": ["kes", "usd", "cents", "pricecents", "minor", "invariant"],
    "fsm": ["reducer", "state", "machine", "transition", "addtocart", "player"],
    "security": ["csp", "xss", "argon2id", "rbac", "hmac", "cookie", "httponly"],
    "seo": ["jsonld", "schema", "sitemap", "robots", "opengraph", "canonical"],
    "comms": ["dlq", "circuit", "breaker", "backoff", "jitter", "priority", "webhook"],
}


def stable_bucket(token: str, dim: int = DIM) -> int:
    digest = hashlib.sha256(token.encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % dim


def embed(text: str, dim: int = DIM) -> List[float]:
    vec = [0.0] * dim
    tokens = re.findall(r"[a-z0-9_]+", text.lower())
    for tok in tokens:
        vec[stable_bucket(tok, dim)] += 1.0
        for syn in SYNONYMS.get(tok, []):
            vec[stable_bucket(syn, dim)] += 0.5
    norm = math.sqrt(sum(v * v for v in vec))
    return [round(v / norm, 6) for v in vec] if norm > 0 else vec


def chunk_markdown(content: str, max_chars: int = 3000, overlap: int = 450) -> List[tuple[str, str]]:
    sections = re.split(r"\n(?=#{1,3}\s+)", content.strip())
    chunks: List[tuple[str, str]] = []
    for sec in sections:
        sec_str = sec.strip()
        if len(sec_str) < 60:
            continue
        heading = sec_str.splitlines()[0].strip("#*` ").strip()[:100]
        if len(sec_str) <= max_chars:
            chunks.append((heading, sec_str))
        else:
            step = max(1, max_chars - overlap)
            part = 1
            for start in range(0, len(sec_str), step):
                piece = sec_str[start : start + max_chars].strip()
                if len(piece) >= 60:
                    chunks.append((f"{heading} (Part {part})", piece))
                    part += 1
    return chunks


def extract_entities(text: str) -> List[str]:
    found = re.findall(r"\b(?:M-PESA|Stripe|KES|USD|VAT|Argon2id|RBAC|CSP|XSS|DLQ|JSON-LD|WCAG|SQLite|Playwright|Vitest|Y2KBABE10|BKL-\d+|USR-\d+)\b", text)
    return sorted(set(found))[:12]


def extract_rules(text: str) -> List[str]:
    rules = []
    for line in text.splitlines():
        clean = line.strip()
        if clean.startswith(("-", "*")) and any(kw in clean.lower() for kw in ("must", "never", "invariant", "free", "threshold", "16%", "14", "p0", "sla", "redact")):
            rules.append(clean.lstrip("-* ").strip()[:180])
    return rules[:6]


def write_retriever_cli() -> None:
    retriever_code = '''"""Standalone semantic retriever CLI for dollhouse Y2K RAG knowledge base."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sys
import time
from typing import Dict, List, Optional

DIM = 256
SYNONYMS: Dict[str, List[str]] = {
    "mpesa": ["stk", "daraja", "safaricom", "lipa", "payment", "kes"],
    "payment": ["mpesa", "stripe", "webhook", "checkout", "refund", "stk"],
    "vat": ["tax", "inclusive", "1600", "kes", "cents"],
    "shipping": ["threshold", "2500", "250000", "50", "5000", "free", "zone"],
    "currency": ["kes", "usd", "cents", "pricecents", "minor", "invariant"],
    "fsm": ["reducer", "state", "machine", "transition", "addtocart", "player"],
    "security": ["csp", "xss", "argon2id", "rbac", "hmac", "cookie", "httponly"],
    "seo": ["jsonld", "schema", "sitemap", "robots", "opengraph", "canonical"],
    "comms": ["dlq", "circuit", "breaker", "backoff", "jitter", "priority", "webhook"],
}


def _bucket(token: str, dim: int = DIM) -> int:
    digest = hashlib.sha256(token.encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") % dim


def embed(text: str, dim: int = DIM) -> List[float]:
    vec = [0.0] * dim
    tokens = re.findall(r"[a-z0-9_]+", text.lower())
    for tok in tokens:
        vec[_bucket(tok, dim)] += 1.0
        for syn in SYNONYMS.get(tok, []):
            vec[_bucket(syn, dim)] += 0.5
    norm = math.sqrt(sum(v * v for v in vec))
    return [v / norm for v in vec] if norm > 0 else vec


class RAGRetriever:
    def __init__(self, index_path: Optional[str] = None):
        base = os.path.dirname(os.path.abspath(__file__))
        self.index_path = index_path or os.path.join(base, "index", "vector_index.json")
        with open(self.index_path, "r", encoding="utf-8") as f:
            self.entries = json.load(f)

    def query(self, text: str, top_k: int = 5, category_filter: Optional[str] = None) -> List[Dict]:
        q_vec = embed(text)
        scored = []
        for entry in self.entries:
            card = entry["card"]
            if category_filter and card.get("category") != category_filter:
                continue
            vec = entry["vector"]
            score = sum(a * b for a, b in zip(q_vec, vec))
            scored.append((score, card))
        scored.sort(key=lambda item: item[0], reverse=True)
        return [{"score": round(s, 4), **c} for s, c in scored[:top_k]]


if __name__ == "__main__":
    query_text = " ".join(sys.argv[1:]).strip()
    if not query_text:
        print("Usage: python rag_knowledge/rag_retriever.py <query>")
        sys.exit(1)
    t0 = time.perf_counter()
    retriever = RAGRetriever()
    hits = retriever.query(query_text, top_k=5)
    ms = (time.perf_counter() - t0) * 1000
    print(f"Query: {query_text!r} ({len(hits)} hits in {ms:.2f}ms)")
    for h in hits:
        print(f"  [{h['score']:.4f}] {h['card_id']} | {h['source_file']} | {h['topic']}")
        print(f"           {h['summary'][:160]}")
'''
    with open(os.path.join(RAG_DIR, "rag_retriever.py"), "w", encoding="utf-8") as f:
        f.write(retriever_code)


def main() -> None:
    os.makedirs(CARDS_DIR, exist_ok=True)
    os.makedirs(INDEX_DIR, exist_ok=True)

    sources: List[tuple[str, str, str]] = []
    if os.path.isdir(DOCS_DIR):
        for root_dir, _, files in os.walk(DOCS_DIR):
            for fname in sorted(files):
                if fname.endswith(".md"):
                    full_path = os.path.join(root_dir, fname)
                    rel_source = os.path.relpath(full_path, ROOT).replace("\\", "/")
                    sources.append(("docs", rel_source, full_path))
    if os.path.isdir(SCRATCH_SPECS_DIR):
        for fname in sorted(os.listdir(SCRATCH_SPECS_DIR)):
            if fname.endswith(".md"):
                sources.append(("spec", f"specs/{fname}", os.path.join(SCRATCH_SPECS_DIR, fname)))

    cards = []
    indexed = []
    idx = 1
    for category, rel_source, full_path in sources:
        with open(full_path, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read()
        for page_num, (heading, body) in enumerate(chunk_markdown(content), start=1):
            summary = " ".join(body.split())[:220]
            prefix = "DOC" if category == "docs" else "SPEC"
            card = {
                "card_id": f"RAG-{prefix}-{idx:04d}",
                "category": category,
                "topic": heading,
                "source_file": rel_source,
                "page_number": page_num,
                "summary": summary,
                "key_entities": extract_entities(body),
                "content": body,
                "grounded_rules": extract_rules(body),
                "tags": [f"#{category}", f"#{os.path.splitext(os.path.basename(rel_source))[0]}"],
            }
            cards.append(card)
            vec_text = f"{heading} {category} {summary} {body} {' '.join(card['key_entities'])}"
            indexed.append({"card": card, "vector": embed(vec_text)})
            idx += 1

    with open(os.path.join(CARDS_DIR, "cards_master.json"), "w", encoding="utf-8") as f:
        json.dump(cards, f, indent=2)

    with open(os.path.join(INDEX_DIR, "vector_index.json"), "w", encoding="utf-8") as f:
        json.dump(indexed, f)

    summary_lines = [
        "# dollhouse Y2K — RAG Knowledge Cards Summary",
        "",
        f"Total indexed cards: **{len(cards)}** across **{len(sources)}** source files (`dim={DIM}`, L2-normalized SHA-256 vectors).",
        "",
        "| Card ID | Category | Source | Topic |",
        "| :--- | :--- | :--- | :--- |",
    ]
    for c in cards:
        topic_safe = c["topic"].replace("|", "/")
        summary_lines.append(f"| `{c['card_id']}` | {c['category']} | `{c['source_file']}` | {topic_safe} |")
    with open(os.path.join(CARDS_DIR, "cards_summary.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(summary_lines) + "\n")

    write_retriever_cli()
    print(f"RAGerizing complete: {len(cards)} cards indexed from {len(sources)} files.")


if __name__ == "__main__":
    main()
