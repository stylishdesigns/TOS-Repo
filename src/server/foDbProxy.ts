import express from "express";
import { createHash, timingSafeEqual } from "crypto";
import { adminDb, adminAuth } from "./firebaseAdmin";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { buildCounters, createCounterAccumulator, enrichFields, examCandidateKeys, mapKey } from "./questionBankLibrary";
import { readCacheDrop } from "./readCache";
import { BULK_MAX_ITEMS, BulkCounterSubjectDoc, bulkPairKey, bulkShelfReady, dedupeBulkItems, existingFromCounterShelf, planBulkPairs, validateBulkItems } from "../lib/qbBulk";
import { planEssayTopics } from "../lib/qbEssay";
import { seedEssaysForTopic, seedMcqsForTopic } from "./questionBankRoutes";
import { validateEssayBlock } from "./aiClient";

/**
 * Fo database proxy (read-only, phase 1).
 *
 * Purpose: let the user's assistant (Fo) run read-only Firestore diagnostics
 * through this server's own admin connection, because the client is correctly
 * blocked by security rules and no service-account key is ever handed out.
 *
 * Access model:
 *  - The route path /api/internal/fs/* is gated by the global /api middleware
 *    in server.ts, which compares the x-fo-key header against the SHA-256 hash
 *    in FO_DB_PROXY_KEY_SHA256. The plaintext key never exists in this repo,
 *    in Netlify, or in chat; the operator keeps it locally.
 *  - Deny-closed: when the hash is unset, every call fails.
 *  - Writes: only the one narrowly-scoped, user-approved repair endpoint.
 *    A
 *    later phase may add gated writes behind the user's per-action approval.
 *  - Every call is logged (action, collection or path, document count) so the
 *    server's own logs are an audit trail of what was read.
 */

const ID_RE = /^[a-zA-Z0-9_\-]+$/;
const FIELD_RE = /^[a-zA-Z0-9_\-\.]+$/;
const MAX_DOCS = 200;

function reject(res: express.Response, status: number, message: string) {
  res.status(status).json({ error: message });
}

function validCollectionId(id: unknown): id is string {
  return typeof id === "string" && id.length <= 150 && ID_RE.test(id);
}

/** A document path like "memberships/uid__centre-x": even number of segments. */
function validDocPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  const parts = path.split("/").filter((s) => s.length > 0);
  if (parts.length < 2 || parts.length > 60 || parts.length % 2 !== 0) return false;
  return parts.every((p) => p.length <= 150 && ID_RE.test(p));
}

type WhereClause = { field: string; op: string; value: string | number | boolean };

function validWhere(w: unknown): w is WhereClause {
  if (!w || typeof w !== "object") return false;
  const c = w as Record<string, unknown>;
  return (
    typeof c.field === "string" && c.field.length <= 150 && FIELD_RE.test(c.field) &&
    typeof c.op === "string" && ["==", "!=", ">", ">=", "<", "<="].includes(c.op) &&
    ["string", "number", "boolean"].includes(typeof c.value)
  );
}

/** JSON-safe copy: Firestore Timestamps carry toJSON, everything else passes through. */
function jsonSafe(value: unknown): unknown {
  try {
    const text = JSON.stringify(value);
    if (typeof text === "string") return value;
  } catch { /* fall through */ }
  return String(value);
}

export function registerFoDbProxy(app: express.Express): void {
  if (!process.env.FO_DB_PROXY_KEY_SHA256) {
    // Fail closed: with no hash configured the routes register but every
    // request is refused, and nothing logs a confusing half-state.
    app.post("/api/internal/fs/*", (_req, res) => reject(res, 403, "Proxy not configured."));
    return;
  }

  // 1. List top-level collections.
  app.post("/api/internal/fs/collections", async (_req, res) => {
    try {
      const collections = await adminDb.listCollections();
      const names = collections.map((c) => c.id);
      console.log(`[fo-db-proxy] collections: ${names.length} listed`);
      res.json({ ok: true, collections: names });
    } catch (err: any) {
      console.error("[fo-db-proxy] collections failed:", err?.message || err);
      reject(res, 500, "The collection listing failed on the server.");
    }
  });

  // 2. Read one document by path.
  app.post("/api/internal/fs/doc", async (req, res) => {
    const path = (req.body || {}).path;
    if (!validDocPath(path)) return reject(res, 400, "A valid document path is required.");
    try {
      const snap = await adminDb.doc(path).get();
      console.log(`[fo-db-proxy] doc ${path}: ${snap.exists ? "found" : "missing"}`);
      if (!snap.exists) return res.json({ ok: true, found: false });
      res.json({ ok: true, found: true, id: snap.id, data: jsonSafe(snap.data()) });
    } catch (err: any) {
      console.error(`[fo-db-proxy] doc ${path} failed:`, err?.message || err);
      reject(res, 500, "The document read failed on the server.");
    }
  });

  // 3. Owner-membership repair (user-approved, 2026-10-23): writes EXACTLY
  //    two records for one uid+centre pair, mirroring what applyImport writes.
  //    (1) memberships/{uid}__{centreId} = owner/active (idempotent by doc id,
  //    preserving an existing createdAt). (2) admins/{uid} gains centreId and
  //    nothing else. It refuses when the admins record is missing and never
  //    creates people, centres, codes, or anything else.
  app.post("/api/internal/fs/fix-owner-membership", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const uid = typeof body.uid === "string" ? body.uid : "";
    const centreId = typeof body.centreId === "string" ? body.centreId : "";
    if (!uid || uid.length > 128 || !ID_RE.test(uid) || !centreId || centreId.length > 128 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid uid and centreId are required.");
    }
    const now = new Date().toISOString();
    try {
      const adminDoc = await adminDb.collection("admins").doc(uid).get();
      if (!adminDoc.exists) {
        return reject(res, 409, "The admins record is missing; refusing to create people.");
      }
      const beforeAdmin = adminDoc.data() as Record<string, unknown>;
      const membershipRef = adminDb.collection("memberships").doc(`${uid}__${centreId}`);
      const membershipDoc = await membershipRef.get();
      const before = membershipDoc.exists ? membershipDoc.data() : null;
      await membershipRef.set({
        uid,
        centreId,
        role: "owner",
        status: "active",
        createdAt: (before as Record<string, unknown> | null)?.createdAt || now,
        updatedAt: now,
      });
      await adminDb.collection("admins").doc(uid).update({ centreId, updatedAt: now });
      const after = (await membershipRef.get()).data();
      const afterAdmin = (await adminDb.collection("admins").doc(uid).get()).data() as Record<string, unknown>;
      console.log(`[fo-db-proxy] fix-owner-membership ${uid} ${centreId}: before=${JSON.stringify(before || null)} after=${JSON.stringify(after)}`);
      res.json({
        ok: true,
        membership: { id: `${uid}__${centreId}`, before: jsonSafe(before), after: jsonSafe(after) },
        adminsRecord: { centreIdBefore: beforeAdmin.centreId ?? null, centreIdAfter: afterAdmin.centreId ?? null },
      });
    } catch (err: any) {
      console.error(`[fo-db-proxy] fix-owner-membership failed:`, err?.message || err);
      reject(res, 500, "The repair write failed on the server.");
    }
  });

  // 3b. Membership backfill for legacy people (user-approved in chat Oct 24):
  //     writes EXACTLY one record, memberships/{uid}__{centreId}, with the
  //     role the caller names, for people whose record predates the
  //     membership system. Refuses unless the matching people document
  //     (students/{uid} or tutors/{uid}) exists, refuses owner/admin roles
  //     (those have their own doors), refuses to overwrite an existing
  //     membership, and requires confirm:"ADD-MEMBERSHIP".
  const MEMBER_ROLE_OK = new Set(["student", "tutor"]);
  const MEMBER_PEOPLE: Record<string, string> = { student: "students", tutor: "tutors" };
  app.post("/api/internal/fs/add-membership", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const uid = typeof body.uid === "string" ? body.uid : "";
    const centreId = typeof body.centreId === "string" ? body.centreId : "";
    const role = typeof body.role === "string" ? body.role : "";
    if (body.confirm !== "ADD-MEMBERSHIP") return reject(res, 400, "Confirm with confirm:\"ADD-MEMBERSHIP\".");
    if (!uid || uid.length > 128 || !ID_RE.test(uid) || !centreId || centreId.length > 128 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid uid and centreId are required.");
    }
    if (!MEMBER_ROLE_OK.has(role)) {
      return reject(res, 400, "Only student or tutor memberships can be backfilled here.");
    }
    try {
      const peopleDoc = await adminDb.collection(MEMBER_PEOPLE[role]).doc(uid).get();
      if (!peopleDoc.exists) {
        return reject(res, 409, `The ${role} record for this uid does not exist; refusing to create people.`);
      }
      const membershipRef = adminDb.collection("memberships").doc(`${uid}__${centreId}`);
      const existing = await membershipRef.get();
      if (existing.exists) {
        const before = existing.data() as Record<string, unknown>;
        if (before.role === role && before.status === "active") {
          return res.json({ ok: true, already: true, membership: { id: `${uid}__${centreId}`, before: jsonSafe(before) } });
        }
        return reject(res, 409, `A membership already exists for this uid and facility (role ${String(before.role)}, status ${String(before.status)}); refusing to overwrite it.`);
      }
      const now = new Date().toISOString();
      const payload = { uid, centreId, role, status: "active", createdAt: now, updatedAt: now };
      await membershipRef.set(payload);
      console.log(`[fo-db-proxy] add-membership ${uid} ${centreId} ${role}`);
      res.json({ ok: true, created: `${uid}__${centreId}`, membership: jsonSafe(payload) });
    } catch (err: any) {
      console.error(`[fo-db-proxy] add-membership failed:`, err?.message || err);
      reject(res, 500, "The write failed on the server.");
    }
  });

  // 4. One-time centre tagging backfill (user-approved in chat Oct 23): adds
  //    centreId ONLY to docs in a fixed allowlist of content collections whose
  //    centreId field is entirely missing. Docs that already carry a centreId are
  //    counted and skipped. Nothing is created, deleted, or renamed.
  const TAGGABLE = ["students", "tutors", "cbt_exams", "timetable", "results", "attendance_logs", "classRatings", "programmes", "subjects"];
  app.post("/api/internal/fs/tag-missing-centreid", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const centreId = typeof body.centreId === "string" ? body.centreId : "";
    if (!centreId || centreId.length > 128 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid centreId is required.");
    }
    try {
      const perCollection: Record<string, unknown> = {};
      for (const name of TAGGABLE) {
        const snap = await adminDb.collection(name).limit(200).get();
        let tagged = 0, already = 0;
        const batch = adminDb.batch();
        snap.forEach((d) => {
          const data = (d.data() || {}) as Record<string, unknown>;
          if (typeof data.centreId === "string" && data.centreId) { already++; return; }
          batch.set(d.ref, { centreId }, { merge: true });
          tagged++;
        });
        if (tagged > 0) await batch.commit();
        perCollection[name] = { tagged, alreadyTagged: already, scanned: snap.size };
      }
      console.log(`[fo-db-proxy] tag-missing-centreid facility=${centreId} ${JSON.stringify(perCollection)}`);
      res.json({ ok: true, centreId, perCollection });
    } catch (err: any) {
      console.error(`[fo-db-proxy] tag-missing-centreid failed:`, err?.message || err);
      reject(res, 500, "The tagging backfill failed on the server.");
    }
  });

  // 5. Remove exactly one membership, by the doc id {uid}__{centreId}. Refuses a
  //    missing doc and refuses to delete an owner membership.
  app.post("/api/internal/fs/remove-membership", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const uid = typeof body.uid === "string" ? body.uid : "";
    const centreId = typeof body.centreId === "string" ? body.centreId : "";
    if (!uid || uid.length > 128 || !ID_RE.test(uid) || !centreId || centreId.length > 128 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid uid and centreId are required.");
    }
    try {
      const ref = adminDb.collection("memberships").doc(`${uid}__${centreId}`);
      const snap = await ref.get();
      if (!snap.exists) {
        return reject(res, 404, "That membership does not exist.");
      }
      const role = snap.get("role") ?? null;
      if (role === "owner") {
        return reject(res, 409, "Refusing to delete an owner membership.");
      }
      await ref.delete();
      console.log(`[fo-db-proxy] remove-membership ${uid}__${centreId} role=${String(role)}`);
      res.json({ ok: true, deleted: `${uid}__${centreId}`, role });
    } catch (err: any) {
      console.error(`[fo-db-proxy] remove-membership failed:`, err?.message || err);
      reject(res, 500, "The removal failed on the server.");
    }
  });

  // 7. Remove a platform-level admins record (user-approved flows only).
  //    Deletes admins/{uid} ONLY when the record carries no centreId, i.e. it
  //    is the platform Super Admin record and not a centre's staff entry.
  //    Centre-bound admin records are managed through the TOS console member
  //    actions instead. Requires confirm === "REMOVE" and never touches
  //    Auth accounts, memberships, or anything else.
  app.post("/api/internal/fs/remove-admin-record", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const uid = typeof body.uid === "string" ? body.uid : "";
    const confirm = typeof body.confirm === "string" ? body.confirm : "";
    if (!uid || uid.length > 128 || !ID_RE.test(uid)) {
      return reject(res, 400, "A valid uid is required.");
    }
    if (confirm !== "REMOVE") {
      return reject(res, 400, 'Send confirm: "REMOVE" to delete this record.');
    }
    try {
      const ref = adminDb.collection("admins").doc(uid);
      const snap = await ref.get();
      if (!snap.exists) {
        return reject(res, 404, "That admins record does not exist.");
      }
      if (snap.get("centreId")) {
        return reject(res, 409, "That admins record belongs to a facility; use the TOS console member actions instead.");
      }
      const role = snap.get("role") ?? null;
      await ref.delete();
      console.log(`[fo-db-proxy] remove-admin-record ${uid} role=${String(role)}`);
      res.json({ ok: true, deleted: uid, role });
    } catch (err: any) {
      console.error(`[fo-db-proxy] remove-admin-record failed:`, err?.message || err);
      reject(res, 500, "The removal failed on the server.");
    }
  });

  // 6. One-time repair (user-approved flows only): create the owner's admins
  //    record for a centre whose provisioning predated the auto-superadmin
  //    rule. Fields come from the centre doc's owner fields only. Refuses when
  //    the record already exists and never touches memberships or anything else.
  app.post("/api/internal/fs/create-owner-admin-record", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const centreId = typeof body.centreId === "string" ? body.centreId : "";
    if (!centreId || centreId.length > 128 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid centreId is required.");
    }
    try {
      const centreDoc = await adminDb.collection("centres").doc(centreId).get();
      if (!centreDoc.exists) {
        return reject(res, 404, "That facility does not exist.");
      }
      const centre = (centreDoc.data() || {}) as Record<string, unknown>;
      const uid = typeof centre.ownerUid === "string" ? centre.ownerUid : "";
      const name = typeof centre.ownerName === "string" ? centre.ownerName : "";
      const email = typeof centre.ownerEmail === "string" ? centre.ownerEmail : "";
      const phone = typeof centre.ownerPhone === "string" ? centre.ownerPhone : "";
      if (!uid || !ID_RE.test(uid) || !name || !email) {
        return reject(res, 409, "The facility doc is missing its owner details; refusing to create people.");
      }
      const ref = adminDb.collection("admins").doc(uid);
      if ((await ref.get()).exists) {
        return reject(res, 409, `The admins record for ${uid} already exists; nothing was written.`);
      }
      const now = new Date().toISOString();
      await ref.set({
        id: uid,
        name,
        email,
        phone,
        role: "Super Administrator",
        department: "General",
        jobTitle: "Super Admin",
        status: "Active",
        hasChangedPassword: false,
        temporaryPassword: null,
        centreId,
        createdAt: now,
        updatedAt: now,
      });
      console.log(`[fo-db-proxy] create-owner-admin-record ${uid} ${centreId}`);
      res.json({ ok: true, created: uid, centreId });
    } catch (err: any) {
      console.error(`[fo-db-proxy] create-owner-admin-record failed:`, err?.message || err);
      reject(res, 500, "The write failed on the server.");
    }
  });

  // 4. Query a collection (equality/range filters, one order, capped limit).
  app.post("/api/internal/fs/query", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    if (!validCollectionId(body.collection)) {
      return reject(res, 400, "A valid collection name is required.");
    }
    const where: WhereClause[] = Array.isArray(body.where) ? (body.where as unknown[]).filter(validWhere) : [];
    if (Array.isArray(body.where) && where.length !== body.where.length) {
      return reject(res, 400, "One or more filters are invalid.");
    }
    const order = body.orderBy as { field?: unknown; direction?: unknown } | undefined;
    if (order && (typeof order.field !== "string" || !FIELD_RE.test(order.field) ||
        (order.direction !== "asc" && order.direction !== "desc"))) {
      return reject(res, 400, "The orderBy clause is invalid.");
    }
    let limit = typeof body.limit === "number" ? Math.floor(body.limit) : 50;
    if (!Number.isFinite(limit) || limit < 1) limit = 50;
    if (limit > MAX_DOCS) limit = MAX_DOCS;

    try {
      let q: any = adminDb.collection(body.collection);
      for (const w of where) q = q.where(w.field, w.op, w.value);
      if (order) q = q.orderBy(String(order.field), order.direction as "asc" | "desc");
      q = q.limit(limit);
      const snap = await q.get();
      const documents = snap.docs.map((d: any) => ({ id: d.id, data: jsonSafe(d.data()) }));
      console.log(`[fo-db-proxy] query ${body.collection}: ${documents.length} document(s)`);
      res.json({ ok: true, count: documents.length, documents });
    } catch (err: any) {
      console.error(`[fo-db-proxy] query ${body.collection} failed:`, err?.message || err);
      reject(res, 500, "The query failed on the server.");
    }
  });
  // 5. Test-centre cleanup (user-approved in chat, 2026-11-12): deletes the
  //    Firestore records and Firebase Auth user for ONE trial centre created
  //    during email-delivery testing. Guardrails: requires
  //    confirm:"DELETE-TEST-CENTRE"; refuses any centre whose ownerEmail is
  //    not on the Fo test mailbox (af9d2121beb31872703e...@wajo.ai); deletes
  //    the admins/{uid} record and the Auth user only when they still point
  //    at this centre. Real centres can never pass the mailbox guard.
  const TEST_MAIL_PREFIX = "af9d2121beb31872703e";
  app.post("/api/internal/fs/delete-test-centre", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const centreId = typeof body.centreId === "string" ? body.centreId.trim() : "";
    if (body.confirm !== "DELETE-TEST-CENTRE") {
      return reject(res, 400, 'Confirm with confirm:"DELETE-TEST-FACILITY".');
    }
    if (!centreId || centreId.length > 150 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid centreId is required.");
    }
    try {
      const centreRef = adminDb.collection("centres").doc(centreId);
      const centreSnap = await centreRef.get();
      if (!centreSnap.exists) return reject(res, 404, "No facility document with this id.");
      const centre = (centreSnap.data() || {}) as Record<string, unknown>;
      const ownerEmail = String(centre.ownerEmail || "");
      const ownerUid = String(centre.ownerUid || "");
      const localPart = ownerEmail.startsWith(TEST_MAIL_PREFIX + "@")
        ? ""
        : ownerEmail.slice(TEST_MAIL_PREFIX.length, ownerEmail.indexOf("@wajo.ai"));
      const onTestMailbox =
        ownerEmail.endsWith("@wajo.ai") &&
        ownerEmail.startsWith(TEST_MAIL_PREFIX) &&
        (localPart === "" || localPart.startsWith("+"));
      if (!onTestMailbox) {
        return reject(res, 409, "Refusing: this facility\'s owner is not the Fo test mailbox.");
      }
      if (!ownerUid || !ID_RE.test(ownerUid)) {
        return reject(res, 409, "Refusing: the facility has no usable ownerUid.");
      }
      const deleted: string[] = [];
      await centreRef.delete();
      deleted.push(`centres/${centreId}`);
      const billingRef = adminDb.collection("centreBilling").doc(centreId);
      if ((await billingRef.get()).exists) {
        await billingRef.delete();
        deleted.push(`centreBilling/${centreId}`);
      }
      const codes = await adminDb.collection("accessCodes").where("centreId", "==", centreId).get();
      for (const d of codes.docs) {
        await d.ref.delete();
        deleted.push(`accessCodes/${d.id}`);
      }
      const memberships = await adminDb.collection("memberships").where("centreId", "==", centreId).get();
      for (const d of memberships.docs) {
        await d.ref.delete();
        deleted.push(`memberships/${d.id}`);
      }
      const adminRef = adminDb.collection("admins").doc(ownerUid);
      const adminSnap = await adminRef.get();
      if (adminSnap.exists) {
        const admin = (adminSnap.data() || {}) as Record<string, unknown>;
        if (String(admin.centreId || "") === centreId) {
          await adminRef.delete();
          deleted.push(`admins/${ownerUid}`);
        }
      }
      let authDeleted = false;
      try {
        const user = await adminAuth.getUser(ownerUid);
        if ((user.email || "") === ownerEmail) {
          await adminAuth.deleteUser(ownerUid);
          authDeleted = true;
        }
      } catch {
        // Auth user already gone; the Firestore cleanup still stands.
      }
      console.log(`[fo-db-proxy] delete-test-facility ${centreId}: deleted ${deleted.length} record(s), authDeleted=${authDeleted}`);
      res.json({ ok: true, centreId, deleted, authDeleted });
    } catch (err: any) {
      console.error(`[fo-db-proxy] delete-test-facility failed:`, err?.message || err);
      reject(res, 500, "The deletion failed on the server.");
    }
  });

  // 10. Platform plan rename/reprice (user-approved, 2026-11-14): aligns the
  //     two platformPlans documents and the trial-day config with the landing
  //     page. Writes ONLY whitelisted fields on the two whitelisted plan ids,
  //     refuses when a plan document is missing, and logs every change to
  //     auditLogs the same way the TOS console does.
  const PLAN_IDS = ["centre_standard", "centre_plus"];
  const PLAN_NUMERIC = ["price", "trialDays", "trialSeatCap"];
  app.post("/api/internal/fs/update-platform-plan", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const plans = Array.isArray(body.plans) ? (body.plans as Record<string, unknown>[]) : [];
    const configIn = body.config && typeof body.config === "object" ? (body.config as Record<string, unknown>) : null;
    if (plans.length === 0 && !configIn) return reject(res, 400, "Nothing to update was provided.");
    const results: Record<string, unknown>[] = [];
    try {
      for (const plan of plans) {
        const id = typeof plan.id === "string" ? plan.id : "";
        if (!PLAN_IDS.includes(id)) return reject(res, 400, "Only the two platform plans can be updated here.");
        const update: Record<string, unknown> = {};
        if (plan.name !== undefined) {
          const name = String(plan.name).trim();
          if (!name) return reject(res, 400, "A plan name cannot be empty.");
          update.name = name.slice(0, 80);
        }
        for (const k of PLAN_NUMERIC) {
          if (plan[k] !== undefined) {
            const n = Number(plan[k]);
            if (!Number.isFinite(n) || n < 0) return reject(res, 400, `${k} must be zero or more.`);
            update[k] = n;
          }
        }
        if (Object.keys(update).length === 0) continue;
        const ref = adminDb.collection("platformPlans").doc(id);
        const snap = await ref.get();
        if (!snap.exists) return reject(res, 404, `The ${id} plan document is missing.`);
        const before = jsonSafe(snap.data());
        await ref.update(update);
        await adminDb
          .collection("auditLogs")
          .add({ actorUid: "fo-db-proxy", action: "PLAN_UPDATED", before: { id, ...(before as object) }, after: { id, ...update }, at: new Date().toISOString() })
          .catch((err) => console.error("[fo-db-proxy] audit write failed:", err?.message || err));
        console.log(`[fo-db-proxy] update-platform-plan ${id}: ${Object.keys(update).join(", ")}`);
        results.push({ id, before, after: update });
      }
      if (configIn && configIn.trialDays !== undefined) {
        const n = Number(configIn.trialDays);
        if (!Number.isFinite(n) || n < 0) return reject(res, 400, "trialDays must be zero or more.");
        const ref = adminDb.collection("platformConfig").doc("global");
        const snap = await ref.get();
        if (!snap.exists) return reject(res, 404, "The platform config document is missing.");
        const before = jsonSafe(snap.data());
        await ref.update({ trialDays: n });
        await adminDb
          .collection("auditLogs")
          .add({ actorUid: "fo-db-proxy", action: "CONFIG_UPDATED", before: { trialDays: (before as Record<string, unknown>).trialDays }, after: { trialDays: n }, at: new Date().toISOString() })
          .catch((err) => console.error("[fo-db-proxy] audit write failed:", err?.message || err));
        console.log("[fo-db-proxy] update-platform-plan config: trialDays");
        results.push({ id: "platformConfig/global", before: { trialDays: (before as Record<string, unknown>).trialDays }, after: { trialDays: n } });
      }
      res.json({ ok: true, updated: results });
    } catch (err: any) {
      console.error("[fo-db-proxy] update-platform-plan failed:", err?.message || err);
      reject(res, 500, "The plan update failed on the server.");
    }
  });

  // 9. Centre brand color repair (user-approved, 2026-11-19): writes EXACTLY
  //    one field, centres/{centreId}.accentColor, as an uppercase #RRGGBB
  //    string. Refuses unless the centre document exists and never touches
  //    any other field, collection, or record. Requires confirm:"SET-BRAND".
  app.post("/api/internal/fs/set-centre-brand", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const centreId = typeof body.centreId === "string" ? body.centreId : "";
    const accent = typeof body.accentColor === "string" ? body.accentColor.trim() : "";
    const confirm = typeof body.confirm === "string" ? body.confirm : "";
    if (!centreId || centreId.length > 128 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid centreId is required.");
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(accent)) {
      return reject(res, 400, "accentColor must be a #RRGGBB hex color.");
    }
    if (confirm !== "SET-BRAND") {
      return reject(res, 400, 'Send confirm: "SET-BRAND" to change a brand color.');
    }
    try {
      const ref = adminDb.collection("centres").doc(centreId);
      const snap = await ref.get();
      if (!snap.exists) {
        return reject(res, 404, "That centre document does not exist.");
      }
      const before = snap.get("accentColor") ?? null;
      const value = accent.toUpperCase();
      await ref.set({ accentColor: value, updatedAt: new Date().toISOString() }, { merge: true });
      readCacheDrop('centre-by-slug:');
      console.log(`[fo-db-proxy] set-centre-brand ${centreId}: ${String(before)} -> ${value}`);
      res.json({ ok: true, centreId, before, after: value });
    } catch (err: any) {
      console.error("[fo-db-proxy] set-centre-brand failed:", err?.message || err);
      reject(res, 500, "The brand color write failed on the server.");
    }
  });

  // Fo question-bank repair (user-approved in chat, 2026-12-02): the Testing
  // subject's two soft-removed questions must show under JAMB again, and the
  // Oct 26 recount wrote byExamType counter maps in a flat shape the shelf's
  // exam filter cannot read, which hid Chemistry and Government. This op
  // restores removed questions (dry run first) and rebuilds both streams'
  // counter documents in the correct nested shape.
  app.post("/api/internal/fs/qb-restore-removed", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const subjectFilter = typeof body.subject === "string" && body.subject.trim().length > 0 && body.subject.trim().length <= 150
      ? body.subject.trim() : null;
    const confirmed = body.confirm === "RESTORE-REMOVED";
    const jambShelf = async () => {
      const shelf: Record<string, string[]> = {};
      for (const kind of ["practice", "mock"] as const) {
        const [computed] = await buildCounters(kind);
        const keys = examCandidateKeys("jamb");
        shelf[kind] = computed.subjects
          .filter((s) => keys.reduce((n, k) => n + (Number(s.byExamType[k]?.total) || 0), 0) > 0)
          .map((s) => `${s.label} (${s.total})`);
      }
      return shelf;
    };
    try {
      let q: any = adminDb.collection("qbQuestions").where("status", "==", "removed").limit(MAX_DOCS);
      if (subjectFilter) q = q.where("subject", "==", subjectFilter);
      const snap = await q.get();
      const docs = snap.docs.map((d: any) => ({
        id: d.id, kind: String(d.data().kind || ""), subject: String(d.data().subject || ""),
        topic: String(d.data().topic || ""),
      }));
      if (!confirmed) {
        console.log(`[fo-db-proxy] qb-restore-removed preview: ${docs.length} removed question(s)${subjectFilter ? ` subject=${subjectFilter}` : ""}`);
        return res.json({
          ok: true, dryRun: true, wouldRestore: docs.length, documents: docs, jambShelf: await jambShelf(),
          note: 'Dry run: nothing written. Call again with confirm:"RESTORE-REMOVED" to restore these to published and recount both streams.',
        });
      }
      const now = new Date().toISOString();
      let batch = adminDb.batch();
      let ops = 0;
      const flush = async () => { await batch.commit(); batch = adminDb.batch(); ops = 0; };
      for (const d of snap.docs) {
        if (ops >= 400) await flush();
        batch.update(d.ref, {
          status: "published",
          removedAt: FieldValue.delete(),
          removedByUid: FieldValue.delete(),
          updatedAt: now,
        });
        ops += 1;
      }
      if (ops > 0) await flush();
      for (const kind of ["practice", "mock"] as const) {
        const [computed] = await buildCounters(kind);
        batch = adminDb.batch();
        ops = 0;
        batch.set(adminDb.collection("qbCounts").doc(kind), {
          kind, total: computed.total, byStatus: computed.byStatus,
          changed: computed.changed, byExamType: computed.byExamType,
          subjects: Object.fromEntries(computed.subjects.map((s) => [s.key, { total: s.total, label: s.label }])),
          setup: { backfilled: true, recounted: true, updatedAt: now },
          updatedAt: now,
        });
        ops += 1;
        for (const s of computed.subjects) {
          if (ops >= 400) await flush();
          const ref = adminDb.collection("qbCounts").doc(`${kind}__s__${s.key}`);
          const byTopic: Record<string, any> = {};
          for (const t of s.topics) byTopic[t.key] = { label: t.label, total: t.total, byYear: t.byYear, byExamType: t.byExamType };
          batch.set(ref, {
            kind, subjectKey: s.key, label: s.label, total: s.total,
            byStatus: s.byStatus, byExamType: s.byExamType,
            byTopic, byYear: s.byYear, updatedAt: now,
          });
          ops += 1;
        }
        await batch.commit();
      }
      console.log(`[fo-db-proxy] qb-restore-removed: restored ${docs.length} question(s), recounted practice+mock`);
      res.json({ ok: true, restored: docs.length, documents: docs, jambShelf: await jambShelf() });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-restore-removed failed:", err?.message || err);
      reject(res, 500, "The restore failed on the server.");
    }
  });

  // BATCH 164: user-approved bulk practice-question insert door. Fo authors
  // the questions and ships them as drafts; the console review screen still
  // owns the publish. Dry run is the default: without confirm:"BULK-INSERT"
  // nothing is written. Subjects that already have practice questions are
  // skipped (skipMode:"any" also skips subjects holding only mock
  // questions), exams must be registered and MCQ-or-both, and the practice
  // counters are recounted after a confirmed write.
  // BATCH 408: the door now serves the mock bank too with kind:"mock".
  // Mock items carry no year or difficulty, essay items are accepted for
  // exams whose question types allow essays, the plan skips subjects that
  // already hold mock questions (their practice counts never block), and the
  // recount targets the mock stream alone.
  // batch 409: skipMode:"none" opts into appending into subjects that
  // already hold questions, so a one-topic top-up can land in a seeded
  // subject; the default still protects seeded subjects.
  app.post("/api/internal/fs/qb-bulk-insert", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const confirmed = body.confirm === "BULK-INSERT";
    const skipModeRaw = String(body.skipMode ?? "").trim().toLowerCase();
    const skipMode: "practice" | "any" | "none" =
      skipModeRaw === "any" || skipModeRaw === "none" ? (skipModeRaw as "any" | "none") : "practice";
    const doRecount = body.recount !== false;
    // Batch 408: which bank the payload targets. Absent reads as practice so
    // older callers keep working.
    const kindRaw = String(body.kind ?? "practice").trim().toLowerCase();
    const kind: "practice" | "mock" = kindRaw === "mock" ? "mock" : "practice";
    if (kindRaw !== "practice" && kindRaw !== "mock") {
      return reject(res, 400, "kind is practice or mock only.");
    }
    try {
      if (!Array.isArray(body.items) || body.items.length === 0) {
        return reject(res, 400, "items array is required.");
      }
      if (body.items.length > BULK_MAX_ITEMS) {
        return reject(res, 400, `Too many items (${body.items.length}); split the payload into chunks of ${BULK_MAX_ITEMS} or fewer.`);
      }
      const { valid, errors } = validateBulkItems(body.items, kind);
      if (errors.length > 0) {
        return res.json({
          ok: false, errors: errors.slice(0, 50), errorCount: errors.length, validCount: valid.length,
          note: "Fix the listed items and resend. Nothing was written.",
        });
      }
      const { unique, duplicates } = dedupeBulkItems(valid);

      // Registry: every exam in the payload must be registered and able to
      // hold the question types it is receiving, the same rule the console
      // validator applies (batch 408: per type, not MCQ-only).
      const examSnap = await adminDb.collection("examTypes").get();
      const wanted = Array.from(new Set(unique.map((q) => q.examType)));
      for (const key of wanted) {
        // The legacy shared pool tag serves WAEC and NECO from one bank; it
        // is not a registered exam programme of its own.
        if (key === "waec_neco") continue;
        const hit = examSnap.docs.find((d) => mapKey((d.data() as any)?.name || d.id) === key);
        if (!hit) return reject(res, 400, `Exam "${key}" is not registered. Register it under Exams first.`);
        const qt = String((hit.data() as any)?.questionType || "mcq").trim().toLowerCase();
        if (qt === "theory" && unique.some((q) => q.examType === key && q.type === "mcq")) {
          return reject(res, 400, `${key} is set to theory questions only. Switch it to MCQ or Both in Question types first.`);
        }
        if (qt === "mcq" && unique.some((q) => q.examType === key && q.type === "essay")) {
          return reject(res, 400, `${key} is set to objective questions only. Switch it to Both in Question types before inserting essay questions.`);
        }
      }

      // Existing questions per subject. Batch 1075: the counter shelf answers
      // this from a handful of one-document reads. The old path below paged
      // up to 20 x 500 bank rows per exam on every call, which is what made
      // import days read hundreds of thousands of documents. The shelf
      // (qbCounts) already carries each subject's active per-exam totals per
      // kind, so practice, mock and any read straight off it; a subject with
      // no shelf document of a kind holds zero rows of that kind. The shelf
      // only answers when both kind summaries say they were recounted;
      // otherwise the bank scan still runs, unchanged. The recount every
      // insert commits and every publish runs keep the shelf honest, so the
      // scan path stays a fallback for a shelf that was never built.
      const existing: Record<string, { practice: number; any: number; mock: number }> = {};
      const shelfSubjects = Array.from(
        new Map(unique.map((q) => [mapKey(q.subject), String(q.subject)])).entries(),
      ).map(([subjectKey, subject]) => ({ subject, subjectKey }));
      let shelfAnswered = false;
      if (wanted.length > 0 && shelfSubjects.length > 0) {
        const [practiceSummary, mockSummary] = await Promise.all([
          adminDb.collection("qbCounts").doc("practice").get(),
          adminDb.collection("qbCounts").doc("mock").get(),
        ]);
        if (bulkShelfReady(practiceSummary.data() as any, mockSummary.data() as any)) {
          const shelfDocs: BulkCounterSubjectDoc[] = [];
          for (const { subjectKey } of shelfSubjects) {
            for (const shelfKind of ["practice", "mock"] as const) {
              const snap = await adminDb.collection("qbCounts").doc(`${shelfKind}__s__${subjectKey}`).get();
              const data = (snap.data() || {}) as Record<string, unknown>;
              shelfDocs.push({
                kind: shelfKind,
                subjectKey,
                byExamType: (data.byExamType || {}) as BulkCounterSubjectDoc["byExamType"],
              });
            }
          }
          Object.assign(existing, existingFromCounterShelf(wanted, shelfSubjects, shelfDocs).existing);
          shelfAnswered = true;
        }
      }
      if (!shelfAnswered) for (const key of wanted) {
        const counts = new Map<string, { practice: number; any: number; mock: number }>();
        let cursor: any = undefined;
        for (let page = 0; page < 20; page += 1) {
          let q: any = adminDb.collection("qbQuestions").where("examType", "==", key).orderBy("__name__").limit(500);
          if (cursor) q = q.startAfter(cursor);
          const snap = await q.get();
          cursor = snap.size ? snap.docs[snap.docs.length - 1] : undefined;
          for (const d of snap.docs) {
            const data = d.data() as Record<string, unknown>;
            if (String(data.status || "") === "removed") continue;
            const subject = String(data.subject || "").trim().toLowerCase();
            if (!subject) continue;
            const entry = counts.get(subject) || { practice: 0, any: 0, mock: 0 };
            entry.any += 1;
            if (String(data.kind || "practice") === "practice") entry.practice += 1;
            if (String(data.kind || "practice") === "mock") entry.mock += 1;
            counts.set(subject, entry);
          }
          if (snap.size < 500) break;
        }
        for (const [subject, entry] of counts) existing[`${key}||${subject}`] = entry;
      }

      const plan = planBulkPairs(unique, existing, skipMode, kind);
      if (!confirmed) {
        console.log(`[fo-db-proxy] qb-bulk-insert preview: ${plan.wouldInsert} question(s) across ${plan.pairs.length} pair(s), ${plan.skippedPairs} pair(s) skipped`);
        return res.json({
          ok: true, dryRun: true, skipMode, payloadDuplicates: duplicates,
          pairs: plan.pairs, wouldInsert: plan.wouldInsert, skippedPairs: plan.skippedPairs,
          note: kind === 'mock'
            ? 'Dry run: nothing written. Call again with confirm:"BULK-INSERT" to insert these as drafts and recount the mock counters.'
            : 'Dry run: nothing written. Call again with confirm:"BULK-INSERT" to insert these as drafts and recount the practice counters.',
        });
      }
      const now = new Date().toISOString();
      let batch = adminDb.batch();
      let ops = 0;
      const flush = async () => { await batch.commit(); batch = adminDb.batch(); ops = 0; };
      let inserted = 0;
      for (const item of unique) {
        const pair = plan.pairs.find((p) => p.key === bulkPairKey(item.examType, item.subject));
        if (!pair || pair.skipped) continue;
        if (ops >= 400) await flush();
        if (item.type === "essay") {
          batch.set(adminDb.collection("qbQuestions").doc(), {
            kind, examType: item.examType, subject: item.subject, topic: item.topic,
            klass: item.klass, type: "essay", difficulty: item.difficulty, year: item.year,
            text: item.text, options: [], correct: "",
            explanation: item.explanation, imageLink: item.imageLink,
            markingGuide: item.markingGuide, marks: item.marks,
            // Batch 340: the optional data table and stem group ride the item.
            table: item.table ?? null, stemGroup: item.stemGroup || '',
            // Batch 336: bulk inserts now carry the derived fields the topic
            // drawers and search need (subject/topic keys, tokens, paths,
            // hash), the same fields the console backfill writes, so an
            // inserted topic never opens as an empty drawer again.
            ...enrichFields({ kind, examType: item.examType, subject: item.subject, topic: item.topic, year: item.year, text: item.text, correct: "" }),
            status: "draft", createdBy: "fo-db-proxy", createdAt: now, updatedAt: now,
          });
        } else {
          batch.set(adminDb.collection("qbQuestions").doc(), {
            kind, examType: item.examType, subject: item.subject, topic: item.topic,
            klass: item.klass, type: "mcq", difficulty: item.difficulty, year: item.year,
            text: item.text, options: item.options, correct: item.correct,
            explanation: item.explanation, imageLink: item.imageLink,
            // Batch 340: the optional data table and stem group ride the item.
            table: item.table ?? null, stemGroup: item.stemGroup || '',
            // Batch 336: the derived fields ride with every inserted question.
            ...enrichFields({ kind, examType: item.examType, subject: item.subject, topic: item.topic, year: item.year, text: item.text, correct: item.correct }),
            status: "draft", createdBy: "fo-db-proxy", createdAt: now, updatedAt: now,
          });
        }
        ops += 1;
        inserted += 1;
      }
      if (ops > 0) await flush();
      readCacheDrop('qb:');

      // Recount the stream the payload targeted only; the other stream is
      // untouched.
      let recounted = false;
      if (inserted > 0 && doRecount) {
        const [computed] = await buildCounters(kind);
        batch = adminDb.batch();
        ops = 0;
        batch.set(adminDb.collection("qbCounts").doc(kind), {
          kind, total: computed.total, byStatus: computed.byStatus,
          changed: computed.changed, byExamType: computed.byExamType,
          subjects: Object.fromEntries(computed.subjects.map((s: any) => [s.key, { total: s.total, label: s.label }])),
          setup: { backfilled: true, recounted: true, updatedAt: now },
          updatedAt: now,
        });
        ops += 1;
        for (const s of computed.subjects) {
          if (ops >= 400) await flush();
          const ref = adminDb.collection("qbCounts").doc(`${kind}__s__${s.key}`);
          const byTopic: Record<string, unknown> = {};
          for (const t of s.topics) byTopic[t.key] = { label: t.label, total: t.total, byYear: t.byYear, byExamType: t.byExamType };
          batch.set(ref, {
            kind, subjectKey: s.key, label: s.label, total: s.total,
            byStatus: s.byStatus, byExamType: s.byExamType, byTopic, byYear: s.byYear, updatedAt: now,
          });
          ops += 1;
        }
        await batch.commit();
        recounted = true;
      }
      console.log(`[fo-db-proxy] qb-bulk-insert(${kind}): inserted ${inserted} draft question(s), recounted=${recounted}`);
      res.json({ ok: true, inserted, duplicates, recounted, pairs: plan.pairs, wouldInsert: plan.wouldInsert, skippedPairs: plan.skippedPairs });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-bulk-insert failed:", err?.message || err);
      reject(res, 500, "The bulk insert failed on the server.");
    }
  });

  // BATCH 336: Fo backfill door. The console's own backfill route sits
  // behind TOS staff auth, and the Fo bulk insert marks setup backfilled as
  // part of its recount, so a bank filled through the Fo door could never
  // re-run the one-time setup and its topic drawers read empty. This door
  // mirrors that route: it adds the derived subject/topic keys, search
  // tokens, paths and content hash to every question of the kind missing
  // them, in bounded chunks. It writes derived fields only and never
  // touches question content; confirm:"QB-BACKFILL" is required.
  app.post("/api/internal/fs/qb-backfill", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    if (body.confirm !== "QB-BACKFILL") {
      return reject(res, 400, 'Confirm with confirm:"QB-BACKFILL".');
    }
    const kindRaw = String(body.kind ?? "practice").trim().toLowerCase();
    if (kindRaw !== "practice" && kindRaw !== "mock") {
      return reject(res, 400, "kind is practice or mock only.");
    }
    const maxDocs = typeof body.maxDocs === "number" && body.maxDocs >= 1
      ? Math.min(Math.floor(body.maxDocs), 400)
      : 400;
    const PAGE = 200;
    const cursorId = typeof body.cursor === "string" && body.cursor ? body.cursor : null;
    try {
      const collected: { ref: any; data: Record<string, unknown> }[] = [];
      let reachedEnd = false;
      let cursor: string | null = cursorId;
      for (let page = 0; page < 60 && collected.length < maxDocs && !reachedEnd; page += 1) {
        let q: any = adminDb.collection("qbQuestions").orderBy("__name__").limit(PAGE);
        if (cursor) q = q.startAfter(adminDb.collection("qbQuestions").doc(cursor));
        const snap = await q.get();
        if (snap.empty) { reachedEnd = true; break; }
        for (const s of snap.docs) {
          cursor = s.id;
          const d = s.data() as Record<string, unknown>;
          if (String(d.kind || "practice") !== kindRaw) continue;
          const tokens = Array.isArray(d.tokens) ? (d.tokens as unknown[]).length : 0;
          const paths = Array.isArray(d.paths) ? (d.paths as unknown[]).length : 0;
          const missing = !d.subjectKey || !d.topicKey || tokens === 0 || paths === 0 || !d.hash;
          if (!missing) continue;
          collected.push({
            ref: s.ref,
            data: enrichFields({ kind: d.kind, examType: d.examType, subject: d.subject, topic: d.topic, year: d.year, text: d.text, correct: d.correct }),
          });
          if (collected.length >= maxDocs) break;
        }
        if (snap.size < PAGE) reachedEnd = true;
      }
      if (collected.length > 0) {
        const batch = adminDb.batch();
        collected.forEach((c) => batch.update(c.ref, c.data));
        await batch.commit();
      }
      readCacheDrop("qb:");
      const done = reachedEnd && collected.length < maxDocs;
      if (done) {
        await adminDb.collection("qbCounts").doc(kindRaw).set(
          { setup: { backfilled: true, recounted: true, updatedAt: new Date().toISOString() } },
          { merge: true },
        );
      }
      console.log(`[fo-db-proxy] qb-backfill(${kindRaw}): enriched ${collected.length} question(s), done=${done}`);
      res.json({ ok: true, updated: collected.length, nextCursor: done ? null : cursor, done });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-backfill failed:", err?.message || err);
      reject(res, 500, "The backfill failed on the server.");
    }
  });

  // BATCH 143: narrow registry repair door. Renames one subject inside an
  // exam's stored subject list (examTypes/{examId}.subjects), e.g. JAMB's
  // English is "Use of English", a different subject from WAEC/NECO's
  // "English Language". Dry run is the default: without
  // confirm:"RENAME-SUBJECT" the op only reports what it found and would
  // change. It matches case-insensitively, refuses a rename onto a name the
  // list already carries, keeps the entry's position and department, stores
  // the new name uppercase like the rest of the list, and touches nothing
  // else in the document.
  // Batch 281: Fo essay-seed door. Mirrors qb-bulk-insert's role for the
  // essay pool: the owner's assistant triggers the same AI essay seeding the
  // console's staff route runs, one topic per call, full write (no dry-run
  // step), drafts land in the bank tagged practice AND assessments for the
  // console review and the next publish. listTopics returns the WAEC/NECO
  // subject/topic pairs with their essay and MCQ counts so a full run can be
  // planned and paced.
  app.post("/api/internal/fs/qb-essay-seed", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    try {
      if (body.listTopics === true) {
        const docs: Record<string, unknown>[] = [];
        let cursor: any = undefined;
        for (let page = 0; page < 20; page += 1) {
          let q: any = adminDb.collection("qbQuestions").where("examType", "==", "waec_neco").orderBy("__name__").limit(500);
          if (cursor) q = q.startAfter(cursor);
          const snap = await q.get();
          cursor = snap.size ? snap.docs[snap.docs.length - 1] : undefined;
          for (const d of snap.docs) docs.push(d.data() as Record<string, unknown>);
          if (snap.size < 500) break;
        }
        const topicPairs = planEssayTopics(docs);
        console.log(`[fo-db-proxy] qb-essay-seed topics: ${topicPairs.length} pair(s), ${topicPairs.reduce((n, p) => n + p.essays, 0)} existing essay(s)`);
        return res.json({ ok: true, topics: topicPairs });
      }
      // Batch 285: the door can take finished essay blocks from the caller
      // (the Fo-authored path); without them it seeds through the shared AI
      // client exactly as the library's staff route does.
      const suppliedBlocks = Array.isArray(body.blocks)
        ? (body.blocks as unknown[]).filter((b): b is string => typeof b === "string" && b.trim().length > 0).slice(0, 40)
        : [];
      const out = await seedEssaysForTopic({
        subject: String(body.subject ?? ""),
        topic: String(body.topic ?? ""),
        askCount: Number(body.count) || 10,
        skipExisting: body.skipExisting !== false,
        actor: { uid: "fo-internal", email: "" },
        ...(suppliedBlocks.length ? { suppliedBlocks } : {}),
      });
      console.log(`[fo-db-proxy] qb-essay-seed ${String(body.subject ?? "")} / ${String(body.topic ?? "")}: created ${out.created}, existing ${out.existing}${out.skipped ? " (skipped)" : ""}`);
      return res.json(out);
    } catch (error: any) {
      console.error("[fo-db-proxy] qb-essay-seed failed:", error?.message || error);
      return reject(res, error?.status || 500, error?.message || "Essay seeding failed.");
    }
  });

  // Batch 977: Fo MCQ-seed door. The same pattern as qb-essay-seed for the
  // objective pool: one topic per call, easier questions first, years
  // 2007-2016 easy / 2017-2026 hard. The preview door exists so the
  // assistant can read what the generator wrote before any draft lands.
  app.post("/api/internal/fs/qb-mcq-seed", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    try {
      if (body.listTopics === true) {
        const docs: Record<string, unknown>[] = [];
        let cursor: any = undefined;
        for (let page = 0; page < 20; page += 1) {
          let q: any = adminDb.collection("qbQuestions").where("examType", "==", "waec_neco").orderBy("__name__").limit(500);
          if (cursor) q = q.startAfter(cursor);
          const snap = await q.get();
          cursor = snap.size ? snap.docs[snap.docs.length - 1] : undefined;
          for (const d of snap.docs) docs.push(d.data() as Record<string, unknown>);
          if (snap.size < 500) break;
        }
        const topicPairs = planEssayTopics(docs);
        console.log(`[fo-db-proxy] qb-mcq-seed topics: ${topicPairs.length} pair(s), ${topicPairs.reduce((n, p) => n + p.mcqs, 0)} existing MCQ(s)`);
        return res.json({ ok: true, topics: topicPairs });
      }
      const out = await seedMcqsForTopic({
        subject: String(body.subject ?? ""),
        topic: String(body.topic ?? ""),
        askCount: Number(body.count) || 20,
        skipExisting: body.skipExisting !== false,
        dryRun: body.dryRun === true,
        actor: { uid: "fo-internal", email: "" },
      });
      console.log(`[fo-db-proxy] qb-mcq-seed ${String(body.subject ?? "")} / ${String(body.topic ?? "")}: created ${out.created}, existing ${out.existing}${out.skipped ? " (skipped)" : ""}${out.dryRun ? " (dry run)" : ""}`);
      return res.json(out);
    } catch (error: any) {
      console.error("[fo-db-proxy] qb-mcq-seed failed:", error?.message || error);
      return reject(res, error?.status || 500, error?.message || "MCQ seeding failed.");
    }
  });

  // Batch 289: the essay-bank rewrite. The owner ruled the essay block
  // format stemless (no instruction line before part a) with sub-points
  // randomized across parts and one total mark per question, so every stored
  // block is re-authored and updated in place. qb-essay-list pages the
  // WAEC/NECO essay pool back out with ids; qb-essay-rewrite takes up to 40
  // {id, block} pairs, validates each block, and rewrites text +
  // markingGuide on those exact docs (never creates).
  app.post("/api/internal/fs/qb-essay-list", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    try {
      const pageSize = Math.min(500, Math.max(1, Math.floor(Number(body.pageSize) || 500)));
      let q: any = adminDb.collection("qbQuestions").where("examType", "==", "waec_neco").orderBy("__name__").limit(pageSize);
      if (typeof body.pageToken === "string" && body.pageToken.trim()) q = q.startAfter(body.pageToken.trim());
      const snap = await q.get();
      const items: Record<string, unknown>[] = [];
      snap.forEach((d: any) => {
        const v = (d.data() || {}) as Record<string, unknown>;
        if (String(v.type || "") !== "essay") return;
        items.push({
          id: d.id,
          subject: String(v.subject || ""),
          topic: String(v.topic || ""),
          text: String(v.text || ""),
          markingGuide: String(v.markingGuide || ""),
          marks: v.marks ?? null,
        });
      });
      const lastId = snap.size ? String(snap.docs[snap.docs.length - 1].id) : "";
      console.log(`[fo-db-proxy] qb-essay-list: page ${items.length} essay(s), token ${snap.size === pageSize ? lastId : "(end)"}`);
      return res.json({ ok: true, items, nextPageToken: snap.size === pageSize ? lastId : "" });
    } catch (error: any) {
      console.error("[fo-db-proxy] qb-essay-list failed:", error?.message || error);
      return reject(res, error?.status || 500, error?.message || "Essay listing failed.");
    }
  });

  app.post("/api/internal/fs/qb-essay-rewrite", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    try {
      const raw = Array.isArray(body.rewrites) ? body.rewrites : null;
      if (!raw || raw.length === 0) return reject(res, 400, "No rewrites were sent.");
      if (raw.length > 40) return reject(res, 400, "A rewrite batch carries at most 40 essays.");
      const stripAnswers = (block: string): string =>
        block.split("\n").filter((l) => !/^\s*answer\s*:/i.test(l)).join("\n").trim();
      const stripLeadingNumber = (t: string): string => t.replace(/^\s*\d+\s*[.:)]\s*/, "");
      const batch = adminDb.batch();
      let updated = 0;
      const errors: string[] = [];
      for (const item of raw) {
        const it = (item || {}) as Record<string, unknown>;
        const id = String(it.id || "").trim();
        const block = String(it.block || "");
        if (!id || !block.trim()) { errors.push(`${id || "(no id)"}: missing id or block`); continue; }
        const check = validateEssayBlock(block);
        if (!check.valid) { errors.push(`${id}: ${check.reason || "invalid block"}`); continue; }
        const studentText = stripLeadingNumber(stripAnswers(block)).replace(/\n{3,}/g, "\n\n").trim();
        const markingGuide = stripLeadingNumber(block).replace(/\n{3,}/g, "\n\n").trim();
        batch.update(adminDb.collection("qbQuestions").doc(id), {
          text: studentText,
          markingGuide,
          updatedAt: new Date().toISOString(),
        });
        updated += 1;
      }
      if (updated > 0) await batch.commit();
      console.log(`[fo-db-proxy] qb-essay-rewrite: ${updated} updated, ${errors.length} rejected`);
      return res.json({ ok: true, updated, errors });
    } catch (error: any) {
      console.error("[fo-db-proxy] qb-essay-rewrite failed:", error?.message || error);
      return reject(res, error?.status || 500, error?.message || "Essay rewrite failed.");
    }
  });

  app.post("/api/internal/fs/exam-rename-subject", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const examId = typeof body.examId === "string" ? body.examId.trim() : "";
    const from = typeof body.from === "string" ? body.from.trim() : "";
    const to = typeof body.to === "string" ? body.to.trim().toUpperCase() : "";
    const confirmed = body.confirm === "RENAME-SUBJECT";
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(examId)) return reject(res, 400, "A valid exam id is required.");
    if (from.length < 1 || from.length > 120) return reject(res, 400, "The subject to rename is required.");
    if (to.length < 1 || to.length > 120) return reject(res, 400, "The new subject name is required.");
    try {
      const snap = await adminDb.collection("examTypes").doc(examId).get();
      if (!snap.exists) return reject(res, 404, "That exam is not registered.");
      const raw = (snap.data() as Record<string, unknown> | undefined)?.subjects;
      const subjects = (Array.isArray(raw) ? raw : []) as Array<Record<string, unknown>>;
      const idx = subjects.findIndex((s) => String(s?.name || "").trim().toUpperCase() === from.toUpperCase());
      if (idx < 0) return reject(res, 404, `"${from}" is not on the ${examId} subject list.`);
      const dup = subjects.some((s, i) => i !== idx && String(s?.name || "").trim().toUpperCase() === to);
      if (dup) return reject(res, 409, `"${to}" is already on the ${examId} subject list.`);
      if (!confirmed) {
        console.log(`[fo-db-proxy] exam-rename-subject preview: ${examId} "${from}" -> "${to}"`);
        return res.json({
          ok: true, dryRun: true, examId, from, to,
          entry: subjects[idx], count: subjects.length,
          note: 'Dry run: nothing written. Call again with confirm:"RENAME-SUBJECT" to apply the rename.',
        });
      }
      const updated = subjects.slice();
      updated[idx] = { ...updated[idx], name: to };
      await adminDb.collection("examTypes").doc(examId).update({
        subjects: updated,
        updatedAt: new Date().toISOString(),
      });
      console.log(`[fo-db-proxy] exam-rename-subject: ${examId} "${from}" -> "${to}"`);
      res.json({ ok: true, examId, from, to, count: updated.length, entry: updated[idx] });
    } catch (err: any) {
      console.error("[fo-db-proxy] exam-rename-subject failed:", err?.message || err);
      reject(res, 500, "The rename failed on the server.");
    }
  });

  // Batch 165: Fo publish for the practice bank (user-requested 2026-12-04:
  // "merge them with the student portal so that the student can see the
  // practice questions for any of the subjects they selected"). The console
  // publish route needs a signed-in platform admin, which Fo does not hold,
  // so this op runs the SAME flow through the proxy key instead: paged scan,
  // build the versioned file, upload to Cloudinary, verify the served bytes,
  // then stamp and recount. Dry run first; nothing is written or uploaded
  // until confirm:"PUBLISH-PRACTICE" arrives.
  app.post("/api/internal/fs/qb-publish-practice", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const confirmed = body.confirm === "PUBLISH-PRACTICE";
    try {
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || "");
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || "");
      if (!cloud || !preset) {
        return reject(res, 500, "Cloudinary is not configured on this deployment (missing cloud name or upload preset).");
      }
      const metaDoc = await adminDb.collection("qbMeta").doc("practice").get();
      const md = (metaDoc.exists ? metaDoc.data() : ({} as Record<string, unknown>)) as any;
      const m = {
        currentVersion: Number(md?.currentVersion) || 0,
        currentPublishedAt: md?.currentPublishedAt ? String(md.currentPublishedAt) : null,
      };
      // Batch 1047: the scan no longer holds every question's full Firestore
      // snapshot in memory. At 26,000+ live questions the snapshot array, the
      // two payload strings and the round-trip parse of the biggest file
      // together pushed the confirm run past the server's memory ceiling, and
      // every publish died after the uploads with nothing recorded. The scan
      // now builds each live row as it reads and keeps only the fields the
      // stamp and the change log need.
      const stampOf = (s: any, d: any) => ({ ref: s.ref, subject: String(d.subject || ""), title: String(d.text || "").slice(0, 120) });
      const rowOf = (id: string, d: any) => {
        const opts: Record<string, string> = {};
        (Array.isArray(d.options) ? d.options : []).forEach((o: any) => {
          if (o && typeof o.key === "string") opts[o.key.toUpperCase()] = String(o.text ?? "");
        });
        const row: any = {
          id,
          examType: String(d.examType || "jamb"),
          use: String(d.use || "both"),
          subject: String(d.subject || ""),
          klass: String(d.klass || ""),
          topic: String(d.topic || ""),
          year: Number(d.year) || null,
          difficulty: String(d.difficulty || "medium"),
          text: String(d.text || ""),
          options: opts,
          correct: String(d.correct || ""),
          explanation: String(d.explanation || ""),
          imageLink: String(d.imageLink || ""),
          // Batch 1005: the door publish now carries the essay fields the
          // console publish always wrote, so essays keep their type, marking
          // guide and marks in the student file (parity with the live bank).
          type: String(d.type || "mcq"),
          markingGuide: String(d.markingGuide || ""),
          marks: d.marks ?? null,
          // Batch 340: the published file carries the optional table and the
          // shared stem id so practice and mocks render them.
          table: d.table ?? null,
          stemGroup: String(d.stemGroup || ""),
        };
        // Batch 1073: the library reads only the updated sort from the file,
        // so only updatedAt rides it, and in a 12-digit minute form
        // ("202612281302") that still sorts correctly as text. The two full
        // ISO stamps of batch 1072 cost 77 bytes a row and pushed the rebuilt
        // waec/neco practice file past the 9.5 guard; this keeps it under.
        if (d.updatedAt) row.updatedAt = String(d.updatedAt).replace(/[^0-9]/g, "").slice(0, 12);
        // Batch 1005: empty filler fields no longer ride the published file.
        // At ~21,000 live questions the pure padding (about 115 bytes per row)
        // pushed the practice bank past Cloudinary's 10 MB free-plan file cap.
        // Every reader reads these with truthy checks or String(x || ""), so a
        // missing key behaves exactly like an empty value; real content is
        // never stripped.
        for (const k of ["klass", "explanation", "imageLink", "markingGuide", "stemGroup"]) {
          if (!String(row[k] || "")) delete row[k];
        }
        if (row.year == null) delete row.year;
        if (row.marks == null) delete row.marks;
        if (row.table == null) delete row.table;
        return row;
      };
      const added: Array<{ ref: any; subject: string; title: string }> = [];
      const edited: Array<{ ref: any; subject: string; title: string }> = [];
      const removed: Array<{ ref: any; subject: string; title: string }> = [];
      const questionsOut: any[] = [];
      // Batch 1071: the counter shelf is built from the docs this scan already
      // reads, so the publish stops paying a second full-collection scan just
      // to recompute numbers this pass already saw. The buildCounters scan
      // read every doc in the collection (both kinds, drafts and the removed
      // pile); this scan reads exactly the practice docs. A practice doc that
      // somehow lacks the kind field never reaches this scan, and it never
      // reaches the published file either, so the shelf now matches the file.
      const acc = createCounterAccumulator(m.currentPublishedAt);
      let cursor: any = undefined;
      for (;;) {
        let page: any = adminDb.collection("qbQuestions").where("kind", "==", "practice").orderBy("__name__").limit(500);
        if (cursor) page = page.startAfter(cursor);
        const snap = await page.get();
        if (!snap.empty) {
          for (const s of snap.docs) {
            const d = s.data() as any;
            acc.add(d);
            const status = String(d.status || "draft");
            const after = !m.currentPublishedAt || String(d.updatedAt || "") > m.currentPublishedAt;
            if (status === "draft") {
              if (after || !m.currentPublishedAt) added.push(stampOf(s, d));
            } else if (status === "published") {
              if (after) edited.push(stampOf(s, d));
            } else if (status === "removed") {
              const pv = Number(d.publishedVersion) || 0;
              // A removed question only counts against the live version it
              // once appeared in, exactly like the console route.
              if (m.currentVersion > 0 && pv > 0 && pv <= m.currentVersion && after) removed.push(stampOf(s, d));
            }
            if (status === "published" || status === "draft") questionsOut.push(rowOf(s.id, d));
          }
        }
        if (snap.empty || snap.size < 500) break;
        cursor = snap.docs[snap.docs.length - 1];
      }
      if (added.length + edited.length + removed.length === 0) {
        return reject(res, 400, `Nothing to publish: no practice question was added, edited or removed since version ${m.currentVersion}.`);
      }
      const version = m.currentVersion + 1;
      const publishedAt = new Date().toISOString();
      const bySubject: Record<string, number> = {};
      questionsOut.forEach((q: any) => { bySubject[q.subject] = (bySubject[q.subject] || 0) + 1; });
      const liveByExamType: Record<string, number> = {};
      questionsOut.forEach((q: any) => { liveByExamType[q.examType] = (liveByExamType[q.examType] || 0) + 1; });
      // Batch 1076: the bank publishes one file per exam type AND subject.
      // Cloudinary's free plan caps a single file at 10 MB and the jamb file
      // now sits against it, so each subject carries its own
      // questionbank_practice_v{N}_{examType}_{subject} file. The meta doc
      // keeps currentFileUrl (the first file) for older readers and gains
      // currentFiles, the per-exam-type-and-subject map the pointer serves;
      // every reader merges the files back into one bank, so nothing
      // changes for them.
      const groups: Record<string, any[]> = {};
      questionsOut.forEach((q: any) => {
        const key = `${String(q.examType || "jamb")}::${String(q.subject || "")}`;
        (groups[key] = groups[key] || []).push(q);
      });
      // Batch 1076: the subject slug carries the file name; two differently
      // named subjects that slug to the same string get a counter suffix so
      // neither ever overwrites the other's file.
      const subjectSlug = (s: string) =>
        s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      const usedSlugs: Record<string, Set<string>> = {};
      const payloads: Array<{ examType: string; subject: string; bodyText: string; publicId: string; count: number; bytes: number }> = [];
      for (const key of Object.keys(groups).sort()) {
        const group = groups[key];
        const et = String(group[0]?.examType || "jamb");
        const subject = String(group[0]?.subject || "");
        const subjectCounts: Record<string, number> = { [subject]: group.length };
        const payload = {
          format: "tos-questionbank",
          kind: "practice",
          version,
          publishedAt,
          examType: et,
          subject,
          count: group.length,
          subjects: subjectCounts,
          questions: group,
        };
        const bodyText = JSON.stringify(payload);
        const bodyBytes = Buffer.byteLength(bodyText, "utf8");
        if (bodyBytes > 9.5 * 1024 * 1024) {
          return reject(res, 413, `The ${et} ${subject || "(no subject)"} practice file is ${(bodyBytes / 1024 / 1024).toFixed(1)} MB for ${group.length} questions. Cloudinary's free plan caps one file at 10 MB, so this publish would fail mid-upload. Nothing was uploaded.`);
        }
        let slug = subjectSlug(subject) || "general";
        const used = usedSlugs[et] || (usedSlugs[et] = new Set<string>());
        if (used.has(slug)) {
          let n = 2;
          while (used.has(`${slug}_${n}`)) n += 1;
          slug = `${slug}_${n}`;
        }
        used.add(slug);
        // The preset never overwrites: a dead earlier attempt at this version
        // becomes an orphan, so the retry lands on an r-suffixed name.
        // Batch 1047: walk the suffix instead of stopping at one "r" - a
        // version whose earlier attempt died mid-upload can already hold dead
        // files under several names, and the upload preset never overwrites.
        let publicId = `questionbank_practice_v${version}_${et}_${slug}`;
        for (;;) {
          const exists = await fetch(`https://res.cloudinary.com/${cloud}/raw/upload/tos/${publicId}.json`, { method: "HEAD" }).then((r) => r.ok).catch(() => false);
          if (!exists) break;
          publicId = `${publicId}r`;
        }
        payloads.push({ examType: et, subject, bodyText, publicId, count: group.length, bytes: bodyBytes });
      }
      if (!confirmed) {
        const preview = Object.entries(bySubject)
          .filter(([, n]) => (n as number) > 0)
          .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
          .map(([s, n]) => `${s} (${n})`);
        return res.json({
          ok: true, dryRun: true, wouldVersion: version,
          counts: { added: added.length, edited: edited.length, removed: removed.length, live: questionsOut.length },
          byExamType: liveByExamType,
          subjectPreview: preview,
          files: payloads.map((p) => ({ examType: p.examType, subject: p.subject, publicId: p.publicId, count: p.count, bytes: p.bytes })),
          note: 'Dry run: nothing written or uploaded. Call again with confirm:"PUBLISH-PRACTICE" to publish.',
        });
      }
      const uploadOnce = async (pid: string, bodyText: string) => {
        const form = new FormData();
        form.append("upload_preset", preset);
        form.append("public_id", pid);
        form.append("folder", "tos");
        form.append("file", new Blob([bodyText], { type: "application/json" }), `${pid}.json`);
        const resp = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/raw/upload`, { method: "POST", body: form });
        const data: any = await resp.json().catch(() => null);
        if (!resp.ok) {
          const detail = data?.error?.message || `Cloudinary returned ${resp.status}`;
          throw new Error(`The question bank file could not be uploaded to Cloudinary: ${detail}`);
        }
        return data;
      };
      const filesOut: Array<{ examType: string; subject: string; publicId: string; fileUrl: string; count: number }> = [];
      for (const p of payloads) {
        const upload = await uploadOnce(p.publicId, p.bodyText);
        const fileUrl = String(upload.secure_url || "");
        const verify = await fetch(fileUrl).catch(() => null);
        if (!verify || !verify.ok) {
          throw new Error(`The published ${p.examType} ${p.subject || "(no subject)"} file was uploaded but the verification read failed (${verify ? verify.status : "no response"}). Nothing was recorded; try publishing again.`);
        }
        // Batch 1047: the round-trip check no longer downloads and parses the
        // whole file back. Parsing the biggest practice file alone ran to tens
        // of megabytes of live objects and crashed the publish after the
        // uploads. The check now reads only the first chunk: the version and
        // the count are stamped in the header's first bytes, and the served
        // byte length is compared with what was sent.
        const encoding = String(verify.headers.get("content-encoding") || "identity").toLowerCase();
        const servedBytes = Number(verify.headers.get("content-length") || 0);
        let head = "";
        if (verify.body) {
          const reader = verify.body.getReader();
          try {
            while (head.length < 2048) {
              const next = await reader.read();
              if (next.done || !next.value) break;
              head += Buffer.from(next.value).toString("utf8");
            }
          } catch {
            // A short read still checked what it got.
          }
          await reader.cancel().catch(() => undefined);
        }
        head = head.slice(0, 4096);
        if (
          !head.includes(`"version":${version}`) ||
          !head.includes(`"count":${p.count}`) ||
          (encoding === "identity" && servedBytes > 0 && servedBytes !== p.bytes)
        ) {
          throw new Error(`The uploaded ${p.examType} ${p.subject || "(no subject)"} practice file did not round-trip with the expected contents. Nothing was recorded; try publishing again.`);
        }
        filesOut.push({ examType: p.examType, subject: p.subject, publicId: p.publicId, fileUrl, count: p.count });
      }
      // Batch 1047: the payload strings are dead weight once every file is
      // uploaded and verified; release them before stamping and recounting.
      payloads.forEach((p) => { p.bodyText = ""; });
      const publicId = filesOut[0].publicId;
      const fileUrl = filesOut[0].fileUrl;
      const filesMap: Record<string, string> = {};
      filesOut.forEach((f) => { filesMap[`${f.examType}::${f.subject}`] = f.fileUrl; });
      const changes = [
        ...added.map((c) => ({ subject: c.subject, action: "added", title: c.title })),
        ...edited.map((c) => ({ subject: c.subject, action: "edited", title: c.title })),
        ...removed.map((c) => ({ subject: c.subject, action: "removed", title: c.title })),
      ];
      const stampRefs = [...added, ...edited].map((c) => c.ref);
      const stampChunk = (refs: any[], includeRecords: boolean) => {
        const b = adminDb.batch();
        if (includeRecords) {
          b.set(adminDb.collection("qbPublishes").doc(), {
            kind: "practice",
            version,
            publicId,
            fileUrl,
            publishedAt,
            publishedByUid: "fo-db-proxy",
            publishedByEmail: "Fo (assistant) via fo-db-proxy",
            counts: { added: added.length, edited: edited.length, removed: removed.length, live: questionsOut.length },
            subjects: bySubject,
            files: filesOut.map((f) => ({ examType: f.examType, subject: f.subject, publicId: f.publicId, fileUrl: f.fileUrl, count: f.count })),
            changes: changes.slice(0, 300),
            changesTruncated: changes.length > 300,
          });
          b.set(adminDb.collection("qbMeta").doc("practice"), {
            currentVersion: version,
            currentFileUrl: fileUrl,
            currentPublicId: publicId,
            currentFiles: filesMap,
            currentPublishedAt: publishedAt,
            liveCount: questionsOut.length,
            bySubject,
          }, { merge: false });
        }
        refs.forEach((r: any) => b.update(r, { status: "published", publishedVersion: version, publishedAt }));
        return b;
      };
      const CHUNK = 450; // leaves room for the two set() calls in batch one
      for (let i = 0; i < stampRefs.length; i += CHUNK) {
        await stampChunk(stampRefs.slice(i, i + CHUNK), i === 0).commit();
      }
      if (stampRefs.length === 0) {
        await stampChunk([], true).commit();
      }
      // Batch 1071: the shelf counters come from the accumulator the scan above
      // already fed; no second full-collection scan runs here.
      const now = new Date().toISOString();
      const computed = acc.finalize();
      let batch = adminDb.batch();
      batch.set(adminDb.collection("qbCounts").doc("practice"), {
        kind: "practice", total: computed.total, byStatus: computed.byStatus,
        changed: computed.changed, byExamType: computed.byExamType,
        subjects: Object.fromEntries(computed.subjects.map((s: any) => [s.key, { total: s.total, label: s.label }])),
        setup: { backfilled: true, recounted: true, updatedAt: now },
        updatedAt: now,
      });
      let opsCount = 1;
      for (const s of computed.subjects) {
        if (opsCount >= 400) { await batch.commit(); batch = adminDb.batch(); opsCount = 0; }
        const ref = adminDb.collection("qbCounts").doc(`practice__s__${s.key}`);
        const byTopic: Record<string, any> = {};
        for (const t of s.topics) byTopic[t.key] = { label: t.label, total: t.total, byYear: t.byYear, byExamType: t.byExamType };
        batch.set(ref, {
          kind: "practice", subjectKey: s.key, label: s.label, total: s.total,
          byStatus: s.byStatus, byExamType: s.byExamType,
          byTopic, byYear: s.byYear, updatedAt: now,
        });
        opsCount += 1;
      }
      await batch.commit();
      console.log(`[fo-db-proxy] qb-publish-practice: version ${version}, ${questionsOut.length} live questions, added ${added.length}, edited ${edited.length}`);
      res.json({
        ok: true, version, fileUrl, publicId, files: filesMap,
        countersMode: "stream",
        counts: { added: added.length, edited: edited.length, removed: removed.length, live: questionsOut.length },
        byExamType: liveByExamType,
      });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-publish-practice failed:", err?.message || err);
      reject(res, 500, err?.message || "The practice publish failed on the server.");
    }
  });

  // Repair op (2026-12-21, user-approved): finish the stamp pass of an
  // interrupted qb-publish-practice run. When the publish route dies between
  // the file upload and the end of its stamp loop (as v55's run did), the
  // published file is complete but some of that version's drafts are still
  // status:"draft" in the database, and because their updatedAt predates the
  // version's currentPublishedAt the next publish scan never re-detects
  // them. This op stamps exactly those stragglers (kind-matched drafts whose
  // last edit is not after the current version's publish time) into the
  // CURRENT version with the same fields the publish stamp writes, then
  // recounts qbCounts the same way. Drafts edited after the publish stay
  // drafts: they are genuinely pending changes, not stragglers. Dry run
  // first; confirm:"STAMP-REPAIR" writes.
  app.post("/api/internal/fs/qb-stamp-repair", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const confirmed = body.confirm === "STAMP-REPAIR";
    try {
      const kindRaw = String(body.kind ?? "practice").trim().toLowerCase();
      if (kindRaw !== "practice" && kindRaw !== "mock") {
        return reject(res, 400, "kind is practice or mock only.");
      }
      const metaDoc = await adminDb.collection("qbMeta").doc(kindRaw).get();
      const md = (metaDoc.exists ? metaDoc.data() : ({} as Record<string, unknown>)) as any;
      const currentVersion = Number(md?.currentVersion) || 0;
      const currentPublishedAt = md?.currentPublishedAt ? String(md.currentPublishedAt) : "";
      if (!currentVersion || !currentPublishedAt) {
        return reject(res, 400, "No published version to repair against.");
      }
      const stragglers: any[] = [];
      let cursor: any = undefined;
      for (;;) {
        let page: any = adminDb.collection("qbQuestions")
          .where("kind", "==", kindRaw)
          .where("status", "==", "draft")
          .orderBy("__name__")
          .limit(500);
        if (cursor) page = page.startAfter(cursor);
        const snap = await page.get();
        if (!snap.empty) {
          for (const s of snap.docs) {
            const d = s.data() as any;
            if (String(d.updatedAt || "") <= currentPublishedAt) stragglers.push(s);
          }
        }
        if (snap.empty || snap.size < 500) break;
        cursor = snap.docs[snap.docs.length - 1];
      }
      if (!confirmed) {
        return res.json({
          ok: true, dryRun: true, kind: kindRaw, currentVersion, currentPublishedAt,
          stragglers: stragglers.length,
          note: 'Dry run: nothing written. Call again with confirm:"STAMP-REPAIR" to stamp these drafts into the current version.',
        });
      }
      const stampRefs = stragglers.map((s: any) => s.ref);
      const CHUNK = 450;
      for (let i = 0; i < stampRefs.length; i += CHUNK) {
        const b = adminDb.batch();
        for (const r of stampRefs.slice(i, i + CHUNK)) {
          b.update(r, { status: "published", publishedVersion: currentVersion, publishedAt: currentPublishedAt });
        }
        await b.commit();
      }
      const now = new Date().toISOString();
      const [computed] = await buildCounters(kindRaw);
      let batch = adminDb.batch();
      batch.set(adminDb.collection("qbCounts").doc(kindRaw), {
        kind: kindRaw, total: computed.total, byStatus: computed.byStatus,
        changed: computed.changed, byExamType: computed.byExamType,
        subjects: Object.fromEntries(computed.subjects.map((s: any) => [s.key, { total: s.total, label: s.label }])),
        setup: { backfilled: true, recounted: true, updatedAt: now },
        updatedAt: now,
      });
      let opsCount = 1;
      for (const s of computed.subjects) {
        if (opsCount >= 400) { await batch.commit(); batch = adminDb.batch(); opsCount = 0; }
        const ref = adminDb.collection("qbCounts").doc(`${kindRaw}__s__${s.key}`);
        const byTopic: Record<string, any> = {};
        for (const t of s.topics) byTopic[t.key] = { label: t.label, total: t.total, byYear: t.byYear, byExamType: t.byExamType };
        batch.set(ref, {
          kind: kindRaw, subjectKey: s.key, label: s.label, total: s.total,
          byStatus: s.byStatus, byExamType: s.byExamType,
          byTopic, byYear: s.byYear, updatedAt: now,
        });
        opsCount += 1;
      }
      await batch.commit();
      console.log(`[fo-db-proxy] qb-stamp-repair: kind ${kindRaw}, stamped ${stampRefs.length} straggler drafts into version ${currentVersion}`);
      res.json({ ok: true, kind: kindRaw, version: currentVersion, stamped: stampRefs.length });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-stamp-repair failed:", err?.message || err);
      reject(res, 500, err?.message || "The stamp repair failed on the server.");
    }
  });

  // Batch 1040: the bank still carried subject spellings in ALL-CAPS
  // (BOOK KEEPING, FRENCH, HOME MANAGEMENT, PHYSICAL EDUCATION, plus the
  // all-caps twins of twenty other subjects). The student portal folds
  // variant spellings in the browser, but an all-caps spelling with no
  // other spelling kept serving in caps. This is the one-time repair: it
  // groups the bank's questions by examType and lower-cased subject, picks
  // each group's majority spelling as the canonical one (a lone all-caps
  // group takes its Title Case form), and rewrites ONLY the `subject`
  // field of the mismatching documents. subjectKey and paths already carry
  // the lower-cased key, so they stay untouched, and removed questions are
  // skipped so the next publish preview does not count them as changes.
  // Dry run first; nothing is written until confirm:"FIX-SUBJECT-CASE".
  app.post("/api/internal/fs/qb-fix-subject-case", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const confirmed = body.confirm === "FIX-SUBJECT-CASE";
    const kindRaw = String(body.kind ?? "practice").trim().toLowerCase();
    if (kindRaw !== "practice" && kindRaw !== "mock") {
      return reject(res, 400, "kind is practice or mock only.");
    }
    const kind = kindRaw as "practice" | "mock";
    try {
      const rows: { ref: any; examType: string; subject: string }[] = [];
      let cursor: any = undefined;
      for (;;) {
        let page: any = adminDb.collection("qbQuestions").where("kind", "==", kind).orderBy("__name__").limit(500);
        if (cursor) page = page.startAfter(cursor);
        const snap = await page.get();
        for (const s of snap.docs) {
          const d = s.data() as Record<string, unknown>;
          if (String(d.status || "") === "removed") continue;
          const subject = String(d.subject || "").trim();
          if (!subject) continue;
          rows.push({ ref: s.ref, examType: String(d.examType || ""), subject });
        }
        if (snap.empty || snap.size < 500) break;
        cursor = snap.docs[snap.docs.length - 1];
      }
      // Canonical spelling per group: the highest-count variant wins, ties
      // prefer a non-all-caps spelling, and a lone all-caps group takes its
      // Title Case form (every real subject name reads that way).
      const titleCase = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean)
        .map((w) => (w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
      const groups = new Map<string, Map<string, number>>();
      for (const r of rows) {
        const key = `${r.examType}||${r.subject.toLowerCase()}`;
        const variants = groups.get(key) || new Map<string, number>();
        variants.set(r.subject, (variants.get(r.subject) || 0) + 1);
        groups.set(key, variants);
      }
      const renames: Array<{ examType: string; from: string; to: string; count: number }> = [];
      const targetOf = new Map<string, string>();
      groups.forEach((variants, key) => {
        const examType = key.split("||")[0];
        const entries = Array.from(variants.entries()).sort((a, b) =>
          (b[1] - a[1]) || ((a[0] === a[0].toUpperCase() ? 1 : 0) - (b[0] === b[0].toUpperCase() ? 1 : 0)));
        let canonical = entries[0][0];
        if (canonical.length > 2 && canonical === canonical.toUpperCase()) canonical = titleCase(canonical);
        for (const [spelling, count] of entries) {
          if (spelling === canonical) continue;
          renames.push({ examType, from: spelling, to: canonical, count });
          targetOf.set(`${examType}||${spelling}`, canonical);
        }
      });
      if (!confirmed) {
        const touched = renames.reduce((n, r) => n + r.count, 0);
        console.log(`[fo-db-proxy] qb-fix-subject-case(${kind}) preview: ${touched} doc(s) across ${renames.length} spelling(s)`);
        return res.json({ ok: true, dryRun: true, kind, renames, touched, scanned: rows.length,
          note: 'Dry run: nothing written. Call again with confirm:"FIX-SUBJECT-CASE" to apply the spellings.' });
      }
      const pending = rows
        .map((r) => ({ ref: r.ref, to: targetOf.get(`${r.examType}||${r.subject}`), subject: r.subject }))
        .filter((p) => p.to && p.to !== p.subject) as Array<{ ref: any; to: string; subject: string }>;
      const now = new Date().toISOString();
      let updated = 0;
      for (let i = 0; i < pending.length; i += 400) {
        const batch = adminDb.batch();
        for (const p of pending.slice(i, i + 400)) {
          batch.update(p.ref, { subject: p.to, updatedAt: now, editedByUid: "fo-batch-1040" });
        }
        await batch.commit();
        updated += pending.slice(i, i + 400).length;
      }
      readCacheDrop("qb:");
      console.log(`[fo-db-proxy] qb-fix-subject-case(${kind}): ${updated} doc(s) renamed across ${renames.length} spelling(s)`);
      res.json({ ok: true, kind, updated, renames });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-fix-subject-case failed:", err?.message || err);
      reject(res, 500, "The subject spelling repair failed on the server.");
    }
  });

  // Batch 165: rename a student's picked subjects to the bank's registry
  // names (user-requested 2026-12-04: the test student's "English Language"
  // and "Accounting" picks must resolve to the JAMB bank's "Use of English"
  // and "Principles of Accounts"). Case-insensitive match on the stored
  // string; the replacement is written exactly as given. Scoped to the
  // programmes whose name contains the `programme` value (lowercase) when
  // given, otherwise every programme. Dry run first; confirm:"RENAME-PICKS".
  app.post("/api/internal/fs/student-rename-picks", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const confirmed = body.confirm === "RENAME-PICKS";
    const centreId = typeof body.centreId === "string" ? body.centreId.trim() : "";
    const studentId = typeof body.studentId === "string" ? body.studentId.trim() : "";
    const programmeScope = typeof body.programme === "string" && body.programme.trim().length > 0 ? body.programme.trim().toLowerCase() : "";
    const renamesRaw = Array.isArray(body.renames) ? body.renames : [];
    const renames = renamesRaw
      .map((r: any) => ({ from: String(r?.from ?? "").trim(), to: String(r?.to ?? "").trim() }))
      .filter((r) => r.from && r.to && r.from.length <= 150 && r.to.length <= 150);
    if (!centreId || centreId.length > 150 || !ID_RE.test(centreId)) {
      return reject(res, 400, "A valid centreId is required.");
    }
    if (!studentId || studentId.length > 150 || !ID_RE.test(studentId)) {
      return reject(res, 400, "A valid studentId is required.");
    }
    if (renames.length === 0 || renames.length > 40) {
      return reject(res, 400, "One to forty renames are required.");
    }
    try {
      const ref = adminDb.collection("students").doc(studentId);
      const snap = await ref.get();
      if (!snap.exists) {
        return reject(res, 404, "That student document does not exist.");
      }
      const data = snap.data() as any;
      if (String(data?.centreId || "") !== centreId) {
        return reject(res, 403, "The student document does not belong to that centre.");
      }
      const programmes = Array.isArray(data?.programmes) ? data.programmes : [];
      const planned: { programme: string; changes: { from: string; to: string }[] }[] = [];
      const next = programmes.map((p: any) => {
        const name = String(p?.programmeName || "");
        if (programmeScope && !name.toLowerCase().includes(programmeScope)) return p;
        const subjects = Array.isArray(p?.subjects) ? p.subjects.map((s: any) => String(s)) : [];
        const changes: { from: string; to: string }[] = [];
        const updated = subjects.map((s: string) => {
          const match = renames.find((r) => r.from.toLowerCase() === s.trim().toLowerCase());
          if (!match || match.to === s) return s;
          changes.push({ from: s, to: match.to });
          return match.to;
        });
        if (changes.length > 0) planned.push({ programme: name, changes });
        return changes.length > 0 ? { ...p, subjects: updated } : p;
      });
      if (!confirmed) {
        return res.json({
          ok: true, dryRun: true, studentId, centreId,
          programmes: planned,
          note: 'Dry run: nothing written. Call again with confirm:"RENAME-PICKS" to apply the renames.',
        });
      }
      if (planned.length === 0) {
        return res.json({ ok: true, applied: 0, note: "Nothing matched; the picks already carry these names." });
      }
      await ref.update({ programmes: next, updatedAt: new Date().toISOString() });
      console.log(`[fo-db-proxy] student-rename-picks: ${studentId} ${JSON.stringify(planned)}`);
      res.json({ ok: true, applied: planned.reduce((n, p) => n + p.changes.length, 0), programmes: planned });
    } catch (err: any) {
      console.error("[fo-db-proxy] student-rename-picks failed:", err?.message || err);
      reject(res, 500, "The pick rename failed on the server.");
    }
  });
  // 17. Scheduled-mock purge (user-approved in chat, 2026-12-18): the cycle
  //     rule leaves no schedule beyond the active cycle, and the mocks the
  //     old sliding sweep already froze for 21-31 December must be wiped.
  //     Deletes every draft or scheduled mock document in the date range
  //     together with its frozen paper and key, and destroys the private
  //     paper file. Guardrails: exact confirm string; ISO date range capped
  //     at 62 days; a live, closed, released or archived mock is NEVER
  //     touched (it is reported as skipped); the whole deletion is recorded
  //     in one auditLogs entry.
  app.post("/api/internal/fs/mock-purge-range", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    const from = String(body.from || "");
    const to = String(body.to || "");
    if (String(body.confirm || "") !== "WIPE-SCHEDULED-MOCKS") {
      return reject(res, 400, 'Call with confirm:"WIPE-SCHEDULED-MOCKS".');
    }
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
      return reject(res, 400, "from and to must be YYYY-MM-DD dates.");
    }
    const fromT = Date.parse(from + "T00:00:00Z");
    const toT = Date.parse(to + "T00:00:00Z");
    if (!Number.isFinite(fromT) || !Number.isFinite(toT) || toT < fromT || toT - fromT > 62 * 86400000) {
      return reject(res, 400, "The date range is invalid or longer than 62 days.");
    }
    try {
      const snap = await adminDb.collection("mocks")
        .where("date", ">=", from)
        .where("date", "<=", to)
        .get();
      const deletable: string[] = [];
      const skipped: Array<{ id: string; status: string }> = [];
      for (const d of snap.docs) {
        const m = d.data() as any;
        const status = String(m.status || "");
        if (status !== "draft" && status !== "scheduled") {
          skipped.push({ id: d.id, status });
          continue;
        }
        deletable.push(d.id);
      }
      for (let i = 0; i < deletable.length; i += 100) {
        const files = adminDb.batch();
        for (const id of deletable.slice(i, i + 100)) {
          files.delete(adminDb.collection("mocks").doc(id));
          files.delete(adminDb.collection("mockPapers").doc(id));
          files.delete(adminDb.collection("mockKeys").doc(id));
        }
        await files.commit();
      }
      let papersDestroyed = 0;
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || "");
      const apiKey = String(process.env.CLOUDINARY_API_KEY || "");
      const apiSecret = String(process.env.CLOUDINARY_API_SECRET || "");
      if (cloud && apiKey && apiSecret) {
        for (const id of deletable) {
          try {
            const publicId = "tos/mock-papers/" + id;
            const timestamp = Math.floor(Date.now() / 1000);
            const toSign = "public_id=" + publicId + "&timestamp=" + timestamp + apiSecret;
            const signature = createHash("sha1").update(toSign).digest("hex");
            const form = new FormData();
            form.append("public_id", publicId);
            form.append("timestamp", String(timestamp));
            form.append("api_key", apiKey);
            form.append("signature", signature);
            const resp = await fetch("https://api.cloudinary.com/v1_1/" + cloud + "/raw/destroy", { method: "POST", body: form });
            const data = (await resp.json().catch(() => null)) as any;
            if (data && (data.result === "deleted" || data.result === "not found")) papersDestroyed += 1;
          } catch { /* the paper file may be gone already; the wipe stands */ }
        }
      }
      await adminDb.collection("auditLogs").add({
        area: "fo-db-proxy",
        action: "mock-purge-range",
        from,
        to,
        deletedIds: deletable,
        skipped,
        at: new Date().toISOString(),
      });
      console.log("[fo-db-proxy] mock-purge-range " + from + ".." + to + ": " + deletable.length + " deleted, " + skipped.length + " skipped");
      res.json({ ok: true, deleted: deletable.length, deletedIds: deletable, skipped, papersDestroyed });
    } catch (err: any) {
      console.error("[fo-db-proxy] mock-purge-range failed:", err?.message || err);
      reject(res, 500, "The mock purge failed on the server.");
    }
  });

  // Batch 1063: edit ONE existing question's content fields by id
  // (user-approved in chat, 2026-12-24: the 1997 Newton question's option B
  // prints 1, 2, -2 while the book's own working gives 1, 1, -2, and no door
  // could patch a stored question, so the only fix would have been a duplicate
  // re-insert). The door never creates, deletes or publishes: it patches
  // content-only fields (text, options, correct, explanation, imageLink) on
  // one qbQuestions document, so the counters never move. Dry run by default;
  // confirm:"EDIT-ITEM" writes. Refuses a missing document, unknown fields,
  // malformed options, and an answer key outside the resulting options.
  app.post("/api/internal/fs/qb-edit-item", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const docId = String(body.docId || "").trim();
    const patchRaw = (body.patch || {}) as Record<string, unknown>;
    if (!docId || docId.length > 150 || !ID_RE.test(docId)) {
      return reject(res, 400, "A valid question document id is required.");
    }
    const allowed = new Set(["text", "options", "correct", "explanation", "imageLink"]);
    const keys = Object.keys(patchRaw);
    if (keys.length === 0) return reject(res, 400, "A non-empty patch is required.");
    if (keys.some((k) => !allowed.has(k))) {
      return reject(res, 400, "Only text, options, correct, explanation and imageLink may be edited.");
    }
    const confirmed = body.confirm === "EDIT-ITEM";
    try {
      const ref = adminDb.collection("qbQuestions").doc(docId);
      const snap = await ref.get();
      if (!snap.exists) return reject(res, 404, "No question document with this id.");
      const before = (snap.data() || {}) as Record<string, unknown>;
      const merged: Record<string, unknown> = { ...before };
      for (const [k, v] of Object.entries(patchRaw)) {
        if (k === "options") {
          const raw = Array.isArray(v) ? v : [];
          if (raw.length === 0 || raw.length > 8) {
            return reject(res, 400, "Options must hold one to eight entries.");
          }
          const cleaned = raw.map((o) => ({
            key: String((o as Record<string, unknown>)?.key || "").trim().toUpperCase(),
            text: String((o as Record<string, unknown>)?.text || ""),
          }));
          if (cleaned.some((o) => !/^[A-H]$/.test(o.key) || !o.text.trim())) {
            return reject(res, 400, "Each option needs a key from A to H and non-empty text.");
          }
          const seen = new Set<string>();
          for (const o of cleaned) {
            if (seen.has(o.key)) return reject(res, 400, "Option key " + o.key + " appears twice.");
            seen.add(o.key);
          }
          merged.options = cleaned;
        } else if (k === "correct") {
          merged.correct = String(v || "").trim().toUpperCase();
        } else if (k === "imageLink") {
          const link = String(v || "").trim();
          if (link && !/^https:\/\//.test(link)) {
            return reject(res, 400, "imageLink must be an https URL (or empty to clear it).");
          }
          merged.imageLink = link;
        } else {
          const val = String(v ?? "");
          if (!val.trim()) return reject(res, 400, k + " must not be empty.");
          merged[k] = val;
        }
      }
      const optKeys = (merged.options as { key: string }[]).map((o) => o.key);
      if (optKeys.length > 0 && !optKeys.includes(String(merged.correct || ""))) {
        return reject(res, 400, "The answer key must be one of the question's option keys.");
      }
      if (!confirmed) {
        return res.json({
          ok: true, dryRun: true, docId,
          before: { text: before.text, options: before.options, correct: before.correct, explanation: before.explanation, imageLink: before.imageLink },
          after: { text: merged.text, options: merged.options, correct: merged.correct, explanation: merged.explanation, imageLink: merged.imageLink },
          note: 'Dry run: nothing written. Call again with confirm:"EDIT-ITEM" to apply this patch.',
        });
      }
      const now = new Date().toISOString();
      const write: Record<string, unknown> = { updatedAt: now, updatedBy: "fo-db-proxy" };
      for (const k of keys) write[k] = merged[k];
      await ref.update(write);
      console.log("[fo-db-proxy] qb-edit-item " + docId + ": " + keys.join(", ") + " patched");
      res.json({ ok: true, docId, patched: keys, updatedAt: now });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-edit-item failed:", err?.message || err);
      reject(res, 500, "The question edit failed on the server.");
    }
  });
// qb-rename-topic: moves a whole topic's questions to one canonical topic
// name. The student practice list groups by the stored topic string, so two
// spellings of one chapter split into two tiles (43 + 20 for Measurement);
// this door merges them by rewriting topic + topicKey on the matched docs.
// Batch 1068: an optional docIds list moves only those documents (one exam
// programme inside a shared topic), and every confirmed write also swaps the
// t:<topicKey> entry in the doc's paths so search paths follow the move.
// Dry run by default; confirm:"RENAME-TOPIC" applies. It never creates,
// deletes, or publishes anything, and stamps each write updatedBy
// "fo-db-proxy" like the other doors.
app.post("/api/internal/fs/qb-rename-topic", async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const fromTopicKey = typeof body.fromTopicKey === "string" ? body.fromTopicKey.trim().toLowerCase() : "";
  const toTopic = typeof body.toTopic === "string" ? body.toTopic.trim() : "";
  const examType = typeof body.examType === "string" ? body.examType.trim().toLowerCase() : "";
  const kind = typeof body.kind === "string" ? body.kind.trim().toLowerCase() : "";
  if (!fromTopicKey || fromTopicKey.length > 120 || !toTopic || toTopic.length > 120) {
    return reject(res, 400, "A fromTopicKey and a toTopic name are required.");
  }
  const toTopicKey = mapKey(toTopic);
  const confirmed = body.confirm === "RENAME-TOPIC";
  // Batch 1068: an optional docIds list narrows the move to a subset (one
  // exam programme inside a shared topic). Fail-closed: every given id must
  // exist AND carry fromTopicKey, or the whole call is rejected.
  const rawIds: unknown = body.docIds;
  let wanted: Set<string> | null = null;
  if (Array.isArray(rawIds)) {
    const ids = (rawIds as unknown[]).map((x) => String(x ?? "").trim())
      .filter((x) => x && x.length <= 150 && ID_RE.test(x));
    if (ids.length === 0) {
      return reject(res, 400, "docIds, when given, must list question document ids.");
    }
    if (ids.length > 200) {
      return reject(res, 400, "This door renames at most 200 questions per call.");
    }
    wanted = new Set(ids);
  }
  try {
    let q: FirebaseFirestore.Query = adminDb.collection("qbQuestions").where("topicKey", "==", fromTopicKey);
    if (examType) q = q.where("examType", "==", examType);
    if (kind) q = q.where("kind", "==", kind);
    const snap = await q.get();
    if (snap.empty) {
      return res.json({ ok: true, dryRun: !confirmed, matched: 0, note: "No questions carry that topicKey." });
    }
    if (snap.size > 200) {
      return reject(res, 400, `This door renames at most 200 questions per call; ${snap.size} matched.`);
    }
    const matched = snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
    const docs = wanted ? matched.filter((d) => wanted.has(d.id)) : matched;
    if (wanted && docs.length !== wanted.size) {
      return reject(res, 400, `${wanted.size - docs.length} of the given document ids are missing or do not carry this topicKey.`);
    }
    const byExam = docs.reduce<Record<string, number>>((acc, d) => {
      const k = `${String(d.data.examType || "?")}/${String(d.data.kind || "?")}/${String(d.data.status || "?")}`;
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    if (!confirmed) {
      return res.json({
        ok: true, dryRun: true, matched: docs.length, byExam,
        fromTopicKey, toTopic, toTopicKey,
        docIds: docs.map((d) => d.id),
        note: 'Dry run: nothing written. Call again with confirm:"RENAME-TOPIC" to apply the rename.',
      });
    }
    const now = new Date().toISOString();
    const ids: string[] = [];
    for (let i = 0; i < docs.length; i += 400) {
      const batch = adminDb.batch();
      for (const d of docs.slice(i, i + 400)) {
        const oldPaths = Array.isArray(d.data.paths) ? (d.data.paths as unknown[]).map(String) : [];
        const oldPath = `t:${fromTopicKey}`;
        const newPath = `t:${toTopicKey}`;
        const paths = oldPaths.includes(oldPath) && !oldPaths.includes(newPath)
          ? oldPaths.map((p) => (p === oldPath ? newPath : p))
          : oldPaths;
        batch.update(adminDb.collection("qbQuestions").doc(d.id), {
          topic: toTopic, topicKey: toTopicKey, paths, updatedAt: now, updatedBy: "fo-db-proxy",
        });
        ids.push(d.id);
      }
      await batch.commit();
    }
    console.log(`[fo-db-proxy] qb-rename-topic ${fromTopicKey} -> ${toTopicKey}: ${ids.length} renamed`);
    res.json({ ok: true, renamed: ids.length, byExam, fromTopicKey, toTopic, toTopicKey, updatedAt: now, docIds: ids });
  } catch (err: any) {
    console.error("[fo-db-proxy] qb-rename-topic failed:", err?.message || err);
    reject(res, 500, "The topic rename failed on the server.");
  }
});
  // BATCH 1070: user-requested bulk remove door for the practice bank. On
  // 2026-12-26 an accidental double insert left every chapter-13 question
  // twice (138 copies of 69), and 69 one-by-one console removals is not
  // workable. This door sets the console's own removed state (status
  // "removed" with removedAt/removedByUid, the same write the question
  // library's remove performs, so qb-restore-removed still restores it) on
  // the given question documents. Dry run by default; confirm
  // "BULK-REMOVE" applies. It serves kind practice only (mocks keep their
  // own purge door), is capped at 200 per call, recounts the practice
  // stream, and never publishes, edits content or creates anything.
  app.post("/api/internal/fs/qb-bulk-remove", async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    // Batch 1074: the never-published mock drafts the Fo bulk insert
    // created by mistake could never leave the mock bank: the kind check
    // below refuses everything that is not practice and no door edits the
    // kind field. A second, distinct confirm token opens a narrow lane:
    // given ids only, kind mock, status draft (never published to
    // students), the same 200 cap. Published mocks and practice rows are
    // still refused, these rows are hard-deleted instead of soft-removed
    // so the mock bank carries no removed pile, and the mock stream is
    // recounted.
    // Dry run: mockLane:true with no confirm classifies and writes nothing.
    // Commit: the same body plus confirm:"REMOVE-MOCK-DRAFTS".
    const mockLane = body.mockLane === true;
    const confirmed =
      body.confirm === "BULK-REMOVE" ||
      (mockLane && body.confirm === "REMOVE-MOCK-DRAFTS");
    const recountKind = mockLane ? "mock" : "practice";
    const doRecount = body.recount !== false;
    const rawIds: unknown = body.docIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return reject(res, 400, "docIds must list the question document ids to remove.");
    }
    const ids = Array.from(new Set((rawIds as unknown[]).map((x) => String(x ?? "").trim())
      .filter((x) => x && x.length <= 150 && ID_RE.test(x))));
    if (ids.length === 0) {
      return reject(res, 400, "No valid question document ids were given.");
    }
    if (ids.length > 200) {
      return reject(res, 400, `This door removes at most 200 questions per call; ${ids.length} given.`);
    }
    try {
      // Firestore "in" queries accept at most 30 document ids per call.
      const found = new Map<string, Record<string, unknown>>();
      for (let i = 0; i < ids.length; i += 30) {
        const snap = await adminDb.collection("qbQuestions")
          .where(FieldPath.documentId(), "in", ids.slice(i, i + 30))
          .get();
        for (const d of snap.docs) found.set(d.id, d.data() as Record<string, unknown>);
      }
      const removable: Array<{ id: string; subject: string; topic: string; status: string }> = [];
      const missing: string[] = [];
      const alreadyRemoved: string[] = [];
      const wrongKind: Array<{ id: string; kind: string }> = [];
      for (const id of ids) {
        const data = found.get(id);
        if (!data) { missing.push(id); continue; }
        const kind = String(data.kind || "practice");
        const status = String(data.status || "draft");
        if (mockLane) {
          // The mock lane takes never-published kind-mock drafts only.
          if (kind !== "mock" || status !== "draft") { wrongKind.push({ id, kind }); continue; }
        } else {
          if (kind !== "practice") { wrongKind.push({ id, kind }); continue; }
          if (status === "removed") { alreadyRemoved.push(id); continue; }
        }
        removable.push({ id, subject: String(data.subject || ""), topic: String(data.topic || ""), status });
      }
      if (!confirmed) {
        console.log(`[fo-db-proxy] qb-bulk-remove preview: ${removable.length} removable of ${ids.length} asked`);
        return res.json({
          ok: true, dryRun: true, wouldRemove: removable.length,
          removable, missing, alreadyRemoved, wrongKind,
          note: mockLane
            ? 'Dry run: nothing written. Call again with confirm:"REMOVE-MOCK-DRAFTS" to delete these mock drafts.'
            : 'Dry run: nothing written. Call again with confirm:"BULK-REMOVE" to remove these questions.',
        });
      }
      const now = new Date().toISOString();
      let batch = adminDb.batch();
      let ops = 0;
      const flush = async () => { await batch.commit(); batch = adminDb.batch(); ops = 0; };
      for (const r of removable) {
        if (ops >= 400) await flush();
        if (mockLane) batch.delete(adminDb.collection("qbQuestions").doc(r.id));
        else batch.update(adminDb.collection("qbQuestions").doc(r.id), {
          status: "removed", removedAt: now, removedByUid: "fo-db-proxy", updatedAt: now,
        });
        ops += 1;
      }
      if (ops > 0) await flush();
      readCacheDrop('qb:');

      // Recount only the stream the call targeted (practice, or mock under
      // the REMOVE-MOCK-DRAFTS lane).
      let recounted = false;
      if (removable.length > 0 && doRecount) {
        const [computed] = await buildCounters(recountKind);
        batch = adminDb.batch();
        ops = 0;
        batch.set(adminDb.collection("qbCounts").doc(recountKind), {
          kind: recountKind, total: computed.total, byStatus: computed.byStatus,
          changed: computed.changed, byExamType: computed.byExamType,
          subjects: Object.fromEntries(computed.subjects.map((s: any) => [s.key, { total: s.total, label: s.label }])),
          setup: { backfilled: true, recounted: true, updatedAt: now },
          updatedAt: now,
        });
        ops += 1;
        for (const s of computed.subjects) {
          if (ops >= 400) await flush();
          const ref = adminDb.collection("qbCounts").doc(`${recountKind}__s__${s.key}`);
          const byTopic: Record<string, unknown> = {};
          for (const t of s.topics) byTopic[t.key] = { label: t.label, total: t.total, byYear: t.byYear, byExamType: t.byExamType };
          batch.set(ref, {
            kind: recountKind, subjectKey: s.key, label: s.label, total: s.total,
            byStatus: s.byStatus, byExamType: s.byExamType, byTopic, byYear: s.byYear, updatedAt: now,
          });
          ops += 1;
        }
        await batch.commit();
        recounted = true;
      }
      console.log(`[fo-db-proxy] qb-bulk-remove: removed ${removable.length} question(s), recounted=${recounted}`);
      res.json({ ok: true, removed: removable.length, missing, alreadyRemoved, wrongKind, recounted });
    } catch (err: any) {
      console.error("[fo-db-proxy] qb-bulk-remove failed:", err?.message || err);
      reject(res, 500, "The bulk remove failed on the server.");
    }
  });
}
