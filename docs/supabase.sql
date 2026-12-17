-- Kytice z ruky – tabulka pro krátké odkazy (#s=ID).
-- Spustit jednou v Supabase: SQL Editor → New query → vložit → Run.

create table if not exists public.kytice (
  id         text primary key check (id ~ '^[a-z0-9]{6,16}$'),
  code       text not null check (length(code) <= 20000),
  created_at timestamptz not null default now()
);

alter table public.kytice enable row level security;

-- Kdokoli smí kytici uložit a podle ID přečíst. Měnit ani mazat nesmí nikdo zvenku.
drop policy if exists "kytice insert" on public.kytice;
create policy "kytice insert" on public.kytice for insert to anon with check (true);

drop policy if exists "kytice read" on public.kytice;
create policy "kytice read" on public.kytice for select to anon using (true);

grant insert, select on public.kytice to anon;
