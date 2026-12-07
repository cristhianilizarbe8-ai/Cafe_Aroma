-- =====================================================================
--  PASO 4 · FOTO DE PERFIL
--  Pega TODO esto en Supabase → SQL Editor → New query → Run.
--  Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================
alter table public.profiles add column if not exists avatar_url text;

-- Bucket público de lectura; límite de 2 MB y solo imágenes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Cada usuario solo puede escribir dentro de su propia carpeta: avatares/<su-uid>/...
drop policy if exists "avatares: lectura publica" on storage.objects;
drop policy if exists "avatares: sube propio"     on storage.objects;
drop policy if exists "avatares: edita propio"    on storage.objects;
drop policy if exists "avatares: borra propio"    on storage.objects;
create policy "avatares: lectura publica" on storage.objects
  for select using (bucket_id = 'avatares');
create policy "avatares: sube propio" on storage.objects
  for insert with check (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatares: edita propio" on storage.objects
  for update using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatares: borra propio" on storage.objects
  for delete using (bucket_id = 'avatares' and (storage.foldername(name))[1] = auth.uid()::text);
