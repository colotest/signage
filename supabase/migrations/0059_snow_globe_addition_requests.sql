-- What the person sending a picture to the Snow Globe asked for: where in
-- the scene it should go, in their own words, typed on the upload page (or
-- changed in Snow Globe Additions). The instruction FLUX gets is built
-- around it (see lib/snowGlobe/additions.ts) and kept in prompt, as before.
alter table snow_globe_additions add column request text;
