-- The Snow Globe's picture, linked rather than copied: the library file it
-- shows, by id, so that a Replace of that file in the library (which
-- repoints the same row at the new file) reaches the screens straight away,
-- as it does for a picture shown on its own. Deleting the file puts the
-- gingerbread house back.
--
-- page_image_path (0056) stays for a picture copied for the globe before
-- this, shown until another is picked.
alter table media_items
  add column page_media_id uuid references media_items (id) on delete set null;
