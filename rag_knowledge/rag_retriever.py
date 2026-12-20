"""Standalone semantic retriever CLI for dollhouse Y2K RAG knowledge base."""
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
