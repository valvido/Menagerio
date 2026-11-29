-- Photos a guest attaches to a chat message (a dirty flat, a broken boiler).
--
-- The server uploads them (writes go through the server) into the private
-- bucket guest-photos, at <reservation id>/<uuid>.<ext>, and the guest's
-- message lists their paths. The browser reads a photo with a signed URL:
-- a guest only for their own reservation's folder, Guest Communication and
-- Guest Experience (admin) for every guest.

alter table messages
  add column photo_paths text[] not null default '{}',
  add constraint messages_photos_few check (cardinality(photo_paths) <= 4),
  add constraint messages_photos_from_guests check (author_kind = 'guest' or photo_paths = '{}');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guest-photos', 'guest-photos', false, 4194304, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Reading only: nobody but the server (service role, past RLS) writes to the bucket.
create policy "guest reads own photos, admin reads all" on storage.objects for select to authenticated using (
  bucket_id = 'guest-photos'
  and (
    (select private.is_admin())
    or (storage.foldername(name))[1] = (select private.guest_reservation_id())
  )
);
