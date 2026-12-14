"use client";

import { DndContext } from "@dnd-kit/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, CloseIcon } from "@/components/icons/PlaybackIcons";
import { GingerbreadHouse } from "@/components/screenPages/GingerbreadHouse";
import { POPUP_BLUE_BUTTON, POPUP_WHITE_BUTTON, Popup } from "@/components/ui/Popup";
import { Spinner } from "@/components/ui/Spinner";
import { clearPageImage, setPageImageFromLibrary } from "@/lib/actions/media";
import { mediaPublicUrl, type MediaItem } from "@/types/domain";
import { FileTree, useTreeLibrary, type SortDir, type SortKey } from "./FileTree";

// The picture as it's to be: as it is, one picked from the library, or the
// house.
type Picture = { kind: "keep" } | { kind: "library"; id: string } | { kind: "house" };

const NO_SELECTION = new Set<string>();

// The Snow Globe page's Edit Snow Globe, from its "⋯" in the library: the
// picture filling the globe, the snow falling over it (see
// screenPages/SnowGlobe), picked from the library's own file browser —
// pictures only — in place of the page's gingerbread house. Saving links
// the globe to it (see setPageImageFromLibrary) and tells the screens
// straight away; so does a Replace of that picture later.
export function SnowGlobeDialog({ item, open, onClose }: { item: MediaItem; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const library = useTreeLibrary();
  const [picture, setPicture] = useState<Picture>({ kind: "keep" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [target, setTarget] = useState<string | null>(null);

  // Each open starts from what's saved.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setPicture({ kind: "keep" });
      setError(null);
    }
  }

  // Pictures only: no PDFs' pages, nor a poster's images, which the tree
  // keeps inside their posters.
  const pictures = library.media.filter((media) => media.media_type === "image" && !media.deck_id);
  const picked = picture.kind === "library" ? pictures.find((media) => media.id === picture.id) : undefined;
  const linked = item.page_media_id ? library.media.find((media) => media.id === item.page_media_id) : undefined;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const failed =
        picture.kind === "library"
          ? await setPageImageFromLibrary(item.id, picture.id)
          : picture.kind === "house"
            ? await clearPageImage(item.id)
            : null;
      if (failed) {
        setError(failed);
        return;
      }
      router.refresh();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't save.";
      // A page opened before the app was last deployed calls the actions of
      // the build it came with, which are gone: only a reload brings this
      // page up to date.
      setError(
        /Server Action .* was not found/.test(message)
          ? "The app has been updated since this page was opened. Reload the page and pick the picture again."
          : message,
      );
    } finally {
      setSaving(false);
    }
  }

  // What the picture is to be, to show, and what to call it: null for the
  // house.
  const kept =
    picture.kind !== "keep"
      ? null
      : linked?.media_type === "image"
        ? linked.storage_path
        : item.page_media_id
          ? null
          : item.page_image_path;
  const shown = picked
    ? mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, picked.storage_path)
    : kept
      ? mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, kept)
      : null;
  const label = picked
    ? picked.name
    : picture.kind === "keep" && linked?.media_type === "image"
      ? linked.name
      : shown
        ? "The picture showing now"
        : "The gingerbread house";

  return (
    <Popup
      open={open}
      onOpenChange={(next) => !next && !saving && onClose()}
      title="Edit Snow Globe"
      className="h-[min(80dvh,760px)] max-w-[760px]"
      leading={
        <button type="button" onClick={onClose} disabled={saving} title="Cancel" aria-label="Cancel" className={POPUP_WHITE_BUTTON}>
          <CloseIcon className="h-5 w-5" />
        </button>
      }
      trailing={
        <button type="button" onClick={save} disabled={saving} title="Save" aria-label="Save" className={POPUP_BLUE_BUTTON}>
          {saving ? <Spinner className="h-5 w-5" /> : <CheckIcon className="h-5 w-5" />}
        </button>
      }
    >
      <div className="flex h-full min-h-0 flex-col px-1">
        {/* Above the file browser's blurred top edge, which reaches up
            over whatever's above it (as in the Playback Menu). */}
        <div className="relative z-10 -mx-5 flex flex-col gap-3 bg-surface px-5 pb-3">
        <div className="flex items-center gap-3">
          {/* A 16:9 screen, cropped as one shows it, on the globe's own
              night as the house is. */}
          <div
            className="flex h-[72px] w-[128px] shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] border border-border"
            style={{ background: "radial-gradient(ellipse at 50% 35%, #223d68 0%, #0c1830 100%)" }}
          >
            {shown ? (
              // eslint-disable-next-line @next/next/no-img-element -- a library file or the globe's own, shown as it is
              <img src={shown} alt="" className="h-full w-full object-cover" />
            ) : (
              <GingerbreadHouse className="h-[80%] w-[80%]" />
            )}
          </div>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span className="max-w-full truncate text-[14px] font-medium">{label}</span>
            {shown && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setPicture({ kind: "house" })}
                className="press-ghost text-[13px] text-accent disabled:opacity-40"
              >
                Use the gingerbread house
              </button>
            )}
          </div>
        </div>
        <p className="text-[12px] text-muted">
          Pick a picture from the library. It fills the whole screen, cropped to its shape, with the snow falling over it;
          3840 × 2160 fits a landscape 4K screen exactly. Replacing that picture in the library changes the globe too.
        </p>
        {error && <p className="text-[13px] text-danger">{error}</p>}
        </div>
        {/* The library's own tree, its rows ticked one at a time. Its
            draggables need a DndContext of their own; nothing here is
            dragged. */}
        <DndContext sensors={[]}>
          <FileTree
            className="min-h-0 flex-1"
            folders={library.folders}
            media={pictures}
            decks={[]}
            uploaders={library.uploaders}
            selectionMode
            selectedIds={picture.kind === "library" ? new Set([picture.id]) : NO_SELECTION}
            onToggleMedia={(id) =>
              setPicture((current) => (current.kind === "library" && current.id === id ? { kind: "keep" } : { kind: "library", id }))
            }
            // One picture, not a folder's worth.
            pickFolders={false}
            onToggleFolderIds={() => {}}
            uploadTargetId={target}
            onActivateFolder={setTarget}
            sortKey={sortKey}
            sortDir={sortDir}
            onToggleSort={(key) => {
              if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
              else {
                setSortKey(key);
                setSortDir("asc");
              }
            }}
            creatingIn={undefined}
            onCreatingChange={() => {}}
            dropTargetFolderId={undefined}
          />
        </DndContext>
      </div>
    </Popup>
  );
}
