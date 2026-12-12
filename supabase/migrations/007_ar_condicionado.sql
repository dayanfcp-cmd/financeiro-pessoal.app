-- =====================================================================
-- 007 — Ar-condicionado (SmartThings)
--
-- Rodar no SQL Editor do Supabase, uma vez. Idempotente.
--
-- Guarda o acesso ao SmartThings da casa (login OAuth). O token de acesso
-- vale 24h e o de renovação troca a cada uso, então o servidor grava os dois
-- de novo a cada renovação. RLS ligada SEM políticas: só o servidor (service
-- role) lê e grava; o navegador nunca vê os tokens.
-- =====================================================================

create table if not exists public.smartthings_conexao (
  household_id   uuid primary key,
  access_token   text not null,
  refresh_token  text not null,
  expira_em      timestamptz not null,
  conectado_por  uuid references auth.users(id) on delete set null,
  updated_at     timestamptz not null default now()
);

alter table public.smartthings_conexao enable row level security;
