import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export type User = { id: string; email: string; passwordHash: string; createdAt: string };
export type Chunk = { id: string; text: string; page: number | null; index: number };
export type Document = { id: string; userId: string; name: string; originalName: string; mime: string; size: number; sha256: string; version: number; status: "processing" | "ready" | "failed"; error?: string; createdAt: string; chunks: Chunk[] };
type Db = { users: User[]; documents: Document[] };

const dataDir = path.resolve(process.cwd(), "data");
const dbPath = path.join(dataDir, "db.json");
let queue = Promise.resolve();

async function load(): Promise<Db> {
  await mkdir(dataDir, { recursive: true });
  try { return JSON.parse(await readFile(dbPath, "utf8")); }
  catch { return { users: [], documents: [] }; }
}

async function save(db: Db) {
  const temp = `${dbPath}.${crypto.randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(db, null, 2));
  await rename(temp, dbPath);
}

export async function readDb<T>(fn: (db: Db) => T | Promise<T>): Promise<T> { return fn(await load()); }
export async function updateDb<T>(fn: (db: Db) => T | Promise<T>): Promise<T> {
  let result!: T;
  queue = queue.then(async () => { const db = await load(); result = await fn(db); await save(db); });
  await queue; return result;
}
