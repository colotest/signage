-- Snow Globe additions: pictures people upload into a folder of the
-- globe's choosing (its inbox, with the folder's upload link to hand out),
-- each worked into the globe's picture — Claude looks at the two and
-- writes the edit, FLUX.2 makes it (see lib/snowGlobe/additions.ts). A
-- finished one waits to be looked over in Edit Snow Globe, unless the
-- globe takes them as they come (page_auto_apply).
alter table media_items
  add column page_inbox_folder_id uuid references folders (id) on delete set null,
  add column page_auto_apply boolean not null default false;

create table snow_globe_additions (
  id uuid primary key default gen_random_uuid(),
  globe_id uuid not null references media_items (id) on delete cascade,
  -- The upload, kept by name too in case it's deleted before it's done.
  source_id uuid references media_items (id) on delete set null,
  source_name text not null,
  -- pending → working → ready (waiting to be looked over) → applied, or
  -- declined (Claude wouldn't put it in), failed, or discarded.
  status text not null default 'pending'
    check (status in ('pending', 'working', 'ready', 'applied', 'declined', 'failed', 'discarded')),
  -- Claude's word on it, or what went wrong, to show in Edit Snow Globe.
  note text,
  -- What FLUX was asked to do.
  prompt text,
  -- The picture it was made from, and what it made: paths in the media
  -- bucket. The result is the globe's own (under pages/snowglobe/); the
  -- base is kept so an applied addition can be undone.
  base_path text,
  base_mime text,
  base_width integer,
  base_height integer,
  result_path text,
  result_width integer,
  result_height integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_snow_globe_additions_globe on snow_globe_additions (globe_id, created_at desc);
create index idx_snow_globe_additions_status on snow_globe_additions (status) where status in ('pending', 'working');

alter table snow_globe_additions enable row level security;

-- Public read like the library itself; writes stay service_role-only.
create policy "public read snow_globe_additions" on snow_globe_additions for select using (true);

-- Live, so Edit Snow Globe follows one from upload to finished.
alter publication supabase_realtime add table snow_globe_additions;
