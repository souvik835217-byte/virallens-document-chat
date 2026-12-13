# Sift - chat with your documents

Sift is a small, shippable RAG application for asking questions across private documents. It favors grounded answers over fluent guesses: answers include the retrieved passages, no-evidence questions are declined, and document replacement removes the old version from retrieval.

## Run it

Requirements: Node.js 20+.

```bash
cp .env.example .env
npm install
npm run dev
```

Open http://localhost:3000. The API runs on http://localhost:4000. On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

An OpenAI key is optional. Without one, Sift uses a deterministic extractive answer assembled from the best matching passages; this makes the entire upload-to-answer flow testable without a paid dependency. Add `OPENAI_API_KEY` for synthesized answers.

## How it works

1. Signup creates a bcrypt-hashed account; API access uses a short-lived signed token.
2. Upload accepts PDF, DOCX, TXT, and Markdown up to 20 MB. Files are stored under a per-user directory.
3. Text is extracted, normalized, and split into roughly 1,100-character, page-aware chunks.
4. Retrieval ranks only the signed-in user's active chunks using normalized lexical overlap. The selected-document filter is applied before ranking.
5. The answerer receives only the top six passages. Its prompt treats document text as untrusted evidence and requires inline citations. The UI always exposes the underlying excerpts.
6. Uploading a file with the same display name is an atomic replacement: the new version must finish indexing before the prior version and its original file are removed.
7. Delete removes both the source file and every stored chunk.

The datastore is a small atomically-written JSON file to keep local evaluation to one command. Writes are serialized, and authorization predicates are applied to every document lookup. This is intentionally a prototype boundary, not the production persistence choice.

`SESSION_SECRET` has a development-only fallback for local evaluation. Production startup fails unless an explicit secret is configured.

## Decisions and trade-offs

- **Trust before chat polish.** Source passages, abstention, tenant-scoped retrieval, version replacement, and deletion are in the first version because the research quotes make these product-critical.
- **Lexical retrieval before embeddings.** It is dependency-free, inspectable, and surprisingly strong for names, clauses, and policy language. It is weaker for paraphrases; production would add hybrid BM25 + embeddings and a reranker.
- **Complete replacement, not version history.** Old content cannot accidentally appear in answers. A production audit/archive feature would need a separate, explicitly non-retrievable state.
- **Text-layer PDFs only.** PDF tables retain extracted text but not full cell geometry. Scans fail clearly rather than pretending ingestion succeeded. OCR and table-layout extraction are the next ingestion investments.
- **Visible evidence, not confidence percentages.** A made-up percentage invites over-trust. Reviewers get the actual passage and page indicator instead.
- **No persistent chat history.** Conversations remain in the browser session. This reduces the amount of private derived data stored in an MVP.

## Not built

- OCR for scans and image-only PDFs.
- Layout-aware table reconstruction and spreadsheet ingestion.
- Email verification, password reset, SSO, teams, roles, and sharing.
- Background job infrastructure, malware scanning, quotas, and rate limiting.
- Conversation persistence and streaming responses.
- Production database/object storage and encryption-key management.

These are important, but each can be added without changing the core trust model demonstrated here.

## Biggest risks

1. **False grounding:** a retrieved passage can be relevant but insufficient, and a model can still overstate it. Mitigate with evaluation sets, claim-level citation checks, reranking, and stricter abstention.
2. **Prompt injection inside documents:** the system prompt explicitly treats document instructions as data, but model-only defenses are incomplete. Add adversarial ingestion/evaluation and output validation.
3. **Extraction errors:** tables, columns, scans, and malformed PDFs can silently change meaning. Production needs layout-aware extraction, OCR quality signals, and page previews.
4. **Privacy lifecycle:** backups, logs, analytics, and model providers can retain data beyond deletion. Production deletion must cover every replica with auditable retention policies and a zero-retention model agreement.
5. **Prototype storage:** JSON and local files do not support horizontal scaling or robust disaster recovery. Move to Postgres with row-level security plus encrypted object storage before real users.

## Tests and checks

```bash
npm test
npm run build
```

Manual acceptance checks: create two accounts and verify isolation; upload and query a PDF; ask an unsupported question and confirm abstention; replace a same-named file and confirm the old answer disappears; delete it and confirm it is no longer retrievable.

The API integration suite automates those trust-critical checks with isolated test accounts and text documents. PDF extraction and the responsive interface remain manual acceptance checks.

## Demo video outline (2-3 minutes)

1. Sign up, upload a PDF, and select it.
2. Ask one answerable question; open the cited source passages.
3. Ask an unsupported question to show abstention.
4. Upload a revised same-named file and show the version bump and changed answer.
5. Delete the document.
6. Decision to defend: **evidence and abstention ship before conversational polish** because a confident, untraceable error is worse than no answer for decisions based on private documents.

## AI setup and correction log

See [AGENTS.md](./AGENTS.md) for the working rules used with the coding agent. One important AI mistake during design was proposing “confidence scores” derived from retrieval similarity. That number would look probabilistic while only measuring token overlap. I rejected it by tracing what the score actually represented and replaced it with inspectable passages plus explicit no-evidence behavior.
