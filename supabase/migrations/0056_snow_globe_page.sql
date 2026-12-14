-- Seeds the Snow Globe page, alongside the Clock (0014), the Lava Lamps
-- (0031, 0041), Glitter (0040) and the Website (0055): big flakes of snow
-- whirling round a picture in the middle of the screen. The picture is a
-- gingerbread house drawn by the page itself until one is uploaded for it
-- from its "⋯" menu in the library (Edit Snow Globe…), which is kept on the
-- row: a path in the media bucket, under pages/.
alter table media_items add column page_image_path text;

-- In the folder the clock is in, or the root if the clock has been filed
-- elsewhere. Safe to re-run: does nothing if it already exists.
insert into media_items (folder_id, name, storage_path, media_type, mime_type)
select
  (select folder_id from media_items where storage_path = 'page:clock'),
  'Snow Globe',
  'page:snowglobe',
  'page',
  'text/html'
where not exists (select 1 from media_items where storage_path = 'page:snowglobe');
