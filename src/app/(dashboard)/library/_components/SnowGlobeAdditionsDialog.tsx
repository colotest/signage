"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { MAX_REQUEST_LENGTH } from "@/lib/snowGlobe/limits";
import { CheckIcon } from "@/components/icons/PlaybackIcons";
import { POPUP_BLUE_BUTTON, Popup } from "@/components/ui/Popup";
import { Spinner } from "@/components/ui/Spinner";
import { Switch } from "@/components/ui/Switch";
import { changeSnowGlobeAddition, setSnowGlobeInbox } from "@/lib/actions/media";
import { createBrowserClient } from "@/lib/supabase/client";
import { mediaPublicUrl, type Folder, type MediaItem, type SnowGlobeAddition } from "@/types/domain";
import { useTreeLibrary } from "./FileTree";

// How many to show: the newest, besides any still on their way.
const SHOWN = 30;

const STATUS_LABEL: Record<SnowGlobeAddition["status"], string> = {
  pending: "Waiting its turn",
  working: "FLUX is painting it in…",
  ready: "Ready to go in",
  applied: "In the picture",
  declined: "Not added",
  failed: "Something went wrong",
  discarded: "Discarded",
};

// The Snow Globe's additions, from its "⋯" in the library: which folder's
// pictures are worked into its scene (see lib/snowGlobe/additions), whether
// they go in without being looked over, and each one on its way — followed
// live, from upload to finished — to put in, take back out or throw away.
export function SnowGlobeAdditionsDialog({ item, open, onClose }: { item: MediaItem; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const library = useTreeLibrary();
  const [folderId, setFolderId] = useState(item.page_inbox_folder_id);
  const [autoApply, setAutoApply] = useState(item.page_auto_apply);
  const [additions, setAdditions] = useState<SnowGlobeAddition[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Each open starts from what's saved.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFolderId(item.page_inbox_folder_id);
      setAutoApply(item.page_auto_apply);
      setError(null);
    }
  }

  useEffect(() => {
    if (!open) return;
    const supabase = createBrowserClient();
    let live = true;
    const load = async () => {
      const { data, error: loadError } = await supabase
        .from("snow_globe_additions")
        .select()
        .eq("globe_id", item.id)
        .neq("status", "discarded")
        .order("created_at", { ascending: false })
        .limit(SHOWN);
      if (!live) return;
      if (loadError) setError(loadError.message);
      else setAdditions(data);
    };
    load();
    const channel = supabase
      .channel(`snowglobe-additions:${item.id}:${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "snow_globe_additions", filter: `globe_id=eq.${item.id}` },
        load,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load();
      });
    return () => {
      live = false;
      supabase.removeChannel(channel);
    };
  }, [open, item.id]);

  const folderOptions = useMemo(() => folderPaths(library.folders), [library.folders]);
  const uploads = useMemo(() => new Map(library.media.map((media) => [media.id, media])), [library.media]);
  // Only the last one in can be taken out on its own.
  const lastApplied = additions?.find((addition) => addition.status === "applied")?.id;

  async function saveInbox(next: { folderId: string | null; autoApply: boolean }) {
    setFolderId(next.folderId);
    setAutoApply(next.autoApply);
    setBusy("inbox");
    setError(null);
    const failed = await setSnowGlobeInbox(item.id, next).catch(reloadMessage);
    setBusy(null);
    if (failed) {
      setError(failed);
      setFolderId(item.page_inbox_folder_id);
      setAutoApply(item.page_auto_apply);
    } else {
      router.refresh();
    }
  }

  async function change(additionId: string, kind: "apply" | "undo" | "discard" | "retry", request?: string) {
    setBusy(additionId);
    setError(null);
    const failed = await changeSnowGlobeAddition(item.id, additionId, kind, request).catch(reloadMessage);
    setBusy(null);
    if (failed) setError(failed);
    else router.refresh();
  }

  return (
    <Popup
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Snow Globe Additions"
      className="h-[min(85dvh,820px)] max-w-[640px]"
      trailing={
        <button type="button" onClick={onClose} title="Done" aria-label="Done" className={POPUP_BLUE_BUTTON}>
          <CheckIcon className="h-5 w-5" />
        </button>
      }
    >
      <div className="flex h-full min-h-0 flex-col gap-4 px-1 pb-4">
        <div className="flex flex-col gap-3">
          <p className="text-[12px] text-muted">
            Pictures uploaded into the folder below are painted into the Snow Globe&apos;s picture by FLUX, where the
            uploader asked. Hand out the folder&apos;s upload link (from its ⋯ menu): its page then asks where each picture
            should go.
          </p>
          <label className="flex items-center justify-between gap-3 text-[14px]">
            <span>Folder</span>
            <span className="relative w-[60%]">
              <select
                value={folderId ?? ""}
                disabled={busy === "inbox"}
                onChange={(e) => saveInbox({ folderId: e.target.value || null, autoApply })}
                className="w-full appearance-none rounded-[var(--radius-sm)] border border-border bg-transparent py-1.5 pl-2.5 pr-7 text-[13px] text-foreground outline-none focus:ring-1 focus:ring-accent disabled:opacity-50"
              >
                <option value="">None, additions are off</option>
                {folderOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.path}
                  </option>
                ))}
              </select>
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              >
                <polyline points="6 9 12 15 18 9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </label>
          <div className="flex items-center justify-between gap-3 text-[14px]">
            <span className="flex flex-col">
              <span>Put them in without asking</span>
              <span className="text-[12px] text-muted">
                Otherwise each one waits here for you to look it over. Without asking, only FLUX&apos;s own filter stands
                between an upload and the screens.
              </span>
            </span>
            <Switch
              checked={autoApply}
              disabled={busy === "inbox" || !folderId}
              onChange={(checked) => saveInbox({ folderId, autoApply: checked })}
              label="Put them in without asking"
            />
          </div>
          {error && <p className="text-[13px] text-danger">{error}</p>}
        </div>

        <div className="-mx-5 min-h-0 flex-1 overflow-y-auto border-t border-border px-5 pt-3">
          {additions === null ? (
            <div className="flex justify-center py-8">
              <Spinner className="h-5 w-5" />
            </div>
          ) : additions.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">
              {folderId ? "Nothing has been sent yet." : "Pick a folder to start taking pictures."}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {additions.map((addition) => (
                <AdditionRow
                  key={addition.id}
                  addition={addition}
                  upload={addition.source_id ? uploads.get(addition.source_id) : undefined}
                  busy={busy === addition.id}
                  undoable={addition.id === lastApplied}
                  onChange={(kind, request) => change(addition.id, kind, request)}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </Popup>
  );
}

function AdditionRow({
  addition,
  upload,
  busy,
  undoable,
  onChange,
}: {
  addition: SnowGlobeAddition;
  upload: MediaItem | undefined;
  busy: boolean;
  undoable: boolean;
  onChange: (kind: "apply" | "undo" | "discard" | "retry", request?: string) => void;
}) {
  // Changing where it goes, and making it again.
  const [rewording, setRewording] = useState<string | null>(null);
  const url = (path: string) => mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, path);
  const result = addition.result_path ? url(addition.result_path) : null;
  const inProgress = addition.status === "pending" || addition.status === "working";
  const button =
    "press-ghost rounded-full border border-border px-3 py-1 text-[12px] font-medium disabled:opacity-40";

  return (
    <li className="flex gap-3 rounded-[var(--radius-md)] border border-border p-2.5">
      {/* What was sent, and what became of the scene. */}
      <div className="flex shrink-0 gap-1.5">
        <Thumb src={upload?.media_type === "image" ? url(upload.storage_path) : null} className="h-[72px] w-[72px]" />
        {(result || inProgress) && (
          <a
            href={result ?? undefined}
            target="_blank"
            rel="noreferrer"
            title={result ? "Open the finished picture" : undefined}
            className="block"
          >
            <Thumb src={result} className="h-[72px] w-[128px]" spinning={inProgress} />
          </a>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[13px] font-medium">{addition.source_name}</span>
        <span className="text-[12px] text-muted">
          {STATUS_LABEL[addition.status]} · {new Date(addition.created_at).toLocaleString()}
        </span>
        <span className="text-[12px] leading-snug">
          {addition.request ? <>Asked for: &ldquo;{addition.request}&rdquo;</> : <span className="text-muted">No place given</span>}
        </span>
        {addition.note && <span className="text-[12px] leading-snug">{addition.note}</span>}
        {rewording !== null && (
          <form
            className="mt-1 flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              onChange("retry", rewording);
              setRewording(null);
            }}
          >
            <input
              type="text"
              autoFocus
              value={rewording}
              maxLength={MAX_REQUEST_LENGTH}
              onChange={(e) => setRewording(e.target.value)}
              placeholder="Where it goes, e.g. on the roof"
              className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-border bg-transparent px-2 py-1 text-[12px] outline-none focus:ring-1 focus:ring-accent"
            />
            <button type="submit" disabled={busy} className={`${button} text-accent`}>
              Make it again
            </button>
            <button type="button" onClick={() => setRewording(null)} className={button}>
              Cancel
            </button>
          </form>
        )}
        <div className="mt-1 flex flex-wrap gap-1.5">
          {addition.status === "ready" && (
            <button type="button" disabled={busy} onClick={() => onChange("apply")} className={`${button} text-accent`}>
              Put it in
            </button>
          )}
          {addition.status === "applied" && undoable && (
            <button type="button" disabled={busy} onClick={() => onChange("undo")} className={button}>
              Take it back out
            </button>
          )}
          {(addition.status === "failed" || addition.status === "declined") && (
            <button type="button" disabled={busy} onClick={() => onChange("retry")} className={button}>
              Try again
            </button>
          )}
          {(addition.status === "ready" || addition.status === "failed" || addition.status === "declined") &&
            rewording === null && (
              <button type="button" disabled={busy} onClick={() => setRewording(addition.request ?? "")} className={button}>
                Change where it goes
              </button>
            )}
          {(addition.status === "ready" || addition.status === "failed" || addition.status === "declined") && (
            <button type="button" disabled={busy} onClick={() => onChange("discard")} className={`${button} text-danger`}>
              Discard
            </button>
          )}
          {busy && <Spinner className="h-4 w-4 self-center" />}
        </div>
      </div>
    </li>
  );
}

function Thumb({ src, className, spinning }: { src: string | null; className: string; spinning?: boolean }) {
  return (
    <div
      className={`flex items-center justify-center overflow-hidden rounded-[var(--radius-sm)] border border-border bg-black/[.04] dark:bg-white/[.06] ${className}`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a storage object, shown as it is
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : spinning ? (
        <Spinner className="h-4 w-4" />
      ) : null}
    </div>
  );
}

// Every folder by its path from the top, in order.
function folderPaths(folders: Folder[]) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const path = (folder: Folder, seen = new Set<string>()): string => {
    const parent = folder.parent_id ? byId.get(folder.parent_id) : undefined;
    if (!parent || seen.has(parent.id)) return folder.name;
    seen.add(folder.id);
    return `${path(parent, seen)} / ${folder.name}`;
  };
  return folders
    .map((folder) => ({ id: folder.id, path: path(folder) }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: "base" }));
}

// A page opened before the app was last deployed calls the actions of the
// build it came with, which are gone (see SnowGlobeDialog).
function reloadMessage(err: unknown) {
  const message = err instanceof Error ? err.message : "Couldn't save.";
  return /Server Action .* was not found/.test(message)
    ? "The app has been updated since this page was opened. Reload the page and try again."
    : message;
}
