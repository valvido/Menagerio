-- The Demo page and its Reset are gone: the Demo button now plays the
-- scenarios out in the browser, without touching the database. Drops what
-- migration demo_reset added.

drop function if exists private.reset_demo_day();
drop function if exists private.restore_demo_rows(text, text[]);
drop function if exists private.take_demo_seed();
drop table if exists private.demo_seed;
