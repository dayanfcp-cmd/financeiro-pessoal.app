-- =====================================================================
-- 006 — Central de contas do mês (tela A Pagar)
--
-- Rodar no SQL Editor do Supabase (projeto financeiro-pessoal), uma vez.
-- É idempotente: pode rodar de novo sem quebrar nada.
--
-- O que muda:
--  1. recurring_bills  — contas fixas (energia, internet, água, cartão, MBA...)
--  2. commitments      — ganha Pix copia e cola, linha digitável, recebedor,
--                         vínculo com a conta fixa, mês de competência,
--                         "aguardando fatura", data do pagamento e comprovante
--  3. push_subscriptions — celulares que recebem o aviso de vencimento
--  4. commitment_alerts  — registro dos avisos já enviados (não repetir)
-- =====================================================================

-- 1. Contas fixas -------------------------------------------------------
create table if not exists public.recurring_bills (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome            text not null,
  category_id     uuid references public.categories(id) on delete set null,
  dia_vencimento  smallint not null check (dia_vencimento between 1 and 31),
  valor_estimado  numeric(12,2),
  forma           text not null default 'boleto'
                  check (forma in ('pix', 'boleto', 'debito_automatico', 'outro')),
  -- e-mail que manda a fatura (só o endereço). Vazio = entra à mão.
  remetente_email text,
  ativo           boolean not null default true,
  created_at      timestamptz not null default now()
);

alter table public.recurring_bills enable row level security;

drop policy if exists recurring_bills_dono on public.recurring_bills;
create policy recurring_bills_dono on public.recurring_bills
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- um remetente aponta para uma conta fixa só (casamento sem ambiguidade)
create unique index if not exists recurring_bills_remetente_unico
  on public.recurring_bills (user_id, lower(remetente_email))
  where remetente_email is not null and ativo;

-- 2. Compromissos (contas a pagar) ---------------------------------------
alter table public.commitments
  add column if not exists recurring_bill_id uuid references public.recurring_bills(id) on delete set null,
  add column if not exists competencia       date,       -- 1º dia do mês a que a conta pertence
  add column if not exists pix_copia_cola    text,
  add column if not exists linha_digitavel   text,       -- só dígitos
  add column if not exists beneficiario      text,       -- nome de quem recebe (lido do Pix ou do boleto)
  add column if not exists origem            text not null default 'manual',
  add column if not exists aguardando_fatura boolean not null default false,
  add column if not exists email_message_id  text,
  add column if not exists pago_em           date,
  add column if not exists receipt_id        uuid references public.receipts(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'commitments_origem_check'
  ) then
    alter table public.commitments
      add constraint commitments_origem_check
      check (origem in ('manual', 'pdf', 'email', 'fixa'));
  end if;
end $$;

-- uma ocorrência por conta fixa por mês
create unique index if not exists commitments_fixa_por_mes
  on public.commitments (recurring_bill_id, competencia)
  where recurring_bill_id is not null;

-- preenche a competência dos compromissos antigos
update public.commitments
   set competencia = date_trunc('month', data_vencimento)::date
 where competencia is null;

-- 3. Celulares inscritos para o aviso ------------------------------------
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_dono on public.push_subscriptions;
create policy push_subscriptions_dono on public.push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 4. Avisos já enviados ---------------------------------------------------
-- Só o servidor (service role) lê e grava: RLS ligado e sem política.
create table if not exists public.commitment_alerts (
  commitment_id uuid not null references public.commitments(id) on delete cascade,
  tipo          text not null check (tipo in ('3dias', 'hoje', 'vencida')),
  enviado_em    timestamptz not null default now(),
  primary key (commitment_id, tipo)
);

alter table public.commitment_alerts enable row level security;

-- 5. Data da última alteração das contas (usada por /api/contas/pendentes) --
alter table public.commitments add column if not exists updated_at timestamptz not null default now();

create or replace function public.tocar_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists commitments_updated_at on public.commitments;
create trigger commitments_updated_at
  before update on public.commitments
  for each row execute function public.tocar_updated_at();
