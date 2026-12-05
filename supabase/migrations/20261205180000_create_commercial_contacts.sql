-- Agenda comercial: contatos de SESI, SENAI, SESC e demais clientes.
create table if not exists public.commercial_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_name text not null,
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default 'SP',
  segment text not null default '',
  frequently_quotes boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default timezone('utc'::text, now())
);

alter table public.commercial_contacts enable row level security;
grant select, insert, update, delete on public.commercial_contacts to authenticated;

drop policy if exists commercial_contacts_select on public.commercial_contacts;
drop policy if exists commercial_contacts_insert on public.commercial_contacts;
drop policy if exists commercial_contacts_update on public.commercial_contacts;
drop policy if exists commercial_contacts_delete on public.commercial_contacts;

create policy commercial_contacts_select on public.commercial_contacts
  for select to authenticated using (auth.uid() is not null);
create policy commercial_contacts_insert on public.commercial_contacts
  for insert to authenticated with check (auth.uid() is not null);
create policy commercial_contacts_update on public.commercial_contacts
  for update to authenticated using (auth.uid() is not null) with check (auth.uid() is not null);
create policy commercial_contacts_delete on public.commercial_contacts
  for delete to authenticated using (auth.uid() is not null);
