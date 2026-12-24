-- Things that exist only on Supabase: the photo bucket. Skipped by the local test database.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
