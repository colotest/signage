"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { Menu } from "@/components/ui/Menu";
import { MediaThumbSlot } from "@/components/MediaThumb";
import { InlineRename } from "@/components/InlineRename";
import { ScrollWindow } from "@/components/ScrollWindow";
import { CheckIcon, OpenInIcon } from "@/components/icons/PlaybackIcons";
import { cn } from "@/lib/utils/cn";
import { formatBytes, formatResolutionAndDuration, kindLabel } from "@/lib/utils/format";
import { createFolder, deleteFolder, renameFolder } from "@/lib/actions/folders";
import { createUploadLink, revokeUploadLink } from "@/lib/actions/uploadLinks";
import { deleteMediaItem, moveMediaItem } from "@/lib/actions/media";
import { deleteDeck, moveDeck, renameDeck } from "@/lib/actions/decks";
import { deletePoster, movePoster } from "@/lib/actions/posters";
import { animateEntrance, removeWithAnimation } from "@/lib/animation/listMotion";
import { useFlipRows } from "@/lib/animation/useFlipRows";
import { mediaPublicUrl, type DeckWithPages, type Folder, type MediaItem, type PosterWithParts } from "@/types/domain";
import { RenameableTitle } from "./RenameableTitle";
import { RoleDot, RoleDots } from "@/components/RoleDot";
import { canEditOwned, canRestrictOwned } from "@/lib/auth/access";
import { useViewer } from "@/lib/auth/ViewerContext";
import { setEditRole } from "@/lib/actions/restrictions";
import { ReplaceMediaButton } from "./ReplaceMediaButton";
import { ReplaceDeckButton } from "./ReplaceDeckButton";
import { KulturPosterButton } from "./KulturPosterButton";
import { PosterTextDialog } from "./PosterTextDialog";
import { WebsiteDialog } from "./WebsiteDialog";
import { SnowGlobeAdditionsDialog } from "./SnowGlobeAdditionsDialog";
import { SnowGlobeDialog } from "./SnowGlobeDialog";
import { POSTER_PART_LABELS, posterPartFileName } from "@/lib/posters";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;

type Router = ReturnType<typeof useRouter>;

// Folder id → upload link token (see 0024_folder_upload_links.sql). Null
// where the tree is only a file picker, which then shows no link controls.
const UploadLinksContext = createContext<Record<string, string> | null>(null);

// The library the tree was given, for a row's own dialog that picks from
// it with a tree of its own (Edit Snow Globe).
export type TreeLibrary = { folders: Folder[]; media: MediaItem[]; uploaders: Record<string, string> };
const TreeLibraryContext = createContext<TreeLibrary>({ folders: [], media: [], uploaders: {} });
export function useTreeLibrary() {
  return useContext(TreeLibraryContext);
}

// Whether a folder can be ticked, for all it holds, in selection mode —
// not where one file is picked (see pickFolders).
const FolderPickingContext = createContext(true);
type FolderNode = Folder & { children: FolderNode[]; files: MediaItem[]; decks: DeckWithPages[]; posters: PosterWithParts[] };

function buildTree(folders: Folder[], media: MediaItem[], decks: DeckWithPages[], posters: PosterWithParts[]) {
  const nodeById = new Map<string, FolderNode>();
  for (const f of folders) nodeById.set(f.id, { ...f, children: [], files: [], decks: [], posters: [] });
  const roots: FolderNode[] = [];
  for (const f of folders) {
    const node = nodeById.get(f.id)!;
    const parent = f.parent_id ? nodeById.get(f.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const rootFiles: MediaItem[] = [];
  for (const m of media) {
    // A PDF's pages are listed inside their deck, never loose among the
    // files — the deck is the thing that lives in a folder.
    if (m.deck_id) continue;
    // Nor a poster's images, which are listed inside their poster.
    if (m.poster_id) continue;
    const parent = m.folder_id ? nodeById.get(m.folder_id) : undefined;
    if (parent) parent.files.push(m);
    else rootFiles.push(m);
  }
  const rootDecks: DeckWithPages[] = [];
  for (const deck of decks) {
    // A poster's A1 PDF likewise.
    if (deck.poster_id) continue;
    const parent = deck.folder_id ? nodeById.get(deck.folder_id) : undefined;
    if (parent) parent.decks.push(deck);
    else rootDecks.push(deck);
  }
  const rootPosters: PosterWithParts[] = [];
  for (const poster of posters) {
    const parent = poster.folder_id ? nodeById.get(poster.folder_id) : undefined;
    if (parent) parent.posters.push(poster);
    else rootPosters.push(poster);
  }
  return { roots, rootFiles, rootDecks, rootPosters, nodeById };
}

// Keeps what the query names: a file or deck whose name matches, and a
// folder that either matches itself — in which case its whole contents come
// with it, since that's the folder you asked for — or still holds something
// that does. Everything else drops out, and whatever's left is shown
// expanded (see searching below), so a match buried three folders deep is
// on screen rather than behind a chevron.
function matchesQuery(name: string, query: string) {
  return name.toLowerCase().includes(query);
}

function filterNode(node: FolderNode, query: string): FolderNode | null {
  if (matchesQuery(node.name, query)) return node;

  const children = node.children.flatMap((child) => {
    const kept = filterNode(child, query);
    return kept ? [kept] : [];
  });
  const files = node.files.filter((file) => matchesQuery(file.name, query));
  const decks = node.decks.filter((deck) => matchesQuery(deck.name, query));
  const posters = node.posters.filter((poster) => matchesQuery(poster.name, query));
  if (children.length === 0 && files.length === 0 && decks.length === 0 && posters.length === 0) return null;
  return { ...node, children, files, decks, posters };
}

// Everything a folder holds, deck pages included and in page order — what
// ticking a folder's own checkbox selects. Of a poster, its two images.
function collectMediaIds(node: FolderNode): string[] {
  return [
    ...node.files.map((f) => f.id),
    ...node.posters.flatMap(posterImageIds),
    ...node.decks.flatMap((deck) => deck.pages.map((page) => page.id)),
    ...node.children.flatMap(collectMediaIds),
  ];
}

function posterImageIds(poster: PosterWithParts) {
  return [poster.screen, poster.newsletter].flatMap((image) => (image ? [image.id] : []));
}

export type SortKey = "name" | "kind" | "resolution" | "uploader" | "size" | "date";
export type SortDir = "asc" | "desc";

type Uploaded = Pick<MediaItem, "uploaded_by" | "uploaded_via_link" | "upload_link_folder_id">;

// What every row's Uploaded By needs, without threading it through each
// level of the tree: user id → short name (see fetchUploaderNames), and
// folder id → name, for files that came in through a folder's upload link.
type UploaderNames = { users: Record<string, string>; folders: Map<string, string> };
const NO_UPLOADERS: Record<string, string> = {};
const NO_POSTERS: PosterWithParts[] = [];
const UploadersContext = createContext<UploaderNames>({ users: {}, folders: new Map() });

// A link upload reads as the shared folder it came in through ("Menus 🔗"),
// or just "Upload link" if that folder has since been deleted.
function uploaderLabel(item: Uploaded, names: UploaderNames): string {
  if (item.uploaded_via_link) {
    const folder = item.upload_link_folder_id && names.folders.get(item.upload_link_folder_id);
    return folder ? `${folder} 🔗` : "Upload link";
  }
  return (item.uploaded_by && names.users[item.uploaded_by]) || "";
}

function useUploaderLabel(item: Uploaded): string {
  return uploaderLabel(item, useContext(UploadersContext));
}

function useCreatorLabel(folder: Folder): string {
  const { users } = useContext(UploadersContext);
  return (folder.created_by && users[folder.created_by]) || "";
}

function sortValue(item: MediaItem, key: SortKey, uploaders: UploaderNames): string | number {
  switch (key) {
    case "name":
      return item.name.toLowerCase();
    case "kind":
      return kindLabel(item);
    case "resolution":
      // One column now: by pixel count, then by length among equals.
      return (item.width ?? 0) * (item.height ?? 0) * 1e6 + (item.duration_seconds ?? 0);
    case "uploader":
      return uploaderLabel(item, uploaders).toLowerCase();
    case "size":
      return item.size_bytes ?? -1;
    case "date":
      return new Date(item.created_at).getTime();
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function FileTree({
  className,
  folders,
  media,
  decks,
  posters = NO_POSTERS,
  selectionMode,
  selectedIds,
  onToggleMedia,
  onToggleFolderIds,
  uploadTargetId,
  onActivateFolder,
  sortKey,
  sortDir,
  onToggleSort,
  search = "",
  creatingIn,
  onCreatingChange,
  onUploadFiles,
  dropTargetFolderId,
  uploadLinks,
  uploaders = NO_UPLOADERS,
  pickFolders = true,
}: {
  className?: string;
  folders: Folder[];
  media: MediaItem[];
  decks: DeckWithPages[];
  posters?: PosterWithParts[];
  selectionMode: boolean;
  selectedIds: Set<string>;
  onToggleMedia: (id: string) => void;
  onToggleFolderIds: (ids: string[], select: boolean) => void;
  uploadTargetId: string | null;
  onActivateFolder: (id: string | null) => void;
  sortKey: SortKey;
  sortDir: SortDir;
  onToggleSort: (key: SortKey) => void;
  // What the header's search field holds, if anything — the list shows
  // only what matches it.
  search?: string;
  creatingIn: string | null | undefined;
  onCreatingChange: (id: string | null | undefined) => void;
  // Left out where the tree is only ever a file picker (the dashboard's
  // Playback Menu) — OS file drops are then ignored instead of showing an
  // upload overlay that leads nowhere.
  onUploadFiles?: (files: FileList) => void;
  // Owned by LibraryView now — a single DndContext up there is what lets a
  // file be dragged out of this tree and dropped onto a playlist, which a
  // DndContext scoped to this component alone could never see.
  dropTargetFolderId: string | null | undefined;
  // Left out in the Playback Menu, like onUploadFiles.
  uploadLinks?: Record<string, string>;
  // User id → short name, for Uploaded By.
  uploaders?: Record<string, string>;
  // False where only one file is picked (Edit Snow Globe): folders then
  // have no checkbox, and are only opened.
  pickFolders?: boolean;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Rows slide to wherever the current sort puts them — a folder just
  // created lands in its place rather than appearing there, and everything
  // it displaces moves with it. createdFolderId marks that one row as an
  // arrival, so it opens its own space instead of simply being there.
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const [createdFolderId, setCreatedFolderId] = useState<string | null>(null);
  useFlipRows(rowsRef, createdFolderId);

  // Dropped again once that row has had its arrival: it only applies to the
  // render the folder first appears in, and a lingering id would replay the
  // animation the next time the row happened to remount — collapsing and
  // reopening the folder it sits in, say.
  function markCreatedFolder(folderId: string) {
    setCreatedFolderId(folderId);
    window.setTimeout(() => setCreatedFolderId((current) => (current === folderId ? null : current)), 1000);
  }

  // OS-level file drag (from the desktop, a Finder window, etc.) — entirely
  // separate machinery from the dnd-kit drag above (native DragEvents vs.
  // synthetic pointer tracking), so the two can't interfere with each
  // other. dragCounterRef, not the boolean alone, is what survives
  // dragenter/dragleave firing on every child element as the pointer moves
  // across nested rows — only going back to 0 means the pointer actually
  // left the whole list, not just one row for another.
  const [isDraggingOsFile, setIsDraggingOsFile] = useState(false);
  const dragCounterRef = useRef(0);
  const uploadTargetFolderName = folders.find((f) => f.id === uploadTargetId)?.name ?? "Root";

  function handleNativeDragEnter(e: React.DragEvent) {
    if (!onUploadFiles || !e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingOsFile(true);
  }

  function handleNativeDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
  }

  function handleNativeDragLeave(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes("Files")) return;
    dragCounterRef.current = Math.max(dragCounterRef.current - 1, 0);
    if (dragCounterRef.current === 0) setIsDraggingOsFile(false);
  }

  function handleNativeDrop(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingOsFile(false);
    if (e.dataTransfer.files.length > 0) onUploadFiles?.(e.dataTransfer.files);
  }

  const uploaderNames = useMemo<UploaderNames>(
    () => ({ users: uploaders, folders: new Map(folders.map((f) => [f.id, f.name])) }),
    [uploaders, folders],
  );
  const treeLibrary = useMemo<TreeLibrary>(() => ({ folders, media, uploaders }), [folders, media, uploaders]);
  const query = search.trim().toLowerCase();
  const searching = query.length > 0;
  const { roots, rootFiles, rootDecks, rootPosters } = useMemo(() => {
    const tree = buildTree(folders, media, decks, posters);
    if (!query) return tree;
    return {
      ...tree,
      roots: tree.roots.flatMap((node) => {
        const kept = filterNode(node, query);
        return kept ? [kept] : [];
      }),
      rootFiles: tree.rootFiles.filter((file) => matchesQuery(file.name, query)),
      rootDecks: tree.rootDecks.filter((deck) => matchesQuery(deck.name, query)),
      rootPosters: tree.rootPosters.filter((poster) => matchesQuery(poster.name, query)),
    };
  }, [folders, media, decks, posters, query]);

  // While searching every folder left standing is open: what's left is the
  // matches themselves, and they're no use shut away.
  const shownExpanded = useMemo(() => {
    if (!searching) return expanded;
    const open = new Set<string>();
    const walk = (nodes: FolderNode[]) => {
      for (const node of nodes) {
        open.add(node.id);
        walk(node.children);
      }
    };
    walk(roots);
    return open;
  }, [searching, expanded, roots]);

  function sortFiles(items: MediaItem[]) {
    const copy = [...items];
    copy.sort((a, b) => {
      const av = sortValue(a, sortKey, uploaderNames);
      const bv = sortValue(b, sortKey, uploaderNames);
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }

  function sortFolders(nodes: FolderNode[]) {
    return [...nodes].sort((a, b) => a.name.localeCompare(b.name));
  }

  // Decks sort by the columns they actually have — name, uploader, size,
  // date — and
  // fall back to name for the ones they don't (a deck has no single
  // resolution or duration of its own).
  function sortDecks(items: DeckWithPages[]) {
    const copy = [...items];
    copy.sort((a, b) => {
      const value = (deck: DeckWithPages): string | number => {
        if (sortKey === "size") return deck.size_bytes ?? -1;
        if (sortKey === "date") return new Date(deck.created_at).getTime();
        if (sortKey === "uploader") return uploaderLabel(deck, uploaderNames).toLowerCase();
        return deck.name.toLowerCase();
      };
      const av = value(a);
      const bv = value(b);
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }

  // Posters likewise: by name, uploader, their files' size together or
  // date, and by name for the columns they don't have.
  // Posters with a date (an event's, a month's title page) as a programme,
  // in date order whatever the sort, each month's title page just before
  // its events; the rest (made by hand) after them, sorted as the list is.
  function sortPosters(items: PosterWithParts[]) {
    const copy = [...items];
    copy.sort((a, b) => {
      if (a.starts_at || b.starts_at) {
        if (!a.starts_at) return 1;
        if (!b.starts_at) return -1;
        return a.starts_at.localeCompare(b.starts_at);
      }
      const value = (poster: PosterWithParts): string | number => {
        if (sortKey === "size") return posterSize(poster);
        if (sortKey === "date") return new Date(poster.created_at).getTime();
        if (sortKey === "uploader") return uploaderLabel(posterUploaded(poster), uploaderNames).toLowerCase();
        return poster.name.toLowerCase();
      };
      const av = value(a);
      const bv = value(b);
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }

  function toggleExpanded(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Creating a subfolder expands its parent so the new inline input is
  // actually visible where it lands.
  function startCreatingIn(id: string | null) {
    onCreatingChange(id);
    if (id) setExpanded((c) => new Set(c).add(id));
  }

  // A row click steps a folder through open → targeted → closed: a
  // collapsed folder expands and becomes the upload target; an expanded one
  // that isn't the target just becomes it (rather than collapsing out from
  // under the click); only clicking the current target collapses it again,
  // handing the target back to its parent (or Root) rather than leaving a
  // now-collapsed, no-longer-visible folder as the target.
  function handleFolderRowClick(folder: FolderNode) {
    const isExpanded = expanded.has(folder.id);
    if (!isExpanded) {
      toggleExpanded(folder.id);
      onActivateFolder(folder.id);
    } else if (uploadTargetId !== folder.id) {
      onActivateFolder(folder.id);
    } else {
      toggleExpanded(folder.id);
      onActivateFolder(folder.parent_id);
    }
  }

  // The chevron stays a plain open/close toggle — expanding still targets
  // the folder, collapsing hands the target back to its parent.
  function handleFolderChevronClick(folder: FolderNode) {
    const wasExpanded = expanded.has(folder.id);
    toggleExpanded(folder.id);
    onActivateFolder(wasExpanded ? folder.parent_id : folder.id);
  }

  if (roots.length === 0 && rootFiles.length === 0 && rootDecks.length === 0 && rootPosters.length === 0) {
    return (
      <div
        onDragEnter={handleNativeDragEnter}
        onDragOver={handleNativeDragOver}
        onDragLeave={handleNativeDragLeave}
        onDrop={handleNativeDrop}
        className={cn(
          "relative flex flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-border py-16 text-center",
          className,
        )}
      >
        <p className="text-[17px] font-medium">{searching ? "Nothing found" : "No files here"}</p>
        <p className="text-sm text-muted">
          {searching
            ? `No file or folder matches “${search.trim()}”.`
            : "Upload images, videos, or PDFs, or create a folder to get started."}
        </p>
        {isDraggingOsFile && <UploadDropOverlay folderName={uploadTargetFolderName} />}
      </div>
    );
  }

  return (
    <TreeLibraryContext.Provider value={treeLibrary}>
    <FolderPickingContext.Provider value={pickFolders}>
    <UploadLinksContext.Provider value={uploadLinks ?? null}>
    <UploadersContext.Provider value={uploaderNames}>
      {/* -mx-5 bleeds this whole section — the list and its sort bar — out
          of the page's own left/right inset to reach the screen edges for
          more row width. Its list reaches up under the Media title row
          (which needs its own relative z-10 to stay on top) and down into
          the gap above the next list, by the presets' tucks (see
          ScrollWindow). The bottom one ("plain") stays shallow: a list's own
          background wash paints over whatever is behind it, and reaching
          deeper put the playlists list's wash straight over these rows as
          they faded, cutting them off dead — a title can layer itself above
          a neighbouring list's edge, another list's rows can't. */}
      <div
        onDragEnter={handleNativeDragEnter}
        onDragOver={handleNativeDragOver}
        onDragLeave={handleNativeDragLeave}
        onDrop={handleNativeDrop}
        // @container: the desktop columns below show by how wide the tree
        // itself is, not the screen — the Playback Menu's popup is far
        // narrower than the Library page on the same screen.
        className={cn("@container relative -mx-5 flex min-h-0 flex-col", className)}
      >
        {/* The list's window: under the Media title at the top, the next
            list (or the Playback Menu's Now Playing) right below — see
            ScrollWindow. On desktop the sort bar overlays its top edge, so
            the first row starts that much lower there (the tuck, 12px, and
            the bar's own 40px).

            overflow-x-hidden (not scroll) is the point — file details and
            row actions live behind the "⋯" menu precisely so a narrow row
            never needs to scroll sideways to reach them. */}
        <ScrollWindow
          top="title"
          bottom="plain"
          className="flex-1 sm:[--edge-top-clear:calc(var(--edge-top-tuck)+52px)]"
          scrollerClassName="select-none overflow-x-hidden"
          scrollerStyle={{ WebkitTouchCallout: "none" }}
          overlay={
            <>
            {/* Desktop-only sort bar — absolutely positioned so it overlays
                the blur/fade zone instead of taking its own row above it,
                which used to leave a visible gap (its own height, plus the
                list's separate pt-10 fade reservation below that) between it
                and the first real row. Its own (translucent, blurred)
                background is what lets it sit on top of the fade zone and
                still read — thinned further here so the rows passing behind
                it stay visible through it. 12px below the Media title:
                past the reach this window takes up under the title (its
                tuck), plus one of its own font sizes, with the window's
                desktop clear (below) matching so the first row still
                clears it.
                Hidden on mobile — the mobile equivalent is the round "⋯" sort
                button next to the Upload pill (LibraryView). */}
            <div className="hidden absolute inset-x-0 top-[calc(var(--edge-top-tuck)+12px)] z-10 items-center gap-2 border-b border-border bg-[var(--surface-elevated)]/65 px-4 py-2 text-[14px] text-muted backdrop-blur-xl sm:flex">
              <SortButton label="Name" sortKey="name" active={sortKey} dir={sortDir} onClick={onToggleSort} className="flex-1" />
              <SortButton
                label="Kind"
                sortKey="kind"
                active={sortKey}
                dir={sortDir}
                onClick={onToggleSort}
                className="hidden w-28 shrink-0 @3xl:inline-flex"
              />
              <SortButton
                label="Resolution & Duration"
                sortKey="resolution"
                active={sortKey}
                dir={sortDir}
                onClick={onToggleSort}
                className="hidden w-44 shrink-0 @3xl:inline-flex"
              />
              <SortButton
                label="Uploaded By"
                sortKey="uploader"
                active={sortKey}
                dir={sortDir}
                onClick={onToggleSort}
                className="hidden w-28 shrink-0 @5xl:inline-flex"
              />
              <SortButton
                label="Size"
                sortKey="size"
                active={sortKey}
                dir={sortDir}
                onClick={onToggleSort}
                className="hidden w-20 shrink-0 @3xl:inline-flex"
              />
              <SortButton
                label="Date Added"
                sortKey="date"
                active={sortKey}
                dir={sortDir}
                onClick={onToggleSort}
                className="hidden w-40 shrink-0 @5xl:inline-flex"
              />
              {/* Over the rows' "⋯" menu (28px), whichever columns show. */}
              <span aria-hidden className="w-7 shrink-0" />
            </div>
            </>
          }
        >
          <div ref={rowsRef}>
            {/* Its trigger sits up beside Upload on desktop, and in the
                "⋯" menu on mobile (both LibraryView) — so the field
                belongs at the top of the list, where pressing either one
                leaves it in view. A subfolder's field renders down in
                the folder it belongs to instead (TreeLevel). */}
            {creatingIn === null && (
              <NewFolderRow
                depth={0}
                parentId={null}
                onDone={() => onCreatingChange(undefined)}
                onCreated={markCreatedFolder}
                router={router}
              />
            )}
            <TreeLevel
              folders={sortFolders(roots)}
              files={sortFiles(rootFiles)}
              decks={sortDecks(rootDecks)}
              posters={sortPosters(rootPosters)}
              depth={0}
              isRoot
              expanded={shownExpanded}
              onFolderRowClick={handleFolderRowClick}
              onFolderChevronClick={handleFolderChevronClick}
              onToggleDeck={toggleExpanded}
              creatingIn={creatingIn}
              onStartCreating={startCreatingIn}
              onDoneCreating={() => onCreatingChange(undefined)}
              onCreatedFolder={markCreatedFolder}
              selectionMode={selectionMode}
              selectedIds={selectedIds}
              onToggleMedia={onToggleMedia}
              onToggleFolderIds={onToggleFolderIds}
              uploadTargetId={uploadTargetId}
              sortFiles={sortFiles}
              sortFolders={sortFolders}
              sortDecks={sortDecks}
              sortPosters={sortPosters}
              dropTargetFolderId={dropTargetFolderId}
              router={router}
            />
          </div>
        </ScrollWindow>
        {isDraggingOsFile && <UploadDropOverlay folderName={uploadTargetFolderName} />}
      </div>
    </UploadersContext.Provider>
    </UploadLinksContext.Provider>
    </FolderPickingContext.Provider>
    </TreeLibraryContext.Provider>
  );
}

function TreeLevel({
  folders,
  files,
  decks,
  posters,
  depth,
  isRoot,
  expanded,
  onFolderRowClick,
  onFolderChevronClick,
  onToggleDeck,
  creatingIn,
  onStartCreating,
  onDoneCreating,
  onCreatedFolder,
  selectionMode,
  selectedIds,
  onToggleMedia,
  onToggleFolderIds,
  uploadTargetId,
  sortFiles,
  sortFolders,
  sortDecks,
  sortPosters,
  dropTargetFolderId,
  router,
}: {
  folders: FolderNode[];
  files: MediaItem[];
  decks: DeckWithPages[];
  posters: PosterWithParts[];
  depth: number;
  isRoot?: boolean;
  expanded: Set<string>;
  onFolderRowClick: (folder: FolderNode) => void;
  onFolderChevronClick: (folder: FolderNode) => void;
  // A deck opens and closes like a folder, but has no upload target or
  // subfolder behaviour of its own — just the one toggle.
  onToggleDeck: (id: string) => void;
  creatingIn: string | null | undefined;
  onStartCreating: (id: string | null) => void;
  onDoneCreating: () => void;
  // Marks a freshly created folder as an arrival, so the row it becomes
  // opens its own space (see useFlipRows in FileTree).
  onCreatedFolder: (folderId: string) => void;
  selectionMode: boolean;
  selectedIds: Set<string>;
  onToggleMedia: (id: string) => void;
  onToggleFolderIds: (ids: string[], select: boolean) => void;
  uploadTargetId: string | null;
  sortFiles: (items: MediaItem[]) => MediaItem[];
  sortFolders: (nodes: FolderNode[]) => FolderNode[];
  sortDecks: (items: DeckWithPages[]) => DeckWithPages[];
  sortPosters: (items: PosterWithParts[]) => PosterWithParts[];
  dropTargetFolderId: string | null | undefined;
  router: Router;
}) {
  const fileRows = files.map((item) => (
    <FileRow
      key={item.id}
      item={item}
      depth={depth}
      selectionMode={selectionMode}
      selected={selectedIds.has(item.id)}
      onToggleSelect={() => onToggleMedia(item.id)}
      router={router}
    />
  ));

  return (
    <>
      {folders.map((folder) => {
        const isExpanded = expanded.has(folder.id);
        const descendantIds = collectMediaIds(folder);
        const selectedCount = descendantIds.filter((id) => selectedIds.has(id)).length;
        const checkState: "all" | "some" | "none" =
          descendantIds.length === 0 || selectedCount === 0
            ? "none"
            : selectedCount === descendantIds.length
              ? "all"
              : "some";

        return (
          // The drop-target highlight wraps the folder's row *and* its
          // expanded contents as one group, rather than whichever single
          // row happens to be under the pointer — see dropTargetFolderId.
          <div
            key={folder.id}
            className={cn(dropTargetFolderId === folder.id && "rounded-[var(--radius-md)] ring-2 ring-inset ring-accent")}
          >
            <FolderRow
              folder={folder}
              depth={depth}
              isExpanded={isExpanded}
              onRowClick={() => onFolderRowClick(folder)}
              onChevronClick={() => onFolderChevronClick(folder)}
              selectionMode={selectionMode}
              checkState={checkState}
              onToggleSelect={() => onToggleFolderIds(descendantIds, checkState !== "all")}
              onStartCreating={() => onStartCreating(folder.id)}
              isUploadTarget={uploadTargetId === folder.id}
              router={router}
            />
            {isExpanded && (
              <TreeLevel
                folders={sortFolders(folder.children)}
                files={sortFiles(folder.files)}
                decks={sortDecks(folder.decks)}
                posters={sortPosters(folder.posters)}
                depth={depth + 1}
                expanded={expanded}
                onFolderRowClick={onFolderRowClick}
                onFolderChevronClick={onFolderChevronClick}
                onToggleDeck={onToggleDeck}
                creatingIn={creatingIn}
                onStartCreating={onStartCreating}
                onDoneCreating={onDoneCreating}
                onCreatedFolder={onCreatedFolder}
                selectionMode={selectionMode}
                selectedIds={selectedIds}
                onToggleMedia={onToggleMedia}
                onToggleFolderIds={onToggleFolderIds}
                uploadTargetId={uploadTargetId}
                sortFiles={sortFiles}
                sortFolders={sortFolders}
                sortDecks={sortDecks}
                sortPosters={sortPosters}
                dropTargetFolderId={dropTargetFolderId}
                router={router}
              />
            )}
            {isExpanded && creatingIn === folder.id && (
              <NewFolderRow
                depth={depth + 1}
                parentId={folder.id}
                onDone={onDoneCreating}
                onCreated={onCreatedFolder}
                router={router}
              />
            )}
          </div>
        );
      })}

      {posters.map((poster) => {
        const imageIds = posterImageIds(poster);
        const selectedCount = imageIds.filter((id) => selectedIds.has(id)).length;
        const checkState: "all" | "some" | "none" =
          imageIds.length === 0 || selectedCount === 0 ? "none" : selectedCount === imageIds.length ? "all" : "some";
        const open = expanded.has(poster.id);
        return (
          <div key={poster.id}>
            <PosterRow
              poster={poster}
              depth={depth}
              isExpanded={open}
              onToggleExpanded={() => onToggleDeck(poster.id)}
              selectionMode={selectionMode}
              checkState={checkState}
              onToggleSelect={() => onToggleFolderIds(imageIds, checkState !== "all")}
              router={router}
            />
            {/* Its files, each as what it is: the PDF, then the images. */}
            {open && poster.a1 && (
              <DeckRow
                deck={poster.a1}
                depth={depth + 1}
                posterPart={{ label: POSTER_PART_LABELS.a1, fileName: posterPartFileName(poster.name, "a1", "pdf") }}
                isExpanded={false}
                onToggleExpanded={() => {}}
                selectionMode={selectionMode}
                checkState={poster.a1.pages.every((page) => selectedIds.has(page.id)) && poster.a1.pages.length > 0 ? "all" : "none"}
                onToggleSelect={() => onToggleFolderIds(poster.a1!.pages.map((page) => page.id), !poster.a1!.pages.every((page) => selectedIds.has(page.id)))}
                router={router}
              />
            )}
            {open &&
              (["screen", "newsletter"] as const).map((part) => {
                const image = poster[part];
                return (
                  image && (
                    <FileRow
                      key={image.id}
                      item={image}
                      depth={depth + 1}
                      posterPart={{ label: POSTER_PART_LABELS[part], fileName: posterPartFileName(poster.name, part, "png") }}
                      selectionMode={selectionMode}
                      selected={selectedIds.has(image.id)}
                      onToggleSelect={() => onToggleMedia(image.id)}
                      router={router}
                    />
                  )
                );
              })}
          </div>
        );
      })}

      {decks.map((deck) => {
        const pageIds = deck.pages.map((page) => page.id);
        const selectedCount = pageIds.filter((id) => selectedIds.has(id)).length;
        const checkState: "all" | "some" | "none" =
          pageIds.length === 0 || selectedCount === 0 ? "none" : selectedCount === pageIds.length ? "all" : "some";

        return (
          <div key={deck.id}>
            <DeckRow
              deck={deck}
              depth={depth}
              isExpanded={expanded.has(deck.id)}
              onToggleExpanded={() => onToggleDeck(deck.id)}
              selectionMode={selectionMode}
              checkState={checkState}
              onToggleSelect={() => onToggleFolderIds(pageIds, checkState !== "all")}
              router={router}
            />
            {expanded.has(deck.id) &&
              deck.pages.map((page) => (
                <FileRow
                  key={page.id}
                  item={page}
                  depth={depth + 1}
                  inDeck
                  deckOwner={{ ownerId: deck.uploaded_by, editRoleIds: deck.edit_role_ids ?? [] }}
                  selectionMode={selectionMode}
                  selected={selectedIds.has(page.id)}
                  onToggleSelect={() => onToggleMedia(page.id)}
                  router={router}
                />
              ))}
          </div>
        );
      })}

      {/* Root has no row of its own to anchor a highlight to, so when it's
          the drop target, its files get wrapped as a group instead — the
          equivalent of a folder's row + its own files getting one border. */}
      {isRoot && dropTargetFolderId === null ? (
        <div className="rounded-[var(--radius-md)] ring-2 ring-inset ring-accent">{fileRows}</div>
      ) : (
        fileRows
      )}
    </>
  );
}

// z-30 puts this above everything else in the list — the title (z-10), the
// desktop sort bar (z-10), and the blur (z-5) — since it needs to read as
// the frontmost thing happening the instant an OS file drag enters.
// pointer-events-none so the browser's drag hit-testing falls through to
// whatever's underneath (where the actual handlers live) rather than this.
function UploadDropOverlay({ folderName }: { folderName: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-[var(--radius-lg)] border-2 border-accent bg-accent/15">
      <p className="rounded-full bg-surface px-4 py-2 text-[15px] font-medium text-accent shadow-[var(--shadow-float)]">
        Drop here to upload to: {folderName}
      </p>
    </div>
  );
}

function Chevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-90", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
    >
      <polyline points="9 6 15 12 9 18" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Title above, uploader and date below in a smaller font, on mobile — there's no room
// for separate columns there, and everything besides title/date is already
// tucked behind the "⋯" menu. Desktop has the width to spare, so it gets a
// real Kind/Resolution/Duration/Size/Date Added row instead (see RowColumn
// below) and this stacked date is redundant with that Date Added column.
//
// items-start shrinks the title (and date) to their own text width instead
// of stretching across the whole column, so only the name itself is the
// double-click-to-rename hitbox and the rest of the column stays an
// ordinary row click. [&>*]:max-w-full keeps a long name truncating rather
// than overflowing; the rename inputs opt back into the full width
// themselves (self-stretch) while editing.
function RowInfo({ title, date, uploader }: { title: React.ReactNode; date: string; uploader?: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-start [&>*]:max-w-full">
      {title}
      <span className="truncate text-[12px] text-muted @5xl:hidden">
        {uploader ? `${uploader} · ${date}` : date}
      </span>
    </div>
  );
}

// Every row leads with a slot this size, whatever sits in it — a
// thumbnail, a folder's icon, the new-folder row's faded one — so names
// start at the same place down the list and all rows stand the same height.
// Square, so a wide picture is held to the same width a tall one is held
// to in height: every preview then sits within the same bounds, however
// it's shaped.
const ROW_SLOT_W = 48;
const ROW_SLOT_H = 48;

// A folder has no preview of its own — its icon takes the same slot a
// thumbnail would, so it lines up with the rows above and below it. Its
// expand arrow rides inside that same slot rather than ahead of it, which
// is what puts a folder's name on the same line as its sibling files'
// instead of a chevron's width further in.
function RowIcon({
  children,
  before,
  faded = false,
}: {
  children: React.ReactNode;
  before?: React.ReactNode;
  faded?: boolean;
}) {
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center gap-0.5", faded && "opacity-40")}
      style={{ width: ROW_SLOT_W, height: ROW_SLOT_H }}
    >
      {before}
      <span className="text-[24px] leading-none">{children}</span>
    </span>
  );
}

// Desktop-only file-browser columns (Kind/Resolution/Duration/Size/Date
// Added) — hidden on mobile, where RowInfo's stacked date covers it and
// there's no room for the rest anyway. Widths here must match the
// corresponding SortButton's width in the sort bar for the header labels to
// land above their actual columns — and so must every row's own gap, since
// the name column flexes: a row gap 2px wider than the bar's cost the name
// column 2px per column, which is what left file and deck rows sitting up
// to 10px left of their headers while folder rows looked right.
//
// They show by the tree's own width (it's an @container), not the
// screen's: together they take ~800px before the name gets any, so in a
// narrower tree (the Playback Menu's desktop popup) they'd squeeze the
// name column down to nothing. Kind, Resolution & Duration and Size show
// from 768px; the `wide` ones (Uploaded By, Date Added) only from 1024px,
// with RowInfo's stacked uploader/date line standing in for them below
// that. The sort bar's buttons follow the same breakpoints.
function RowColumn({ width, wide = false, children }: { width: string; wide?: boolean; children?: React.ReactNode }) {
  return (
    <span className={cn("hidden shrink-0 truncate text-[14px] text-muted", wide ? "@5xl:block" : "@3xl:block", width)}>
      {children}
    </span>
  );
}

export function ThreeDotIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

// Always in the row, so entering/leaving selection mode can slide it in and
// out instead of popping it: its slot grows from nothing (taking the row's
// contents along with it) while the box itself slides in from the left and
// fades up. collapsedClassName cancels out the row's own flex gap while
// hidden — a zero-width item would otherwise still leave a gap behind.
function Checkbox({
  visible,
  state,
  onChange,
  collapsedClassName,
}: {
  visible: boolean;
  state: boolean | "indeterminate";
  onChange: () => void;
  collapsedClassName: string;
}) {
  return (
    <span
      inert={!visible}
      className={cn(
        "flex shrink-0 overflow-hidden transition-[width,margin,opacity] duration-300 ease-[var(--ease-spring)]",
        visible ? "w-4 opacity-100" : cn("w-0 opacity-0", collapsedClassName),
      )}
    >
      <input
        ref={(node) => {
          if (node) node.indeterminate = state === "indeterminate";
        }}
        type="checkbox"
        checked={state === true}
        onChange={onChange}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "h-4 w-4 shrink-0 accent-accent transition-transform duration-300 ease-[var(--ease-spring)]",
          !visible && "-translate-x-4",
        )}
      />
    </span>
  );
}

// The per-row overflow menu — everything that used to be a column (kind,
// resolution, duration, size) or a hover-only action button (replace,
// delete, +subfolder) now lives in here instead, so a row never needs to
// grow wider or taller than its title + date to stay fully usable, and the
// actions stay reachable on touch (hover was never going to fire there).
// Who owns a file, PDF or folder, and which roles it's limited to (0032).
type Ownership = { ownerId: string | null; editRoleIds: string[] };

// What the viewer may do with one: edit it (rename, move, delete, replace,
// share), change its limits (only its owner), and which of their own
// roles it's limited to — the flags shown beside its name. Roles the viewer
// doesn't hold are never shown.
function useEditRights(owner: Ownership) {
  const viewer = useViewer();
  return {
    editable: canEditOwned(viewer, owner),
    restrictable: canRestrictOwned(viewer, owner.ownerId),
    flags: viewer.roles.filter((role) => owner.editRoleIds.includes(role.id)),
    roles: viewer.roles,
  };
}

// The owner's "Limit to <Role>" / "Remove <Role> Limit" lines, one per role
// they hold: once limited, only members of those roles (and the owner) can
// edit it. Anyone can still put it on a screen or in a playlist.
function LimitMenuItems({
  kind,
  id,
  owner,
  router,
}: {
  kind: "media" | "deck" | "folder";
  id: string;
  owner: Ownership;
  router: Router;
}) {
  const { restrictable, roles } = useEditRights(owner);
  const [pending, startTransition] = useTransition();
  if (!restrictable || roles.length === 0) return null;

  function toggle(roleId: string, limited: boolean) {
    startTransition(async () => {
      await setEditRole(kind, id, roleId, limited);
      router.refresh();
    });
  }

  return (
    <>
      <div className="my-1 border-t border-border" />
      {roles.map((role) => {
        const limited = owner.editRoleIds.includes(role.id);
        return (
          <MenuItem key={role.id} disabled={pending} onClick={() => toggle(role.id, !limited)}>
            <span className="flex items-center gap-2">
              <RoleDot role={role} />
              <span className="truncate">{limited ? `Remove ${role.name} Limit` : `Limit to ${role.name}`}</span>
            </span>
          </MenuItem>
        );
      })}
    </>
  );
}

function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);


  return (
    <div
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        aria-expanded={open}
        className="press-ghost-fit shrink-0 cursor-pointer rounded-full p-1.5 text-muted transition-colors hover:bg-black/[.04] hover:text-foreground dark:hover:bg-white/[.06]"
      >
        <ThreeDotIcon className="h-4 w-4" />
      </button>

      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        onClick={() => setOpen(false)}
        className="w-48 p-1"
      >
        {children}
      </Menu>
    </div>
  );
}

function MenuInfo({ children }: { children: React.ReactNode }) {
  return <div className="px-2.5 py-1 text-[12px] text-muted">{children}</div>;
}

function MenuItem({
  onClick,
  danger,
  disabled,
  children,
}: {
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "press-ghost-fit block w-full cursor-pointer rounded-[calc(var(--radius-md)-4px)] px-2.5 py-1.5 text-left text-[13px] hover:bg-black/[.04] disabled:opacity-50 dark:hover:bg-white/[.06]",
        danger ? "text-danger" : "text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export const MENU_ITEM_CLASS =
  "press-ghost-fit block w-full cursor-pointer rounded-[calc(var(--radius-md)-4px)] px-2.5 py-1.5 text-left text-[13px] text-foreground hover:bg-black/[.04] dark:hover:bg-white/[.06]";

function FolderRow({
  folder,
  depth,
  isExpanded,
  onRowClick,
  onChevronClick,
  selectionMode,
  checkState,
  onToggleSelect,
  onStartCreating,
  isUploadTarget,
  router,
}: {
  folder: FolderNode;
  depth: number;
  isExpanded: boolean;
  onRowClick: () => void;
  onChevronClick: () => void;
  selectionMode: boolean;
  checkState: "all" | "some" | "none";
  onToggleSelect: () => void;
  onStartCreating: () => void;
  isUploadTarget: boolean;
  router: Router;
}) {
  const [pending, startTransition] = useTransition();
  // isOver drives no styling of its own anymore — the wrapping div in
  // TreeLevel highlights the whole folder group instead of just this row —
  // but the droppable registration itself still needs to live here for hit
  // testing.
  const { setNodeRef } = useDroppable({ id: `folder-${folder.id}` });
  // Held here so the "⋯" menu can open the rename too (see FileRow).
  const [renaming, setRenaming] = useState(false);
  // Dragged onto another folder, or among its files, to move it there (see
  // LibraryView). Not while picking for a playlist, nor while its name is
  // being edited — a drag across the field selects text instead.
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({ id: `move-folder-${folder.id}`, disabled: selectionMode || renaming });
  const rowRef = useRef<HTMLDivElement | null>(null);
  const uploadLinks = useContext(UploadLinksContext);
  const creator = useCreatorLabel(folder);
  const uploadLinkToken = uploadLinks?.[folder.id] ?? null;
  const owner = { ownerId: folder.created_by, editRoleIds: folder.edit_role_ids ?? [] };
  const { editable, flags } = useEditRights(owner);

  // The link is minted server-side, so the clipboard write happens after an
  // await — Safari only allows that through a ClipboardItem handed a
  // promise, set up while the click still counts as the user's.
  function handleCopyUploadLink() {
    const url = createUploadLink(folder.id).then((token) => `${window.location.origin}/upload/${token}`);
    const copied =
      typeof ClipboardItem !== "undefined" && navigator.clipboard?.write
        ? navigator.clipboard.write([
            new ClipboardItem({ "text/plain": url.then((text) => new Blob([text], { type: "text/plain" })) }),
          ])
        : url.then((text) => navigator.clipboard.writeText(text));
    startTransition(async () => {
      try {
        await copied;
        window.alert(`Upload link for "${folder.name}" copied. Anyone with it can add files to this folder, and see only what's in it.`);
      } catch {
        // Clipboard refused (permissions, an old browser) — show the link
        // to copy by hand instead of losing it.
        window.prompt(`Upload link for "${folder.name}":`, await url);
      }
      router.refresh();
    });
  }

  function handleRevokeUploadLink() {
    if (!window.confirm(`Turn off the upload link for "${folder.name}"? Anyone who has it won't be able to upload any more.`)) return;
    startTransition(async () => {
      await revokeUploadLink(folder.id);
      router.refresh();
    });
  }

  function handleDelete() {
    if (!window.confirm(`Delete folder "${folder.name}"? Subfolders are removed too; files inside move to Unsorted.`)) return;
    startTransition(async () => {
      // The row's parent is TreeLevel's per-folder group, so the folder's
      // expanded contents leave together with it.
      await removeWithAnimation(rowRef.current?.parentElement, () => deleteFolder(folder.id));
      router.refresh();
    });
  }

  // A row click opens/targets the folder in selection mode too — selecting
  // a whole folder's contents takes its checkbox specifically (which stops
  // its own click from reaching the row), so browsing into a folder while
  // picking never selects it by accident.
  function handleChevronClick(e: React.MouseEvent) {
    e.stopPropagation();
    onChevronClick();
  }

  const foldersPickable = useContext(FolderPickingContext);
  const isHighlighted = selectionMode ? checkState === "all" : isUploadTarget;
  const itemCount = folder.children.length + folder.files.length + folder.decks.length + folder.posters.length;

  return (
    <div
      ref={(node) => {
        setNodeRef(node);
        setDragRef(node);
        rowRef.current = node;
      }}
      {...attributes}
      {...listeners}
      onClick={onRowClick}
      data-flip-key={`folder-${folder.id}`}
      className={cn(
        "flex cursor-pointer items-center gap-2 border-b border-border px-4 py-2 last:border-0",
        isDragging && "opacity-40",
        isHighlighted ? "bg-accent/10 dark:bg-accent/15" : "hover:bg-black/[.02] dark:hover:bg-white/[.03]",
      )}
    >
      <Checkbox
        visible={selectionMode && foldersPickable}
        state={checkState === "some" ? "indeterminate" : checkState === "all"}
        onChange={onToggleSelect}
        collapsedClassName="-mr-2"
      />
      <div style={{ width: depth * 20 }} className="shrink-0" />
      <RowIcon
        before={
          <button
            type="button"
            onClick={handleChevronClick}
            className="no-press shrink-0 text-muted hover:text-foreground"
            aria-label={isExpanded ? "Collapse folder" : "Expand folder"}
          >
            <Chevron open={isExpanded} />
          </button>
        }
      >
        📁
      </RowIcon>

      <RowInfo
        title={
          <span className="flex min-w-0 items-center gap-1.5">
            {editable ? (
              <InlineRename
                value={folder.name}
                editing={renaming}
                onEditingChange={setRenaming}
                onSave={(next) => {
                  startTransition(async () => {
                    await renameFolder(folder.id, next);
                    router.refresh();
                  });
                }}
                className="truncate text-[15px] font-medium"
              />
            ) : (
              <span className="truncate text-[15px] font-medium">{folder.name}</span>
            )}
            {/* A folder the app fills itself (0049), from its own button —
                in the Library, not the Playback Menu's picker (which has
                no upload links either). */}
            {folder.feed === "kultur_poster" && uploadLinks && !renaming && <KulturPosterButton />}
            <RoleDots roles={flags} />
          </span>
        }
        date={formatDate(folder.created_at)}
        uploader={creator}
      />
      {uploadLinkToken && (
        <span className="shrink-0 text-[12px]" title="Has an upload link" aria-label="Has an upload link">
          🔗
        </span>
      )}

      <RowColumn width="w-28">Folder</RowColumn>
      <RowColumn width="w-44" />
      <RowColumn width="w-28" wide>{creator}</RowColumn>
      <RowColumn width="w-20">
        {itemCount} item{itemCount === 1 ? "" : "s"}
      </RowColumn>
      <RowColumn width="w-40" wide>{formatDate(folder.created_at)}</RowColumn>

      <RowMenu label={`${folder.name} actions`}>
        {editable && <MenuItem onClick={() => setRenaming(true)}>Rename</MenuItem>}
        <MenuInfo>
          {itemCount} item{itemCount === 1 ? "" : "s"}
        </MenuInfo>
        <div className="my-1 border-t border-border" />
        <MenuItem onClick={onStartCreating}>+ New Subfolder</MenuItem>
        {/* Sharing and deleting are edits like renaming: not for those a
            limited folder keeps out (see LimitMenuItems). */}
        {editable && uploadLinks && (
          <MenuItem disabled={pending} onClick={handleCopyUploadLink}>
            {uploadLinkToken ? "Copy Upload Link" : "Create Upload Link"}
          </MenuItem>
        )}
        {editable && uploadLinkToken && (
          <MenuItem disabled={pending} onClick={handleRevokeUploadLink}>
            Turn Off Upload Link
          </MenuItem>
        )}
        {editable && (
          <MenuItem danger disabled={pending} onClick={handleDelete}>
            Delete Folder
          </MenuItem>
        )}
        <LimitMenuItems kind="folder" id={folder.id} owner={owner} router={router} />
      </RowMenu>
    </div>
  );
}

function FileRow({
  item,
  depth,
  posterPart,
  inDeck = false,
  deckOwner,
  selectionMode,
  selected,
  onToggleSelect,
  router,
}: {
  item: MediaItem;
  depth: number;
  // A poster's image: put in a playlist like any other, but not renamed,
  // replaced, moved or deleted on its own.
  posterPart?: PosterPartRow;
  // A page of a PDF: renamed, deleted and put in a playlist like anything
  // else, but with no file of its own to replace and no folder to move to —
  // the deck it belongs to has both.
  inDeck?: boolean;
  // A PDF page goes by its PDF's owner and limits.
  deckOwner?: Ownership;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  router: Router;
}) {
  const [pending, startTransition] = useTransition();
  const owner = deckOwner ?? { ownerId: item.uploaded_by, editRoleIds: item.edit_role_ids ?? [] };
  const { editable, flags } = useEditRights(owner);
  // Held here rather than inside the title, so the "⋯" menu can open the
  // rename too — a double-click on the name still does its own thing.
  const [renaming, setRenaming] = useState(false);
  // The Website page's address is set from its "⋯" (see WebsiteDialog).
  const website = item.storage_path === "page:website";
  const [editingWebsite, setEditingWebsite] = useState(false);
  // And the Snow Globe's picture, picked from the library (see
  // SnowGlobeDialog).
  const snowGlobe = item.storage_path === "page:snowglobe";
  const [editingSnowGlobe, setEditingSnowGlobe] = useState(false);
  const [snowGlobeAdditions, setSnowGlobeAdditions] = useState(false);
  // Disabled during selection mode so picking files for a playlist and
  // reorganizing folders never compete for the same click-and-drag gesture.
  // Nor while its name is being edited: a drag across the field selects
  // text instead.
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({
    id: item.id,
    disabled: selectionMode || renaming,
  });
  // A file row is also a valid drop target, resolving to whichever folder
  // (including root) the file itself lives in — otherwise dropping a
  // dragged item onto another file (rather than precisely onto a folder
  // row) had no droppable to land on at all, and it just snapped back.
  // isOver itself drives no styling here anymore — the group wrapper in
  // TreeLevel highlights the whole folder (or root) a file belongs to.
  const { setNodeRef: setDropRef } = useDroppable({ id: `file-${item.id}` });
  const rowRef = useRef<HTMLDivElement | null>(null);

  function handleDelete() {
    if (!window.confirm(`Delete "${item.name}"? This removes it from any screens or playlists using it.`)) return;
    startTransition(async () => {
      await removeWithAnimation(rowRef.current, () => deleteMediaItem(item.id));
      router.refresh();
    });
  }

  function handleMoveToRoot() {
    startTransition(async () => {
      await moveMediaItem(item.id, null);
      router.refresh();
    });
  }

  const uploader = useUploaderLabel(item);
  // Built-in pages have no file behind them, so nothing to measure.
  const dimensions =
    item.media_type === "page"
      ? ""
      : formatResolutionAndDuration(item.width, item.height, item.media_type === "video" ? item.duration_seconds : null);

  return (
    <>
      <div
        ref={(node) => {
          setDragRef(node);
          setDropRef(node);
          rowRef.current = node;
        }}
        {...attributes}
        {...listeners}
        onClick={selectionMode ? onToggleSelect : undefined}
        data-flip-key={`file-${item.id}`}
        className={cn(
          "flex items-center gap-2 border-b border-border px-4 py-2 last:border-0",
          selectionMode ? "cursor-pointer" : "cursor-grab active:cursor-grabbing",
          isDragging && "opacity-40",
          selectionMode && selected ? "bg-accent/10 dark:bg-accent/15" : "hover:bg-black/[.02] dark:hover:bg-white/[.03]",
        )}
      >
        <Checkbox visible={selectionMode} state={selected} onChange={onToggleSelect} collapsedClassName="-mr-2" />
        <div style={{ width: depth * 20 }} className="shrink-0" />
        <MediaThumbSlot item={item} slotWidth={ROW_SLOT_W} slotHeight={ROW_SLOT_H} />

        <RowInfo
          title={
            posterPart ? (
              <span className="truncate text-[15px] font-medium">{posterPart.label}</span>
            ) : (
            <span className="flex min-w-0 items-center gap-1.5">
              <RenameableTitle
                id={item.id}
                name={item.name}
                // Not renameable by double-click when it's limited to roles
                // the viewer doesn't have.
                selecting={selectionMode || !editable}
                editing={renaming}
                onEditingChange={setRenaming}
                className="truncate text-[15px] font-medium"
              />
              {!inDeck && <RoleDots roles={flags} />}
            </span>
            )
          }
          date={formatDate(item.created_at)}
          uploader={uploader}
        />

        <RowColumn width="w-28">{kindLabel(item)}</RowColumn>
        <RowColumn width="w-44">{dimensions}</RowColumn>
        <RowColumn width="w-28" wide>{uploader}</RowColumn>
        <RowColumn width="w-20">{item.media_type === "page" ? null : formatBytes(item.size_bytes)}</RowColumn>
        <RowColumn width="w-40" wide>{formatDate(item.created_at)}</RowColumn>

        <RowMenu label={`${item.name} actions`}>
          {/* Grouped with the file's own details rather than the actions
              below: it's about this file, not something done to it. */}
          {editable && !posterPart && <MenuItem onClick={() => setRenaming(true)}>Rename</MenuItem>}
          {editable && website && <MenuItem onClick={() => setEditingWebsite(true)}>Edit Website…</MenuItem>}
          {editable && snowGlobe && <MenuItem onClick={() => setEditingSnowGlobe(true)}>Edit Snow Globe…</MenuItem>}
          {editable && snowGlobe && <MenuItem onClick={() => setSnowGlobeAdditions(true)}>Snow Globe Additions…</MenuItem>}
          <MenuInfo>{kindLabel(item)}</MenuInfo>
          {website && <MenuInfo>{item.page_url ? new URL(item.page_url).host : "No address set"}</MenuInfo>}
          {snowGlobe && <MenuInfo>{item.page_media_id || item.page_image_path ? "A picture from the library" : "Gingerbread house"}</MenuInfo>}
          {dimensions && <MenuInfo>{dimensions}</MenuInfo>}
          {item.media_type !== "page" && <MenuInfo>{formatBytes(item.size_bytes)}</MenuInfo>}
          {(item.folder_id || item.media_type !== "page") && <div className="my-1 border-t border-border" />}
          {item.folder_id && !inDeck && !posterPart && editable && (
            <MenuItem disabled={pending} onClick={handleMoveToRoot}>
              Move to Root
            </MenuItem>
          )}
          {/* Pages are built in — there's no file behind one to replace, and
              deleting one would leave no way to add it back. */}
          {item.media_type !== "page" && (
            <>
              {/* Supabase's own ?download= is what actually saves the file
                  under its library name: the file lives on the storage
                  domain, so a plain download attribute (different origin)
                  would be ignored and the browser would just open it. */}
              <a
                href={`${mediaPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!, item.storage_path)}?download=${encodeURIComponent(posterPart?.fileName ?? item.name)}`}
                download={posterPart?.fileName ?? item.name}
                className={MENU_ITEM_CLASS}
              >
                Download
              </a>
              {!inDeck && !posterPart && editable && <ReplaceMediaButton item={item} className={MENU_ITEM_CLASS} />}
              {editable && !posterPart && (
                <MenuItem danger disabled={pending} onClick={handleDelete}>
                  Delete
                </MenuItem>
              )}
            </>
          )}
          {!inDeck && !posterPart && <LimitMenuItems kind="media" id={item.id} owner={owner} router={router} />}
        </RowMenu>
      </div>
      {website && <WebsiteDialog item={item} open={editingWebsite} onClose={() => setEditingWebsite(false)} />}
      {snowGlobe && <SnowGlobeDialog item={item} open={editingSnowGlobe} onClose={() => setEditingSnowGlobe(false)} />}
      {snowGlobe && (
        <SnowGlobeAdditionsDialog item={item} open={snowGlobeAdditions} onClose={() => setSnowGlobeAdditions(false)} />
      )}
    </>
  );
}

function NewFolderRow({
  depth,
  parentId,
  onDone,
  onCreated,
  router,
}: {
  depth: number;
  parentId: string | null;
  onDone: () => void;
  onCreated: (folderId: string) => void;
  router: Router;
}) {
  const [pending, startTransition] = useTransition();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Opens its own space and pushes the rows below down, rather than the
  // list jumping to include it.
  useLayoutEffect(() => {
    const entrance = animateEntrance(rowRef.current);
    return entrance.cancel;
  }, []);

  function attachInput(node: HTMLInputElement | null) {
    inputRef.current = node;
    // The list may be scrolled anywhere when this opens — focus alone can
    // leave the field under the sort bar or the fade at either edge.
    node?.scrollIntoView({ block: "center" });
    node?.focus();
  }

  function submit(name: string) {
    const trimmed = name.trim();
    if (!trimmed) {
      onDone();
      return;
    }
    startTransition(async () => {
      const folder = await createFolder(trimmed, parentId);
      onCreated(folder.id);
      router.refresh();
      onDone();
    });
  }

  return (
    // Deliberately the same shape as a FolderRow — same gaps, same columns,
    // so it reads as the row it's about to become. Its icon is faded and
    // its date/size columns empty, since it isn't one yet.
    <div
      ref={rowRef}
      className="flex items-center gap-2 border-b border-border px-4 py-2 last:border-0"
    >
      <div style={{ width: depth * 20 + (parentId === null ? 0 : 20) }} className="shrink-0" />
      <RowIcon faded before={<span aria-hidden className="h-4 w-4 shrink-0" />}>
        📁
      </RowIcon>

      <div className="flex min-w-0 flex-1 items-center">
        <input
          ref={attachInput}
          disabled={pending}
          placeholder="Folder name"
          onKeyDown={(e) => {
            if (e.key === "Enter") submit(e.currentTarget.value);
            if (e.key === "Escape") onDone();
          }}
          className="w-full min-w-0 max-w-64 rounded-[var(--radius-sm)] border border-accent bg-transparent px-2 py-1 text-[15px] outline-none"
        />
      </div>

      {/* Commit and cancel, for anyone not reaching for Enter or Escape.
          onMouseDown is where the work happens — by the time a click lands
          the field has already blurred, and on touch the keyboard closing
          can swallow the click entirely. */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={pending}
          onMouseDown={(e) => {
            e.preventDefault();
            submit(inputRef.current?.value ?? "");
          }}
          title="Create folder"
          aria-label="Create folder"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast hover:opacity-90 disabled:opacity-40"
        >
          <CheckIcon className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={pending}
          onMouseDown={(e) => {
            e.preventDefault();
            onDone();
          }}
          title="Cancel"
          aria-label="Cancel"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/[.06] text-[13px] text-muted hover:text-foreground disabled:opacity-40 dark:bg-white/[.1]"
        >
          ✕
        </button>
      </div>

      <RowColumn width="w-28">Folder</RowColumn>
      <RowColumn width="w-44" />
      <RowColumn width="w-28" wide />
      <RowColumn width="w-20" />
      <RowColumn width="w-40" wide />
      {/* Keeps the columns clear of the row menu's own width, which this
          row doesn't have. */}
      <span aria-hidden className="w-7 shrink-0" />
    </div>
  );
}

function SortButton({
  label,
  sortKey,
  active,
  dir,
  onClick,
  className,
}: {
  label: string;
  sortKey: SortKey;
  active: SortKey;
  dir: SortDir;
  onClick: (key: SortKey) => void;
  className?: string;
}) {
  const isActive = active === sortKey;
  return (
    <button
      type="button"
      onClick={() => onClick(sortKey)}
      className={cn(
        "press-ghost inline-flex items-center gap-1 whitespace-nowrap font-medium hover:text-foreground",
        isActive && "text-foreground",
        className,
      )}
    >
      {label}
      {isActive && <span className="text-[10px]">{dir === "asc" ? "▲" : "▼"}</span>}
    </button>
  );
}

// A PDF in the library: one row that opens like a folder to show the pages
// it was split into (see 0019_pdf_decks.sql). The pages themselves are
// ordinary media items, so each one below this row behaves exactly like any
// other file — its own duration in a playlist, its own deletion — while
// this row is the original PDF: rename it, move it, download it, replace it
// with a newer version, or delete the lot.
// One of a Poster's files, shown inside it: called by which it is, and only
// downloaded from there — it's made, moved and deleted with its poster.
type PosterPartRow = { label: string; fileName: string };

function DeckRow({
  deck,
  depth,
  posterPart,
  isExpanded,
  onToggleExpanded,
  selectionMode,
  checkState,
  onToggleSelect,
  router,
}: {
  deck: DeckWithPages;
  depth: number;
  // A poster's A1 PDF: shown as one file, its page left out.
  posterPart?: PosterPartRow;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  selectionMode: boolean;
  checkState: "all" | "some" | "none";
  onToggleSelect: () => void;
  router: Router;
}) {
  const [pending, startTransition] = useTransition();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const uploader = useUploaderLabel(deck);
  const [renaming, setRenaming] = useState(false);
  const owner = { ownerId: deck.uploaded_by, editRoleIds: deck.edit_role_ids ?? [] };
  const { editable, flags } = useEditRights(owner);
  const cover = deck.pages[0];
  const fileName = posterPart?.fileName ?? `${deck.name}.pdf`;
  // Dragged into a folder like any file (see LibraryView) — not while
  // picking for a playlist, nor while its name is being edited.
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({ id: `move-deck-${deck.id}`, disabled: selectionMode || renaming || !!posterPart });
  // And something can be dropped on it, landing in whichever folder the
  // PDF itself is in, as with a file row — otherwise a drop that happened
  // to end on a PDF had nowhere to land, and snapped back.
  const { setNodeRef: setDropRef } = useDroppable({ id: `deck-${deck.id}` });

  function handleDelete() {
    if (
      !window.confirm(
        `Delete "${deck.name}" and all ${deck.pages.length} of its pages? They're removed from any screens or playlists using them.`,
      )
    )
      return;
    startTransition(async () => {
      await removeWithAnimation(rowRef.current?.parentElement, () => deleteDeck(deck.id));
      router.refresh();
    });
  }

  function handleMoveToRoot() {
    startTransition(async () => {
      await moveDeck(deck.id, null);
      router.refresh();
    });
  }

  return (
    <div
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
        rowRef.current = node;
      }}
      {...attributes}
      {...listeners}
      onClick={selectionMode ? onToggleSelect : posterPart ? undefined : onToggleExpanded}
      data-flip-key={`deck-${deck.id}`}
      className={cn(
        "flex cursor-pointer items-center gap-2 border-b border-border px-4 py-2 last:border-0",
        isDragging && "opacity-40",
        selectionMode && checkState === "all"
          ? "bg-accent/10 dark:bg-accent/15"
          : "hover:bg-black/[.02] dark:hover:bg-white/[.03]",
      )}
    >
      <Checkbox
        visible={selectionMode}
        state={checkState === "all" ? true : checkState === "some" ? "indeterminate" : false}
        onChange={onToggleSelect}
        collapsedClassName="-mr-2"
      />
      <div style={{ width: depth * 20 }} className="shrink-0" />
      {/* The first page stands in for the deck, the way a cover does. */}
      <MediaThumbSlot item={cover} slotWidth={ROW_SLOT_W} slotHeight={ROW_SLOT_H} />

      <RowInfo
        title={
          posterPart ? (
            <span className="truncate text-[15px] font-medium">{posterPart.label}</span>
          ) : (
          // The chevron rides along after the name rather than sitting out
          // in front of the cover, so what it opens reads left to right:
          // this deck, then its pages.
          <span className="flex min-w-0 items-center gap-0.5">
            <RenameableTitle
              id={deck.id}
              name={deck.name}
              editing={renaming}
              onEditingChange={setRenaming}
              selecting={selectionMode || !editable}
              onRename={renameDeck}
              className="truncate text-[15px] font-medium"
            />
            <RoleDots roles={flags} className="mx-1" />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpanded();
              }}
              aria-label={isExpanded ? `Collapse ${deck.name}` : `Expand ${deck.name}`}
              className="press-ghost -m-1 shrink-0 p-1 text-muted"
            >
              <Chevron open={isExpanded} />
            </button>
          </span>
          )
        }
        date={formatDate(deck.created_at)}
        uploader={uploader}
      />

      <RowColumn width="w-28">PDF</RowColumn>
      <RowColumn width="w-44">
        {formatResolutionAndDuration(
          cover?.width ?? null,
          cover?.height ?? null,
          null,
          `${deck.pages.length} ${deck.pages.length === 1 ? "page" : "pages"}`,
        )}
      </RowColumn>
      <RowColumn width="w-28" wide>{uploader}</RowColumn>
      <RowColumn width="w-20">{formatBytes(deck.size_bytes)}</RowColumn>
      <RowColumn width="w-40" wide>{formatDate(deck.created_at)}</RowColumn>

      <RowMenu label={`${deck.name} actions`}>
        {editable && !posterPart && <MenuItem onClick={() => setRenaming(true)}>Rename</MenuItem>}
        <MenuInfo>
          PDF · {deck.pages.length} {deck.pages.length === 1 ? "page" : "pages"}
        </MenuInfo>
        <MenuInfo>{formatBytes(deck.size_bytes)}</MenuInfo>
        <div className="my-1 border-t border-border" />
        {deck.folder_id && editable && !posterPart && (
          <MenuItem disabled={pending} onClick={handleMoveToRoot}>
            Move to Root
          </MenuItem>
        )}
        {/* The original PDF, exactly as it was uploaded — the pages on
            screen are images rendered from it. Same ?download= trick as a
            file's own Download above. */}
        <a
          href={`${mediaPublicUrl(SUPABASE_URL, deck.storage_path)}?download=${encodeURIComponent(fileName)}`}
          download={fileName}
          className={MENU_ITEM_CLASS}
        >
          Download
        </a>
        {!posterPart && (
          <>
            {editable && <ReplaceDeckButton deck={deck} className={MENU_ITEM_CLASS} />}
            {editable && (
              <MenuItem danger disabled={pending} onClick={handleDelete}>
                Delete
              </MenuItem>
            )}
            <LimitMenuItems kind="deck" id={deck.id} owner={owner} router={router} />
          </>
        )}
      </RowMenu>
    </div>
  );
}

// A poster's files' sizes together.
function posterSize(poster: PosterWithParts) {
  return (poster.a1?.size_bytes ?? 0) + (poster.screen?.size_bytes ?? 0) + (poster.newsletter?.size_bytes ?? 0);
}

// Who made it, in the shape Uploaded By reads: a poster is only ever made
// by someone signed in.
function posterUploaded(poster: PosterWithParts): Uploaded {
  return { uploaded_by: poster.uploaded_by, uploaded_via_link: false, upload_link_folder_id: null };
}

// A Poster (see 0051_posters.sql): one event's poster, its full name
// spelled out here, and its files — the A1 PDF and the two images — inside
// it, behind the chevron, called by which each is. It sits in a folder,
// moves and is deleted as one, like a PDF does.
function PosterRow({
  poster,
  depth,
  isExpanded,
  onToggleExpanded,
  selectionMode,
  checkState,
  onToggleSelect,
  router,
}: {
  poster: PosterWithParts;
  depth: number;
  isExpanded: boolean;
  onToggleExpanded: () => void;
  selectionMode: boolean;
  checkState: "all" | "some" | "none";
  onToggleSelect: () => void;
  router: Router;
}) {
  const [pending, startTransition] = useTransition();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const uploader = useUploaderLabel(posterUploaded(poster));
  const fileCount = [poster.a1, poster.screen, poster.newsletter].filter(Boolean).length;
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({
    id: `move-poster-${poster.id}`,
    disabled: selectionMode,
  });
  // Something dropped on it lands in its folder, as on a file row.
  const { setNodeRef: setDropRef } = useDroppable({ id: `poster-${poster.id}` });
  // A Kultur Poster — an event's, or one made by hand — can be set by hand
  // — in the Library, not the Playback Menu's picker (which has no upload
  // links either). The popup sits outside the row, whose clicks and drags
  // it would otherwise set off.
  const uploadLinks = useContext(UploadLinksContext);
  const fromFeed = !!uploadLinks && /^(wix-event|manual):/.test(poster.source_key ?? "");
  const [editingText, setEditingText] = useState(false);

  function handleDelete() {
    if (!window.confirm(`Delete the poster "${poster.name}" and its ${fileCount} files? They're removed from any screens or playlists using them.`)) return;
    startTransition(async () => {
      await removeWithAnimation(rowRef.current?.parentElement, () => deletePoster(poster.id));
      router.refresh();
    });
  }

  function handleMoveToRoot() {
    startTransition(async () => {
      await movePoster(poster.id, null);
      router.refresh();
    });
  }

  return (
    <>
      <div
        ref={(node) => {
          setDragRef(node);
          setDropRef(node);
          rowRef.current = node;
        }}
        {...attributes}
        {...listeners}
        onClick={selectionMode ? onToggleSelect : onToggleExpanded}
        data-flip-key={`poster-${poster.id}`}
        className={cn(
          "flex cursor-pointer items-center gap-2 border-b border-border px-4 py-2 last:border-0",
          isDragging && "opacity-40",
          selectionMode && checkState === "all"
            ? "bg-accent/10 dark:bg-accent/15"
            : "hover:bg-black/[.02] dark:hover:bg-white/[.03]",
        )}
      >
        <Checkbox
          visible={selectionMode}
          state={checkState === "all" ? true : checkState === "some" ? "indeterminate" : false}
          onChange={onToggleSelect}
          collapsedClassName="-mr-2"
        />
        <div style={{ width: depth * 20 }} className="shrink-0" />
        {/* The screen's image stands in for the poster. */}
        <MediaThumbSlot item={poster.screen ?? poster.a1?.pages[0]} slotWidth={ROW_SLOT_W} slotHeight={ROW_SLOT_H} />

        <RowInfo
          title={
            <span className="flex min-w-0 items-center gap-0.5">
              <span className="truncate text-[15px] font-medium">{poster.name}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleExpanded();
                }}
                aria-label={isExpanded ? `Collapse ${poster.name}` : `Expand ${poster.name}`}
                className="press-ghost -m-1 ml-1 shrink-0 p-1 text-muted"
              >
                <Chevron open={isExpanded} />
              </button>
            </span>
          }
          date={formatDate(poster.created_at)}
          uploader={uploader}
        />
        {/* Its event's ticket page, beside its name as a shared folder's
            🔗 is — clicked without opening the poster or dragging it. */}
        {poster.link_url && (
          <a
            href={poster.link_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            title="Open the ticket page"
            aria-label={`Open the ticket page for ${poster.name}`}
            className="press-ghost -m-1 inline-flex shrink-0 items-center gap-1 p-1 text-[13px] text-muted hover:text-accent"
          >
            Tickets
            <OpenInIcon className="h-4 w-4" />
          </a>
        )}

        <RowColumn width="w-28">Poster</RowColumn>
        <RowColumn width="w-44">
          {fileCount} {fileCount === 1 ? "file" : "files"}
        </RowColumn>
        <RowColumn width="w-28" wide>{uploader}</RowColumn>
        <RowColumn width="w-20">{formatBytes(posterSize(poster))}</RowColumn>
        <RowColumn width="w-40" wide>{formatDate(poster.created_at)}</RowColumn>

        <RowMenu label={`${poster.name} actions`}>
          {fromFeed && <MenuItem onClick={() => setEditingText(true)}>Edit Poster…</MenuItem>}
          <MenuInfo>
            Poster · {fileCount} {fileCount === 1 ? "file" : "files"}
          </MenuInfo>
          <MenuInfo>{formatBytes(posterSize(poster))}</MenuInfo>
          <div className="my-1 border-t border-border" />
          {poster.folder_id && (
            <MenuItem disabled={pending} onClick={handleMoveToRoot}>
              Move to Root
            </MenuItem>
          )}
          <MenuItem danger disabled={pending} onClick={handleDelete}>
            Delete
          </MenuItem>
        </RowMenu>
      </div>
      {fromFeed && <PosterTextDialog sourceKey={poster.source_key!} open={editingText} onClose={() => setEditingText(false)} />}
    </>
  );
}
