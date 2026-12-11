import express from 'express';
import * as crypto from 'crypto';
import { adminDb } from './firebaseAdmin';
import { Caller, httpError } from './tenantService';
import { subjectKey } from '../lib/subjectFamilies';
import { REGISTRY_CACHE_TTL_MS, readCacheDrop, readCacheGet, readCacheSet } from './readCache';

/**
 * TOS study materials (batch 210): the platform's own learning materials,
 * uploaded from the TOS console, tagged with an exam type + subject (or
 * General) and read ONLY by students. Written and read entirely through the
 * server (Admin SDK), so no Firestore rules release is involved: tutors and
 * centre admins simply have no route to this data at all, which is the
 * whole point. Every material carries the label TOS and no uploader's name.
 *
 * Visibility follows the video-resources rule the platform already runs
 * (batch 42), tightened per the TOS spec:
 *  - isGeneral materials show to every student, whatever they registered.
 *  - Otherwise a student must be registered for a matching exam type
 *    (keyword match, case-insensitive, both ways) AND for the material's
 *    subject. General bypasses only the exam gate; the subject dropdown in
 *    the student app filters what is already visible.
 *  - A student record without exam or subject data sees everything, the
 *    same legacy tolerance the video library keeps.
 */

// Batch 297: one cached read of the TOS material registry, shared by the
// console list and the student route. The first caller inside the TTL
// window pays the Firestore read; the rest are served from memory. TOS
// material write routes drop this key.
async function tosMaterialRowsCached(): Promise<Record<string, any>[]> {
  const cached = readCacheGet('tosMaterials:all', REGISTRY_CACHE_TTL_MS);
  if (cached) return cached;
  const snap = await adminDb.collection('tosMaterials').get();
  const rows = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) } as Record<string, any>));
  readCacheSet('tosMaterials:all', rows);
  return rows;
}

function getCaller(req: express.Request): Caller {
  const caller = (req as any).caller as Caller | undefined;
  if (!caller) throw httpError(401, 'Unauthorized');
  return caller;
}

function requireTos(req: express.Request): Caller {
  const caller = getCaller(req);
  if (!caller.tos) throw httpError(403, 'TOS staff only.');
  return caller;
}

/** Same URL shapes the TOS console accepts for video links. */
function parseYoutubeId(raw: string): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const idOk = (v: string) => /^[A-Za-z0-9_-]{11}$/.test(v);
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return idOk(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (v && idOk(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
    if (m) return m[1];
  }
  return null;
}

const MAX_FILES = 10;

/** Files ride the same shape facility materials use: url + real file name
 *  (with its extension, so the student card's type chip reads it) + a
 *  human size label. */
function sanitizeFiles(raw: any): Array<{ url: string; name: string; sizeLabel?: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ url: string; name: string; sizeLabel?: string }> = [];
  for (const f of raw) {
    const url = String(f?.url || '').trim();
    const name = String(f?.name || '').trim().slice(0, 240);
    if (!url.startsWith('https://') || !name) continue;
    if (out.length >= MAX_FILES) break;
    const sizeLabel = String(f?.sizeLabel || '').trim().slice(0, 24);
    out.push(sizeLabel ? { url, name, sizeLabel } : { url, name });
  }
  return out;
}

function examTypesOf(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(
    (raw as any[]).map((x) => String(x).trim().toUpperCase().slice(0, 40)).filter(Boolean),
  ));
}

function audit(entry: Record<string, any>): Promise<unknown> {
  return adminDb
    .collection('auditLogs')
    .add({ ...entry, at: entry.at || new Date().toISOString() })
    .catch((err) => console.error('[tosMaterialRoutes] audit write failed:', err?.message || err));
}

export const registerTosMaterialRoutes = (app: express.Express): void => {

  // Upload config for the console's direct-to-Cloudinary uploads. Same env
  // vars the facility material uploads use, but behind the TOS guard and a
  // folder of its own so platform files never mix with a facility's.
  app.get('/api/tos/tos-materials/upload-config', async (req, res) => {
    try {
      requireTos(req);
      const cloud = String(process.env.CLOUDINARY_CLOUD_NAME || process.env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
      const preset = String(process.env.CLOUDINARY_UPLOAD_PRESET || process.env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();
      if (!cloud || !preset) {
        return res.status(503).json({ error: 'Material upload is not configured on this deployment yet.' });
      }
      res.json({ ok: true, cloud, preset, folder: 'tos/tos-materials' });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Upload config failed.' });
    }
  });

  // Console list: every platform material, newest first.
  app.get('/api/tos/tos-materials', async (req, res) => {
    try {
      requireTos(req);
      // Batch 297: served from the shared registry cache; sorted here so the
      // cached rows stay untouched for the student route.
      const materials = [...(await tosMaterialRowsCached())].sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
      res.json({ ok: true, materials });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material list failed.' });
    }
  });

  app.post('/api/tos/tos-materials', async (req, res) => {
    try {
      const caller = requireTos(req);
      const subject = String(req.body?.subject || '').trim().slice(0, 120);
      if (!subject) throw httpError(400, 'Subject is required.');
      const topic = String(req.body?.topic || '').trim().slice(0, 160);
      if (!topic) throw httpError(400, 'Topic is required. It is the name students see on the material.');
      const description = String(req.body?.description || '').trim().slice(0, 280);
      const materialType = ['pdf', 'image', 'video'].includes(String(req.body?.materialType || '')) ? String(req.body.materialType) : '';
      if (!materialType) throw httpError(400, 'Pick what this material is: PDF, image or video link.');
      // Visibility: General reaches every student; otherwise at least one
      // exam type from the registry must be tagged, and the subject gate
      // always applies on read.
      const isGeneral = req.body?.isGeneral === true;
      const examTypes = examTypesOf(req.body?.examTypes);
      if (!isGeneral && !examTypes.length) {
        throw httpError(400, 'Tag this material: pick General, or at least one exam type.');
      }
      const files = sanitizeFiles(req.body?.files);
      let videoUrl = '';
      if (materialType === 'video') {
        const videoId = parseYoutubeId(String(req.body?.videoUrl || ''));
        if (!videoId) throw httpError(400, 'Paste a YouTube video link, like https://www.youtube.com/watch?v=...');
        videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
      } else if (!files.length) {
        throw httpError(400, materialType === 'pdf' ? 'Choose at least one PDF to upload.' : 'Choose at least one image to upload.');
      }
      const id = 'tosmat-' + crypto.randomBytes(6).toString('hex');
      const now = new Date().toISOString();
      const payload: Record<string, any> = {
        id, title: topic, topic, subject, description, materialType,
        type: materialType, examTypes, isGeneral, files,
        ...(videoUrl ? { videoUrl } : {}),
        fileType: 'NOTES',
        // Legacy fields the student viewer still reads: the first file stands
        // in as the material's own link and name.
        ...(files.length ? { downloadUrl: files[0].url, fileName: files[0].name } : {}),
        // The only label students ever see for a platform material is TOS.
        // The uploader's own email is kept server-side for the audit trail
        // and is never sent to any portal.
        tutorName: 'TOS', source: 'tos',
        uploadedBy: String(caller.email || caller.uid || ''),
        uploadedAt: now, updatedAt: now,
      };
      await adminDb.collection('tosMaterials').doc(id).set(JSON.parse(JSON.stringify(payload)));
      readCacheDrop('tosMaterials:');
      audit({ action: 'tosMaterial.create', id, subject, materialType, isGeneral, examTypes, by: payload.uploadedBy });
      res.json({ ok: true, id, material: payload });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Saving the material failed.' });
    }
  });

  app.patch('/api/tos/tos-materials/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid material id is required.');
      const ref = adminDb.collection('tosMaterials').doc(id);
      const snap = await ref.get();
      if (!snap.exists) throw httpError(404, 'This material no longer exists.');
      const patch: Record<string, any> = {};
      if (req.body?.subject !== undefined) {
        const subject = String(req.body.subject).trim().slice(0, 120);
        if (!subject) throw httpError(400, 'Subject cannot be empty.');
        patch.subject = subject;
      }
      if (req.body?.topic !== undefined) {
        const topic = String(req.body.topic).trim().slice(0, 160);
        if (!topic) throw httpError(400, 'Topic cannot be empty. It is the name students see on the material.');
        patch.topic = topic;
        patch.title = topic;
      }
      if (req.body?.description !== undefined) patch.description = String(req.body.description).trim().slice(0, 280);
      if (req.body?.isGeneral !== undefined) patch.isGeneral = req.body.isGeneral === true;
      if (req.body?.examTypes !== undefined) patch.examTypes = examTypesOf(req.body.examTypes);
      if (patch.isGeneral === false && !(Array.isArray(patch.examTypes) ? patch.examTypes.length : (snap.data() as any)?.examTypes?.length)) {
        throw httpError(400, 'Tag this material: pick General, or at least one exam type.');
      }
      if (req.body?.files !== undefined) patch.files = sanitizeFiles(req.body.files);
      if (req.body?.videoUrl !== undefined) {
        const videoId = parseYoutubeId(String(req.body.videoUrl));
        if (!videoId) throw httpError(400, 'That link is not a YouTube video link.');
        patch.videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
      }
      patch.updatedAt = new Date().toISOString();
      await ref.set(patch, { merge: true });
      readCacheDrop('tosMaterials:');
      audit({ action: 'tosMaterial.update', id, by: String(requireTos(req).email || '') });
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material update failed.' });
    }
  });

  app.delete('/api/tos/tos-materials/:id', async (req, res) => {
    try {
      requireTos(req);
      const id = String(req.params?.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw httpError(400, 'A valid material id is required.');
      await adminDb.collection('tosMaterials').doc(id).delete();
      readCacheDrop('tosMaterials:');
      audit({ action: 'tosMaterial.delete', id });
      res.json({ ok: true });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Material delete failed.' });
    }
  });

  // Student-side read: the ONLY door to tosMaterials outside the console,
  // and it opens for students alone. A caller with no student record (a
  // tutor or centre admin) is refused here, so the platform's own materials
  // never reach a tutor or an admin portal.
  app.get('/api/student/tos-materials', async (req, res) => {
    try {
      const caller = getCaller(req);
      const stu = await adminDb.collection('students').where('uid', '==', caller.uid).limit(20).get();
      if (stu.empty) throw httpError(403, 'Study materials from TOS are only for students.');
      // Exam strings and registered subjects, gathered across every student
      // record the caller holds (multi-programme students sit several).
      let examStrings: string[] = [];
      const subjectSet = new Set<string>();
      let centreId = '';
      for (const d of stu.docs) {
        const row = d.data() as Record<string, any>;
        if (!centreId && row.centreId) centreId = String(row.centreId);
        for (const key of ['examToRegister', 'programmeName']) {
          const v = String(row?.[key] || '').trim().toUpperCase();
          if (v && !examStrings.includes(v)) examStrings.push(v);
        }
        if (Array.isArray(row.programmes)) {
          for (const p of row.programmes) {
            const v = String(p?.programmeName || '').trim().toUpperCase();
            if (v && !examStrings.includes(v)) examStrings.push(v);
            if (Array.isArray(p?.subjects)) {
              for (const s of p.subjects) {
                const key = subjectKey(s);
                if (key) subjectSet.add(key);
              }
            }
          }
        }
        if (Array.isArray(row.subjects)) {
          for (const s of row.subjects) {
            const key = subjectKey(s);
            if (key) subjectSet.add(key);
          }
        }
      }
      const all = await tosMaterialRowsCached();
      const subjectParam = subjectKey(String(req.query?.subject || ''));
      let hidden = 0;
      const materials = all.filter((m) => {
        if (subjectParam && subjectParam !== 'all' && subjectKey(m.subject) !== subjectParam) return false;
        if (m.isGeneral === true) return true;
        const tags: string[] = Array.isArray(m.examTypes)
          ? (m.examTypes as any[]).map((x) => String(x).trim().toUpperCase()).filter(Boolean)
          : [];
        // Legacy tolerance: a student record with no exam data sees
        // everything, same as the video library keeps.
        if (!examStrings.length) return true;
        const examHit = tags.some((t) => examStrings.some((s) => s.includes(t) || t.includes(s)));
        if (!examHit) { hidden += 1; return false; }
        // Subject gate: the student must be registered for this subject.
        // A record that lists no subjects anywhere skips this gate so a
        // registration without subject picks is never blanked out entirely.
        if (subjectSet.size) {
          if (!subjectSet.has(subjectKey(m.subject))) { hidden += 1; return false; }
        }
        return true;
      })
        .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')))
        .slice(0, 100);
      res.json({ ok: true, materials, hidden });
    } catch (error: any) {
      const status = Number(error?.status || 500);
      res.status(status).json({ error: error?.message || 'Loading TOS study materials failed.' });
    }
  });
};
