-- Menagerio's own demo data. Committed, unlike seed.sql, and run after it
-- (see [db.seed] in config.toml).
--
-- Rows that point at Arbio's data are guarded, so this file also runs when
-- data/ is missing and the Arbio tables are empty.

-- Demo accounts: staff and one owner --------------------------------------------
--
-- Shared password: menagerio-demo. The online project has the same accounts
-- with the same password, so the demo guide works on both (demo data only:
-- the password is public in this repo).
-- The owner, Frau Weiß, signs in with her company's email, as the hook finds
-- owners by the email on their record in people.
-- No role here: the access token hook (app_foundation migration) finds each
-- email in people at sign-in and sets role, person_id and team_id. Without
-- data/ loaded, these accounts sign in with no role.
-- GoTrue needs the token columns to be '' rather than null, or sign-in fails.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  '00000000-0000-0000-0000-000000000000', s.id, 'authenticated', 'authenticated', s.email,
  extensions.crypt('menagerio-demo', extensions.gen_salt('bf')), now(),
  '', '', '', '',
  jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
  jsonb_build_object('name', s.name),
  now(), now()
from (values
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a01'::uuid, 'aylin.demir@arbio.example',      'Aylin Demir'),      -- Guest Communication → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a02'::uuid, 'priya.menon@arbio.example',      'Priya Menon'),      -- Guest Experience → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a03'::uuid, 'lena.hartmann@arbio.example',    'Lena Hartmann'),    -- Guest Communication → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a04'::uuid, 'marek.nowak@arbio.example',      'Marek Nowak'),      -- Guest Communication, night phone → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a05'::uuid, 'jonas.albrecht@arbio.example',   'Jonas Albrecht'),   -- Property Management Berlin → management
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a06'::uuid, 'sophie.wendt@arbio.example',     'Sophie Wendt'),     -- Property Management Berlin, on call → management
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a07'::uuid, 'katharina.gruber@arbio.example', 'Katharina Gruber'), -- Property Management Vienna → management
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a08'::uuid, 'felix.brandt@arbio.example',     'Felix Brandt'),     -- Central Ops → central_ops
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a09'::uuid, 'nadia.rossi@arbio.example',      'Nadia Rossi'),      -- FinOps → finops
  -- Owner of the four Lindenhof flats; the email is on Lindenhof Grundbesitz GmbH in people → owner
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a0a'::uuid, 'kontakt@lindenhof-grundbesitz.example', 'Frau Weiß')
) as s (id, email, name);

insert into auth.identities (user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true, 'phone_verified', false),
  now(), now(), now()
from auth.users u
where u.id::text like '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a%';

-- The playbook (rules, workflows and their versions) is in seed_playbook.sql,
-- run after this file.

-- Building management (package 22) -------------------------------------------------
--
-- Arbio's data names no Hausverwaltung, so each property gets one here, with a
-- made-up address (.example never delivers). The agent drafts its emergency
-- email to this contact.

insert into building_contacts (place_resource_id, name, email, emergency_phone)
select v.place, v.name, v.email, v.phone
from (values
  ('prp-0efd576848a5', 'Hausverwaltung Lindenhof', 'notdienst@hv-lindenhof.example', '+49 30 5550 1180'),
  ('prp-2907a8a99479', 'Hausverwaltung Kanalblick', 'notdienst@hv-kanalblick.example', '+49 30 5550 2290'),
  ('prp-2a58d584daf5', 'Hausverwaltung Hofgarten', 'notfall@hv-hofgarten.example', '+43 1 5550 3310'),
  ('prp-6ba760f356ae', 'Hausverwaltung Stadtbahnbogen', 'notfall@hv-stadtbahnbogen.example', '+43 1 5550 4420')
) as v (place, name, email, phone)
where exists (select 1 from properties p where p.resource_id = v.place);

