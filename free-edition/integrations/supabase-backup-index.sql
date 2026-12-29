-- Dedicated Orbit Backup project only. Stores metadata, never document content.
-- Run in the Supabase SQL editor / migration tool. Set a SHA-256 hash in
-- orbit_backup_private.writer_key before using the write RPC.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists orbit_backup_private;
revoke all on schema orbit_backup_private from public, anon, authenticated;
create table if not exists orbit_backup_private.writer_key (
  slot boolean primary key default true check(slot),
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$')
);
revoke all on orbit_backup_private.writer_key from public, anon, authenticated;
create table if not exists public.orbit_backup_index (
  backup_id uuid primary key,
  created_at timestamptz not null,
  workspace_label text not null check(length(workspace_label) between 1 and 100),
  drive_file_id text not null unique check(length(drive_file_id) between 8 and 200),
  filename text not null check(length(filename) between 1 and 200),
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  bytes bigint not null check(bytes between 1 and 8388608),
  counts jsonb not null check(jsonb_typeof(counts) = 'object'),
  verified_at timestamptz not null default now()
);
alter table public.orbit_backup_index enable row level security;
revoke all on public.orbit_backup_index from public, anon, authenticated;
create index if not exists orbit_backup_index_created_idx on public.orbit_backup_index(created_at desc);
create or replace function public.orbit_record_backup(
  p_backup_id uuid, p_created_at timestamptz, p_workspace_label text,
  p_drive_file_id text, p_filename text, p_sha256 text, p_bytes bigint, p_counts jsonb
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_key text;
begin
  -- Only this narrow create-only operation is exposed. The caller must possess
  -- the separate random writer key. Gateway publishable keys alone cannot write.
  v_key := coalesce(current_setting('request.headers', true)::json->>'x-orbit-index-key','');
  if length(v_key) <> 64 or not exists(
    select 1 from orbit_backup_private.writer_key w
    where w.sha256 = encode(extensions.digest(v_key,'sha256'),'hex')
  ) then raise exception 'Invalid backup index credential' using errcode='42501'; end if;
  if octet_length(p_counts::text)>2048 then raise exception 'Counts too large'; end if;
  insert into public.orbit_backup_index(backup_id,created_at,workspace_label,drive_file_id,filename,sha256,bytes,counts)
  values(p_backup_id,p_created_at,p_workspace_label,p_drive_file_id,p_filename,p_sha256,p_bytes,p_counts)
  on conflict(backup_id) do nothing;
  return exists(select 1 from public.orbit_backup_index b where b.backup_id=p_backup_id
    and b.drive_file_id=p_drive_file_id and b.sha256=p_sha256 and b.bytes=p_bytes);
end;
$$;
revoke all on function public.orbit_record_backup(uuid,timestamptz,text,text,text,text,bigint,jsonb) from public, authenticated;
grant execute on function public.orbit_record_backup(uuid,timestamptz,text,text,text,text,bigint,jsonb) to anon;
