import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { createAdminClient } from "@/lib/supabase/admin";
import { mediaPublicUrl, type SnowGlobeAddition } from "@/types/domain";

// Snow Globe additions (0058): someone uploads a picture of a thing into
// the globe's inbox folder, and it's worked into the globe's picture.
//
// Two models share the work. Claude looks at the scene and the upload,
// says whether the upload belongs on a public screen at all, and writes
// the edit — what the thing is, where it goes, how big, in what style.
// FLUX.2 (Black Forest Labs), given the scene, the upload and Claude's
// words, paints it in. The result waits in Edit Snow Globe to be looked
// over, unless the globe takes additions as they come; applying it
// repoints the globe's library picture at the result, so the screens
// change over as they would for a Replace.
//
// It all happens away from the upload that set it off: the upload queues
// an addition and wakes /api/snow-globe/additions, which works through
// the queue one at a time — each from the picture as the last one left
// it.

type Admin = ReturnType<typeof createAdminClient>;

const BUCKET = "media";
const CLAUDE_MODEL = "claude-opus-5-5";
const FLUX_BASE = "https://api.bfl.ai";
// FLUX.2 [pro] unless BFL_MODEL names another of the family that takes the
// same request (flux-2-max, flux-2-flex).
const FLUX_MODEL = process.env.BFL_MODEL?.trim() || "flux-2-pro";
// FLUX.2's sides: at most 2048, in steps of 16, and a picture of at most
// about four megapixels.
const FLUX_MAX_SIDE = 2048;
const FLUX_MAX_PIXELS = 4_000_000;
// One addition's own limits, inside the route's five minutes.
const FLUX_WAIT_MS = 150_000;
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
    .insert(globes.map((globe) => ({ globe_id: globe.id, source_id: upload.id, source_name: upload.name })));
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

  const plan = await planAddition(publicUrl(picture.storage_path), publicUrl(source.storage_path), addition.source_name);
  if (!plan.add) {
    await settle(admin, addition.id, { status: "declined", note: plan.reason, prompt: null });
    return;
  }

  const size = fluxSize(picture.width, picture.height);
  const outcome = await paint(plan.prompt, publicUrl(picture.storage_path), publicUrl(source.storage_path), size);
  if (outcome.kind === "moderated") {
    await settle(admin, addition.id, { status: "declined", note: outcome.message, prompt: plan.prompt });
    return;
  }

  const image = await fetch(outcome.url);
  if (!image.ok) throw new Error(`Couldn't fetch the finished picture from Black Forest Labs (${image.status}).`);
  const bytes = new Uint8Array(await image.arrayBuffer());
  const contentType = image.headers.get("content-type")?.split(";")[0] || "image/png";
  const extension = contentType === "image/jpeg" ? ".jpg" : contentType === "image/webp" ? ".webp" : ".png";
  const resultPath = `pages/snowglobe/${addition.id}${extension}`;
  const { error: uploadError } = await admin.storage
    .from(BUCKET)
    .upload(resultPath, bytes, { contentType, upsert: true });
  if (uploadError) throw new Error(uploadError.message);

  await settle(admin, addition.id, {
    status: "ready",
    note: plan.reason,
    prompt: plan.prompt,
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

// ── Claude: whether, and how ─────────────────────────────────────────────

const PLAN_FORMAT = jsonSchemaOutputFormat({
  type: "object",
  properties: {
    add: { type: "boolean" },
    reason: { type: "string" },
    prompt: { type: "string" },
  },
  required: ["add", "reason", "prompt"],
  additionalProperties: false,
} as const);

const PLAN_SYSTEM = `You help run a digital "snow globe" shown on public screens at a venue. A still picture fills each screen, and animated snowflakes fall over it. People upload photos of things, and each photo is worked into the picture by an image-editing model, FLUX.2. You decide whether a photo goes in, and you write the instruction FLUX.2 follows.

You get two images: image 1 is the snow globe's current picture, image 2 is the photo someone uploaded.

Decide first. Decline a photo that shouldn't be shown in a public place: sexual content or nudity, violence or gore, hateful or extremist symbols, drugs, insults or other offensive writing, a screenshot of private information, or anything meant to mock or shame a real person. Also decline a photo with nothing in it to add (blank, too blurred to make out). Anything else goes in: objects, animals, food, toys, drawings, buildings, people.

Then write the instruction for FLUX.2, in English, as one paragraph:
- Say what to add, described concretely enough to recognise without image 2 (colours, shape, distinctive features), and say it comes from image 2. If image 2 holds several things, add its main subject only, without the photo's own background.
- Say where in image 1 it goes, at what size next to what's already there, and how it sits in the scene (on the ground, in a window, hanging from something). Choose a spot that looks natural and leaves the scene's main subject clear. Keep it within the middle 80% of the picture: the screens crop its edges.
- Say it must be redrawn to match image 1's style exactly (its medium, line, palette and level of detail) and its lighting, with shadows and any snow on it to match.
- Say everything else in image 1 stays exactly as it is: the same composition, framing and size, no new text, no border.

In "reason", tell the venue's staff in one short sentence what the photo shows and where you're putting it, or why you declined it. Leave "prompt" empty when you decline.`;

type Plan = { add: boolean; reason: string; prompt: string };

async function planAddition(sceneUrl: string, photoUrl: string, photoName: string): Promise<Plan> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY isn't set, so Claude can't look at the picture. Add it in Vercel and redeploy.");
  }
  const client = new Anthropic();
  try {
    const message = await client.beta.messages.parse({
      model: CLAUDE_MODEL,
      max_tokens: 16000,
      // A refusal on Claude's side retries on another model rather than
      // ending the addition there.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: PLAN_FORMAT },
      system: PLAN_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Image 1, the snow globe's current picture:" },
            { type: "image", source: { type: "url", url: sceneUrl } },
            { type: "text", text: `Image 2, the uploaded photo (its file name: ${JSON.stringify(photoName)}):` },
            { type: "image", source: { type: "url", url: photoUrl } },
          ],
        },
      ],
    });
    if (message.stop_reason === "refusal") {
      return { add: false, reason: "Claude wouldn't work with this picture.", prompt: "" };
    }
    const plan = message.parsed_output;
    if (!plan) throw new Error("Claude's answer couldn't be read.");
    if (plan.add && !plan.prompt.trim()) throw new Error("Claude didn't say how to add the picture.");
    return plan;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error("Anthropic didn't accept ANTHROPIC_API_KEY.");
    if (err instanceof Anthropic.RateLimitError) throw new Error("Claude is busy right now. Try again in a minute.");
    if (err instanceof Anthropic.APIError) throw new Error(`Claude couldn't look at the picture (${err.status ?? "no answer"}).`);
    throw err;
  }
}

// ── FLUX.2: the painting ─────────────────────────────────────────────────

// The size to ask for: the picture's own shape, within what FLUX.2 makes.
// A picture of unknown size is taken to be a 16:9 screen's.
function fluxSize(width: number | null, height: number | null) {
  const w = width && width > 0 ? width : 1920;
  const h = height && height > 0 ? height : 1080;
  const scale = Math.min(1, FLUX_MAX_SIDE / Math.max(w, h), Math.sqrt(FLUX_MAX_PIXELS / (w * h)));
  const step = (n: number) => Math.max(64, Math.floor((n * scale) / 16) * 16);
  return { width: step(w), height: step(h) };
}

type Painted = { kind: "done"; url: string } | { kind: "moderated"; message: string };

async function paint(
  prompt: string,
  sceneUrl: string,
  photoUrl: string,
  size: { width: number; height: number },
): Promise<Painted> {
  const key = process.env.BFL_API_KEY;
  if (!key) throw new Error("BFL_API_KEY isn't set, so FLUX can't paint the picture. Add it in Vercel and redeploy.");

  const submit = await fetch(`${FLUX_BASE}/v1/${FLUX_MODEL}`, {
    method: "POST",
    headers: { "x-key": key, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      prompt,
      input_image: sceneUrl,
      input_image_2: photoUrl,
      width: size.width,
      height: size.height,
      output_format: "png",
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

// Puts a failed or declined addition back in the queue.
export async function retryAddition(admin: Admin, id: string) {
  const { data: addition, error } = await admin.from("snow_globe_additions").select("status").eq("id", id).single();
  if (error) throw new Error(error.message);
  if (!["failed", "declined", "discarded"].includes(addition.status)) throw new Error("That addition doesn't need trying again.");
  await settle(admin, id, { status: "pending", note: null });
}
