"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CheckIcon, CloseIcon } from "@/components/icons/PlaybackIcons";
import { GingerbreadHouse } from "@/components/screenPages/GingerbreadHouse";
import { POPUP_BLUE_BUTTON, POPUP_WHITE_BUTTON, Popup } from "@/components/ui/Popup";
import { Spinner } from "@/components/ui/Spinner";
import { createPageImageUploadUrl, setPageImage } from "@/lib/actions/media";
import { createBrowserClient } from "@/lib/supabase/client";
import { mediaPublicUrl, type MediaItem } from "@/types/domain";

const FORM_ID = "snow-globe-edit-form";

// A picture's longest side once uploaded: a 4K screen's, since it fills
// the screen.
const PICTURE_LONG_SIDE = 3840;

// The picture as it's to be: as it is, a new one chosen, or the house.
type Picture = { kind: "keep" } | { kind: "new"; file: File; preview: string } | { kind: "house" };

// The Snow Globe page's Edit Snow Globe, from its "⋯" in the library: the
// picture filling the globe, the snow falling over it (see
// screenPages/SnowGlobe), in place of its own gingerbread house. Saving
// tells the screens straight away.
export function SnowGlobeDialog({ item, open, onClose }: { item: MediaItem; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [picture, setPicture] = useState<Picture>({ kind: "keep" });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const busy = status !== null;

  // Each open starts from what's saved.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicture({ kind: "keep" });
      setError(null);
      setStatus(null);
    }
  }

  async function save() {
    setError(null);
    try {
      if (picture.kind === "new") {
        setStatus("Uploading the picture…");
        const path = await uploadPicture(item.id, picture.file);
        setStatus("Saving…");
        await setPageImage(item.id, path);
      } else if (picture.kind === "house") {
        setStatus("Saving…");
        await setPageImage(item.id, null);
      }
      router.refresh();
      setStatus(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
      setStatus(null);
    }
  }

  // A chosen picture, shown from the file itself — the one chosen before
  // it let go of.
  function choose(file: File | undefined) {
    if (!file) return;
    if (picture.kind === "new") URL.revokeObjectURL(picture.preview);
    setPicture({ kind: "new", file, preview: URL.createObjectURL(file) });
  }

  // What the picture is to be, to show: null for the house.
  const shown =
    picture.kind === "new"
      ? picture.preview
      : picture.kind === "keep" && item.page_image_path
        ? mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, item.page_image_path)
        : null;

  return (
    <Popup
      open={open}
      onOpenChange={(next) => !next && !busy && onClose()}
      title="Edit Snow Globe"
      leading={
        <button type="button" onClick={onClose} disabled={busy} title="Cancel" aria-label="Cancel" className={POPUP_WHITE_BUTTON}>
          <CloseIcon className="h-5 w-5" />
        </button>
      }
      trailing={
        <button type="submit" form={FORM_ID} disabled={busy} title="Save" aria-label="Save" className={POPUP_BLUE_BUTTON}>
          {busy ? <Spinner className="h-5 w-5" /> : <CheckIcon className="h-5 w-5" />}
        </button>
      }
    >
      <form
        id={FORM_ID}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="flex flex-col gap-4 px-1"
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] text-muted">Picture, behind the snow</span>
          <div className="flex items-center gap-3">
            {/* A 16:9 screen, cropped as one shows it, on the globe's own
                night as the house is. */}
            <div
              className="flex h-[90px] w-[160px] shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] border border-border"
              style={{ background: "radial-gradient(ellipse at 50% 35%, #223d68 0%, #0c1830 100%)" }}
            >
              {shown ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local preview or the stored one, shown as it is
                <img src={shown} alt="" className="h-full w-full object-cover" />
              ) : (
                <GingerbreadHouse className="h-[80%] w-[80%]" />
              )}
            </div>
            <div className="flex flex-col items-start gap-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
                className="press-ghost text-[13px] text-accent disabled:opacity-40"
              >
                {shown ? "Replace…" : "Upload…"}
              </button>
              {shown && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPicture({ kind: "house" })}
                  className="press-ghost text-[13px] text-accent disabled:opacity-40"
                >
                  Use the gingerbread house
                </button>
              )}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </div>
        {error && <p className="text-[13px] text-danger">{error}</p>}
        <p className="text-[12px] text-muted">
          {status ??
            "Fills the whole screen, cropped to its shape, with the snow falling over it. 3840 × 2160 fits a landscape 4K screen exactly."}
        </p>
      </form>
    </Popup>
  );
}

// The chosen picture, no longer than it needs to be and kept see-through
// where it was (the night shows through), into the media bucket. WebP where the browser can write it
// (Safari can't), PNG where not. Returns where it went.
async function uploadPicture(id: string, file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  let blob: Blob | null;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, PICTURE_LONG_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(Math.round(image.naturalWidth * scale), 1);
    canvas.height = Math.max(Math.round(image.naturalHeight * scale), 1);
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
  } catch {
    throw new Error("That picture couldn't be read.");
  } finally {
    URL.revokeObjectURL(url);
  }
  if (!blob) throw new Error("That picture couldn't be read.");
  const extension = blob.type === "image/webp" ? ".webp" : ".png";
  const slot = await createPageImageUploadUrl(id, extension);
  const { error } = await createBrowserClient()
    .storage.from("media")
    .uploadToSignedUrl(slot.storagePath, slot.token, blob, { contentType: blob.type || "image/png" });
  if (error) throw new Error(error.message);
  return slot.storagePath;
}
