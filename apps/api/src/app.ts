import express from "express";
import cors from "cors";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import pdf from "pdf-parse";
import mammoth from "mammoth";
import { z } from "zod";
import { answer, chunkText, retrieve } from "./rag.js";
import { readDb, updateDb, type Document } from "./store.js";

const MAX = 20 * 1024 * 1024;
const allowed = new Set(["application/pdf", "text/plain", "text/markdown", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX }, fileFilter: (_r,f,cb) => cb(null, allowed.has(f.mimetype)) });
const sessionSecret = (() => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be configured in production.");
  }
  return "dev-only-secret-change-before-production";
})();
const publicDoc = ({ chunks, userId, sha256, ...d }: Document) => ({ ...d, chunkCount: chunks.length });

export const app = express();
app.use(cors({ origin: process.env.WEB_ORIGIN || "http://localhost:3000" }));
app.use(express.json({ limit: "1mb" }));
app.get("/health", (_r,res) => res.json({ ok: true }));

const auth = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  try { req.userId = (jwt.verify((req.headers.authorization || "").replace("Bearer ", ""), sessionSecret) as { sub: string }).sub; next(); }
  catch { res.status(401).json({ error: "Please sign in." }); }
};
const credentials = z.object({ email: z.string().email().transform(x => x.toLowerCase()), password: z.string().min(8).max(100) });
app.post("/auth/signup", async (req,res) => {
  const parsed = credentials.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: "Use a valid email and a password of at least 8 characters." });
  const result = await updateDb(async db => { if (db.users.some(u => u.email === parsed.data.email)) return null; const user = { id: crypto.randomUUID(), email: parsed.data.email, passwordHash: await bcrypt.hash(parsed.data.password, 12), createdAt: new Date().toISOString() }; db.users.push(user); return user; });
  if (!result) return res.status(409).json({ error: "An account with that email already exists." });
  res.status(201).json({ token: jwt.sign({}, sessionSecret, { subject: result.id, expiresIn: "7d" }), email: result.email });
});
app.post("/auth/login", async (req,res) => {
  const parsed = credentials.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: "Invalid credentials." });
  const user = await readDb(db => db.users.find(u => u.email === parsed.data.email));
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ error: "Invalid credentials." });
  res.json({ token: jwt.sign({}, sessionSecret, { subject: user.id, expiresIn: "7d" }), email: user.email });
});
app.get("/documents", auth, async (req,res) => res.json(await readDb(db => db.documents.filter(d => d.userId === req.userId).map(publicDoc))));
app.post("/documents", auth, upload.single("file"), async (req,res) => {
  if (!req.file) return res.status(400).json({ error: "Choose a PDF, DOCX, TXT, or Markdown file." });
  const name = String(req.body.name || req.file.originalname).trim().slice(0,150); const hash = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
  const existing = await readDb(db => db.documents.find(d => d.userId === req.userId && d.name.toLowerCase() === name.toLowerCase()));
  if (existing?.sha256 === hash) return res.status(409).json({ error: "That exact version is already active." });
  const id = crypto.randomUUID(); const version = (existing?.version || 0) + 1; const uploadDir = path.resolve(process.cwd(), "uploads", req.userId!); await mkdir(uploadDir, { recursive: true });
  const filePath = path.join(uploadDir, id); await writeFile(filePath, req.file.buffer);
  let doc: Document = { id, userId: req.userId!, name, originalName: req.file.originalname, mime: req.file.mimetype, size: req.file.size, sha256: hash, version, status: "processing", createdAt: new Date().toISOString(), chunks: [] };
  await updateDb(db => { db.documents.push(doc); });
  try {
    let text = ""; const data = await readFile(filePath);
    if (req.file.mimetype === "application/pdf") text = (await pdf(data)).text;
    else if (req.file.mimetype.includes("wordprocessingml")) text = (await mammoth.extractRawText({ buffer: data })).value;
    else text = data.toString("utf8");
    if (text.trim().length < 30) throw new Error("No readable text found. Scanned PDFs need OCR, which is not included in this version.");
    doc = await updateDb(db => { const target = db.documents.find(d => d.id === id)!; target.chunks = chunkText(text); target.status = "ready"; if (existing) db.documents = db.documents.filter(d => d.id !== existing.id); return target; });
    if (existing) await rm(path.resolve(process.cwd(), "uploads", req.userId!, existing.id), { force: true });
    res.status(201).json(publicDoc(doc));
  } catch (e) { const message = e instanceof Error ? e.message : "Ingestion failed"; await updateDb(db => { const d=db.documents.find(x=>x.id===id)!; d.status="failed"; d.error=message; }); res.status(422).json({ error: message }); }
});
app.delete("/documents/:id", auth, async (req,res) => {
  const removed = await updateDb(db => { const found=db.documents.find(d=>d.id===req.params.id && d.userId===req.userId); if (!found) return false; db.documents=db.documents.filter(d=>d.id!==found.id); return true; });
  if (!removed) return res.status(404).json({ error: "Document not found." }); await rm(path.resolve(process.cwd(), "uploads", req.userId!, req.params.id), { force: true }); res.status(204).end();
});
app.post("/chat", auth, async (req,res) => {
  const parsed=z.object({ question:z.string().min(2).max(1000), documentIds:z.array(z.string()).optional() }).safeParse(req.body); if(!parsed.success) return res.status(400).json({error:"Ask a question of 2-1000 characters."});
  const docs=await readDb(db=>db.documents.filter(d=>d.userId===req.userId && d.status==="ready" && (!parsed.data.documentIds?.length || parsed.data.documentIds.includes(d.id))));
  const sources=retrieve(parsed.data.question,docs); const result=await answer(parsed.data.question,sources);
  res.json({answer:result.text,mode:result.mode,sources:sources.map((s,i)=>({number:i+1,documentId:s.documentId,documentName:s.documentName,page:s.chunk.page,excerpt:s.chunk.text.slice(0,500)}))});
});
app.use((err: unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{ const msg=err instanceof multer.MulterError && err.code==="LIMIT_FILE_SIZE"?"File is larger than 20 MB.":"Request failed."; res.status(400).json({error:msg}); });
