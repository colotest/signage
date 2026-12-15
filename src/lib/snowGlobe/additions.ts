import "server-only";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_REQUEST_LENGTH } from "./limits";
import { mediaPublicUrl, type SnowGlobeAddition } from "@/types/domain";

// Snow Globe additions (0058): someone uploads a picture of a thing into
// the globe's inbox folder, says where in the scene it should go, and
// FLUX 3.1 (Black Forest Labs) paints it in — given the scene, the upload
// and an instruction built around their words (see instructionFor). The
// result waits in Snow Globe Additions to be looked over, unless the globe
// takes additions as they come; applying it repoints the globe's library
// picture at the result, so the screens change over as they would for a
// Replace.
//
// It all happens away from the upload that set it off: the upload queues
// an addition and wakes /api/snow-globe/additions, which works through
// the queue one at a time — each from the picture as the last one left
// it.

type Admin = ReturnType<typeof createAdminClient>;

const BUCKET = "media";
const FLUX_BASE = "https://api.bfl.ai";
// FLUX 3.1 Image: generating and editing in one, with the pictures it's
// given numbered in order — image 1 the scene, image 2 the upload.
const FLUX_ENDPOINT = "/v1/flux-3.1-image";
// One addition's own limits, inside the route's five minutes.
const FLUX_WAIT_MS = 200_000;
const FLUX_POLL_MS = 1_500;
// A working one older than this was cut off (its function ran out of time
// or crashed), and goes back in the queue.
const STALE_MS = 6 * 60_000;

function publicUrl(path: string) {
  return mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, path);
}

// ── Queueing ────────────────────────────────────────────────────────────

// A picture just landed in a folder: an addition for every Snow Globe whose
// inbox it is. Whether any was queued — the caller then wakes the worker
// (kickAdditions).
export async function queueAdditions(
  admin: Admin,
  folderId: string | null,
  upload: { id: string; name: string; mediaType: string },
  // Where it should go, in the uploader's words, if they said.
  request?: string | null,
): Promise<boolean> {
  if (!folderId || upload.mediaType !== "image") return false;
  const { data: globes, error } = await admin
    .from("media_items")
    .select("id")
    .eq("storage_path", "page:snowglobe")
    .eq("page_inbox_folder_id", folderId);
  if (error) {
    console.error("Couldn't look for Snow Globes to send an upload to:", error.message);
    return false;
  }
  if (!globes.length) return false;
  const { error: insertError } = await admin
    .from("snow_globe_additions")
    .insert(
      globes.map((globe) => ({
        globe_id: globe.id,
        source_id: upload.id,
        source_name: upload.name,
        request: cleanRequest(request),
      })),
    );
  if (insertError) {
    console.error("Couldn't queue a Snow Globe addition:", insertError.message);
    return false;
  }
  return true;
}

// The key the worker's route asks for: derived from the service role key,
// so it's known to the server and nobody else, with nothing more to set up.
function workerKey() {
  return createHash("sha256").update(`snow-globe-worker:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""}`).digest("hex");
}

export function workerKeyMatches(given: string | null) {
  const expected = Buffer.from(workerKey());
  const actual = Buffer.from(given ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Wakes the worker. It answers at once and carries on by itself, so this
// only waits for the answer; a failure leaves the addition queued for the
// next wake (another upload, or Try again in Edit Snow Globe).
export async function kickAdditions(origin: string) {
  try {
    const response = await fetch(`${origin}/api/snow-globe/additions`, {
      method: "POST",
      headers: { "x-worker-key": workerKey() },
    });
    if (!response.ok) console.error(`Waking the Snow Globe worker answered ${response.status}.`);
  } catch (err) {
    console.error("Couldn't wake the Snow Globe worker:", err instanceof Error ? err.message : err);
  }
}

// ── Working ─────────────────────────────────────────────────────────────

// Works through the queue until it's empty or the time's nearly up, and
// then, if any are left, wakes another worker to carry on. Safe to run
// twice at once: each addition is claimed before it's worked on, and a
// globe has only one worked on at a time — each from the picture the last
// one left, rather than several from the same picture.
export async function workAdditions(deadline: number, origin: string) {
  const admin = createAdminClient();
  await admin
    .from("snow_globe_additions")
    .update({ status: "pending", updated_at: new Date().toISOString() })
    .eq("status", "working")
    .lt("updated_at", new Date(Date.now() - STALE_MS).toISOString());

  // Room for one more: the longest an addition takes, and some.
  while (Date.now() + FLUX_WAIT_MS + 60_000 < deadline) {
    const addition = await claimNext(admin);
    if (!addition) return;
    try {
      await work(admin, addition);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong.";
      console.error(`Snow Globe addition ${addition.id} failed:`, message);
      await settle(admin, addition.id, { status: "failed", note: message });
    }
  }
  const { count } = await admin
    .from("snow_globe_additions")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  if (count) await kickAdditions(origin);
}

async function claimNext(admin: Admin): Promise<SnowGlobeAddition | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const [{ data: pending }, { data: working }] = await Promise.all([
      admin.from("snow_globe_additions").select("id, globe_id").eq("status", "pending").order("created_at").limit(50),
      admin.from("snow_globe_additions").select("globe_id").eq("status", "working"),
    ]);
    const busy = new Set((working ?? []).map((row) => row.globe_id));
    const next = (pending ?? []).find((row) => !busy.has(row.globe_id));
    if (!next) return null;
    const { data: claimed } = await admin
      .from("snow_globe_additions")
      .update({ status: "working", updated_at: new Date().toISOString() })
      .eq("id", next.id)
      .eq("status", "pending")
      .select()
      .maybeSingle();
    if (claimed) return claimed;
  }
  return null;
}

async function settle(admin: Admin, id: string, patch: Partial<SnowGlobeAddition>) {
  const { error } = await admin
    .from("snow_globe_additions")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) console.error(`Couldn't update Snow Globe addition ${id}:`, error.message);
}

async function work(admin: Admin, addition: SnowGlobeAddition) {
  const { globe, picture } = await globeAndPicture(admin, addition.globe_id);
  if (!picture) {
    throw new Error("The Snow Globe needs a picture from the library to add things to. Pick one in Edit Snow Globe, then try again.");
  }
  const { data: source } = addition.source_id
    ? await admin.from("media_items").select("storage_path, media_type").eq("id", addition.source_id).maybeSingle()
    : { data: null };
  if (!source || source.media_type !== "image") throw new Error("The uploaded picture was deleted before it could be added.");

  const prompt = instructionFor(addition.request);
  const outcome = await paint(prompt, publicUrl(picture.storage_path), publicUrl(source.storage_path));
  if (outcome.kind === "moderated") {
    await settle(admin, addition.id, { status: "declined", note: outcome.message, prompt });
    return;
  }

  const image = await fetch(outcome.url);
  if (!image.ok) throw new Error(`Couldn't fetch the finished picture from Black Forest Labs (${image.status}).`);
  const bytes = new Uint8Array(await image.arrayBuffer());
  const contentType = image.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  // The scene's own size, as asked for — read from the picture itself.
  const size = imageSize(bytes) ?? { width: picture.width, height: picture.height };
  const extension = contentType === "image/jpeg" ? ".jpg" : contentType === "image/webp" ? ".webp" : ".png";
  // A name of its own each time it's made: a remake (Change where it goes,
  // Try again) at the same address as the one before would be served from
  // the CDN's and browsers' caches as the old picture.
  const resultPath = `pages/snowglobe/${addition.id}-${randomUUID().slice(0, 8)}${extension}`;
  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(resultPath, bytes, { contentType });
  if (uploadError) throw new Error(uploadError.message);

  await settle(admin, addition.id, {
    status: "ready",
    note: null,
    prompt,
    base_path: picture.storage_path,
    base_mime: picture.mime_type,
    base_width: picture.width,
    base_height: picture.height,
    result_path: resultPath,
    result_width: size.width,
    result_height: size.height,
  });

  if (globe.page_auto_apply) await applyAddition(admin, addition.id);
}

// The globe, and the library picture it shows — the one an addition goes
// into. Null for a globe with no picture of its own from the library.
async function globeAndPicture(admin: Admin, globeId: string) {
  const { data: globe, error } = await admin
    .from("media_items")
    .select("id, storage_path, page_media_id, page_auto_apply")
    .eq("id", globeId)
    .single();
  if (error) throw new Error(error.message);
  if (globe.storage_path !== "page:snowglobe") throw new Error("That isn't the Snow Globe.");
  if (!globe.page_media_id) return { globe, picture: null };
  const { data: picture } = await admin
    .from("media_items")
    .select("id, storage_path, media_type, mime_type, width, height, size_bytes")
    .eq("id", globe.page_media_id)
    .maybeSingle();
  return { globe, picture: picture?.media_type === "image" ? picture : null };
}

// ── The instruction ──────────────────────────────────────────────────────

export function cleanRequest(request: string | null | undefined) {
  const text = request?.replace(/\s+/g, " ").trim().slice(0, MAX_REQUEST_LENGTH);
  return text || null;
}

// The uploader's words, in the instruction FLUX is given — worded the way
// Black Forest Labs' own guide to FLUX edits puts one: plain, naming the
// images by number, saying what changes and, as positively, what stays the
// same.
export function instructionFor(request: string | null) {
  // The sentence ends after the uploader's words: a full stop of their own
  // would make two.
  const where = request?.replace(/[\s.!?;,:]+$/, "");
  if (!where) {
    return "Add the main subject of image 2 to image 1 as a small figure within the scene, without image 2's background. Placement: as is appropriate in the context of image 1. Size: a person is no taller than the front door of the centre building in image 1; animals and objects are sized in the same proportion, as they would be next to that person. Redraw image 2's subject in image 1's art style, colour palette and lighting, keeping the person recognisable: the same face, hairstyle and hair colour, glasses, beard, and clothing colours and patterns as in image 2, simplified only as much as image 1's style needs. It stands on the ground in the scene's perspective, with matching shadows and a little snow on it. Keep everything else in image 1 the same: composition, framing, every other object and all colours.";
  }
  return `Add the main subject of image 2 to image 1 as a small figure within the scene, without image 2's background. Placement: ${where}. Size: a person is no taller than the front door of the centre building in image 1; animals and objects are sized in the same proportion, as they would be next to that person. Redraw it in image 1's art style, colour palette and lighting, keeping the person recognisable: the same face, hairstyle and hair colour, glasses, beard, and clothing colours and patterns as in image 2, simplified only as much as image 1's style needs. It stands on the ground in the scene's perspective, with matching shadows and a little snow on it. Keep everything else in image 1 the same: composition, framing, every other object and all colours.`;
}

// ── FLUX 3.1: the painting ───────────────────────────────────────────────

// A picture's width and height from its own first bytes, for PNG and JPEG;
// null for anything else.
function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const at = (i: number) => (bytes[i] << 8) | bytes[i + 1];
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      // A start-of-frame segment holds the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: at(i + 7), height: at(i + 5) };
      }
      i += 2 + at(i + 2);
    }
  }
  return null;
}

type Painted = { kind: "done"; url: string } | { kind: "moderated"; message: string };

async function paint(prompt: string, sceneUrl: string, photoUrl: string): Promise<Painted> {
  const key = process.env.BFL_API_KEY;
  if (!key) throw new Error("BFL_API_KEY isn't set, so FLUX can't paint the picture. Add it in Vercel and redeploy.");

  const submit = await fetch(`${FLUX_BASE}${FLUX_ENDPOINT}`, {
    method: "POST",
    headers: { "x-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      prompt,
      images: [sceneUrl, photoUrl],
      // The scene's own shape and size: a 4K picture comes back 4K.
      aspect_ratio: "match_first_image",
      resolution: "match_first_image",
      mode: "quality",
      // JPEG: a 4K PNG would be tens of megabytes for every screen to load,
      // and too big to go back in as the next addition's scene.
      output_format: "jpeg",
      safety_tolerance: 2,
    }),
  });
  if (!submit.ok) throw new Error(`Black Forest Labs didn't take the picture (${submit.status}${await errorDetail(submit)}).`);
  const task = (await submit.json()) as { id?: string; polling_url?: string };
  if (!task.id) throw new Error("Black Forest Labs didn't say where to collect the picture.");
  const pollUrl = trustedPollUrl(task.polling_url) ?? `${FLUX_BASE}/v1/get_result?id=${encodeURIComponent(task.id)}`;

  const giveUp = Date.now() + FLUX_WAIT_MS;
  while (Date.now() < giveUp) {
    await new Promise((resolve) => setTimeout(resolve, FLUX_POLL_MS));
    const poll = await fetch(pollUrl, { headers: { "x-key": key, accept: "application/json" }, redirect: "error" });
    if (poll.status === 429 || poll.status >= 500) continue;
    const result = (await poll.json().catch(() => null)) as {
      status?: string;
      result?: { sample?: string; error?: string } | null;
      details?: { error?: string } | null;
    } | null;
    switch (result?.status) {
      case "Ready":
        if (!result.result?.sample) throw new Error("Black Forest Labs finished without a picture.");
        return { kind: "done", url: result.result.sample };
      case "Request Moderated":
        return { kind: "moderated", message: "Black Forest Labs wouldn't take this picture or the instruction for it." };
      case "Content Moderated":
        return { kind: "moderated", message: "Black Forest Labs held back the picture it made." };
      case "Error":
        throw new Error(`FLUX couldn't make the picture: ${result.details?.error ?? result.result?.error ?? "no reason given"}.`);
      case "Task not found":
        throw new Error("Black Forest Labs lost track of the picture.");
      default:
        // Pending, or on its way.
        continue;
    }
  }
  throw new Error("FLUX took too long to make the picture. Try again.");
}

// The API key goes only to Black Forest Labs' own hosts — the polling
// address comes back in the answer, from whichever region took the task.
function trustedPollUrl(url: string | undefined) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === "https:" && (host === "bfl.ai" || host.endsWith(".bfl.ai")) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function errorDetail(response: Response) {
  const text = await response.text().catch(() => "");
  try {
    const body = JSON.parse(text) as { detail?: unknown };
    if (typeof body.detail === "string") return `: ${body.detail.slice(0, 200)}`;
    if (Array.isArray(body.detail)) return `: ${JSON.stringify(body.detail).slice(0, 200)}`;
  } catch {
    // Not JSON.
  }
  return "";
}

// ── Applying and undoing ─────────────────────────────────────────────────

// Puts a finished addition in: the globe's library picture now shows the
// result, and the screens follow it (see screenPages/SnowGlobe). The
// picture before is kept, for Undo. If the picture has changed since the
// addition was made — another went in first — it's made again from the
// picture as it is now rather than wiping that one out.
export async function applyAddition(admin: Admin, id: string): Promise<"applied" | "redoing"> {
  const { data: addition, error } = await admin.from("snow_globe_additions").select().eq("id", id).single();
  if (error) throw new Error(error.message);
  if (addition.status !== "ready" || !addition.result_path) throw new Error("That addition isn't ready to go in.");
  const { picture } = await globeAndPicture(admin, addition.globe_id);
  if (!picture) throw new Error("The Snow Globe has no picture from the library to put it in.");

  if (picture.storage_path !== addition.base_path) {
    await admin.storage.from(BUCKET).remove([addition.result_path]);
    await settle(admin, id, {
      status: "pending",
      note: "The picture changed since this was made, so it's being made again from the picture as it is now.",
      result_path: null,
      result_width: null,
      result_height: null,
    });
    return "redoing";
  }

  const { error: updateError } = await admin
    .from("media_items")
    .update({
      storage_path: addition.result_path,
      media_type: "image",
      mime_type: addition.result_path.endsWith(".jpg") ? "image/jpeg" : addition.result_path.endsWith(".webp") ? "image/webp" : "image/png",
      width: addition.result_width,
      height: addition.result_height,
      size_bytes: null,
    })
    .eq("id", picture.id)
    .eq("storage_path", addition.base_path);
  if (updateError) throw new Error(updateError.message);
  await settle(admin, id, { status: "applied" });
  return "applied";
}

// Takes the globe's picture back to how it was before an addition went in
// — only while that addition is still the last thing that changed it. The
// addition can then go in again.
export async function undoAddition(admin: Admin, id: string) {
  const { data: addition, error } = await admin.from("snow_globe_additions").select().eq("id", id).single();
  if (error) throw new Error(error.message);
  if (addition.status !== "applied" || !addition.base_path) throw new Error("That addition isn't in the picture.");
  const { picture } = await globeAndPicture(admin, addition.globe_id);
  if (!picture || picture.storage_path !== addition.result_path) {
    throw new Error("The picture has changed since this went in, so it can't be taken out on its own.");
  }
  const { error: updateError } = await admin
    .from("media_items")
    .update({
      storage_path: addition.base_path,
      media_type: "image",
      mime_type: addition.base_mime ?? "image/png",
      width: addition.base_width,
      height: addition.base_height,
      size_bytes: null,
    })
    .eq("id", picture.id)
    .eq("storage_path", addition.result_path);
  if (updateError) throw new Error(updateError.message);
  await settle(admin, id, { status: "ready" });
}

// Throws a finished (or failed, or declined) addition away, with its result.
export async function discardAddition(admin: Admin, id: string) {
  const { data: addition, error } = await admin.from("snow_globe_additions").select().eq("id", id).single();
  if (error) throw new Error(error.message);
  if (addition.status === "applied" || addition.status === "working") {
    throw new Error(addition.status === "applied" ? "Undo it first." : "It's being worked on right now.");
  }
  if (addition.result_path) await admin.storage.from(BUCKET).remove([addition.result_path]);
  await settle(admin, id, { status: "discarded", result_path: null });
}

// Puts an addition back in the queue to be made again — with new words,
// if they're given. Only while it isn't in the picture or on its way.
export async function retryAddition(admin: Admin, id: string, request?: string | null) {
  const { data: addition, error } = await admin.from("snow_globe_additions").select("status, result_path").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (!["ready", "failed", "declined", "discarded"].includes(addition.status)) {
    throw new Error(addition.status === "applied" ? "Take it back out first." : "It's already on its way.");
  }
  if (addition.result_path) await admin.storage.from(BUCKET).remove([addition.result_path]);
  await settle(admin, id, {
    status: "pending",
    note: null,
    result_path: null,
    result_width: null,
    result_height: null,
    ...(request !== undefined ? { request: cleanRequest(request) } : {}),
  });
}
