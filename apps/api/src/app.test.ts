import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "./app.js";
import { chunkText, retrieve } from "./rag.js";
describe("API", () => { it("reports health", async () => { const r=await request(app).get("/health"); expect(r.status).toBe(200); expect(r.body.ok).toBe(true); }); });
describe("retrieval", () => {
  it("matches common word forms", () => {
    const sources = retrieve("What should be submitted?", [{ id:"d1", userId:"u1", name:"Brief", originalName:"brief.pdf", mime:"application/pdf", size:10, sha256:"x", version:1, status:"ready", createdAt:new Date().toISOString(), chunks:chunkText("What to submit: a repository, README, AI setup, and demo video.") }]);
    expect(sources).toHaveLength(1);
  });
});

const signup = async () => {
  const email = `test-${crypto.randomUUID()}@example.com`;
  const response = await request(app).post("/auth/signup").send({ email, password: "correct-horse-battery-staple" });
  expect(response.status).toBe(201);
  return response.body.token as string;
};

const uploadText = async (token: string, filename: string, text: string) => {
  const response = await request(app)
    .post("/documents")
    .set("Authorization", `Bearer ${token}`)
    .attach("file", Buffer.from(text), { filename, contentType: "text/plain" });
  expect(response.status).toBe(201);
  return response.body as { id: string; version: number };
};

describe("document privacy and lifecycle", () => {
  it("isolates users, grounds answers, replaces versions, abstains, and deletes content", async () => {
    const ownerToken = await signup();
    const otherToken = await signup();
    const first = await uploadText(
      ownerToken,
      "policy.txt",
      "The travel allowance is 40 dollars per day. Employees submit receipts within ten days."
    );

    const grounded = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ question: "What is the travel allowance?", documentIds: [first.id] });
    expect(grounded.status).toBe(200);
    expect(grounded.body.mode).not.toBe("no-evidence");
    expect(grounded.body.answer).toContain("[1]");
    expect(grounded.body.sources[0]).toMatchObject({ documentId: first.id, documentName: "policy.txt" });

    const isolated = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ question: "What is the travel allowance?", documentIds: [first.id] });
    expect(isolated.status).toBe(200);
    expect(isolated.body.mode).toBe("no-evidence");
    expect(isolated.body.sources).toEqual([]);

    const second = await uploadText(
      ownerToken,
      "policy.txt",
      "The travel allowance is 75 dollars per day. Employees submit receipts within five days."
    );
    expect(second.version).toBe(2);

    const listed = await request(app).get("/documents").set("Authorization", `Bearer ${ownerToken}`);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].id).toBe(second.id);

    const oldVersion = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ question: "What is the travel allowance?", documentIds: [first.id] });
    expect(oldVersion.body.mode).toBe("no-evidence");

    const unsupported = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ question: "Who won the lunar chess tournament?", documentIds: [second.id] });
    expect(unsupported.body.mode).toBe("no-evidence");

    const removed = await request(app)
      .delete(`/documents/${second.id}`)
      .set("Authorization", `Bearer ${ownerToken}`);
    expect(removed.status).toBe(204);

    const afterDelete = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ question: "What is the travel allowance?", documentIds: [second.id] });
    expect(afterDelete.body.mode).toBe("no-evidence");
    expect(afterDelete.body.sources).toEqual([]);
  }, 20_000);
});
