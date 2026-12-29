-- Período del precio de los alquileres temporarios (noche/semana/quincena/mes).
-- Concepto propio de CMPROP, se guarda por meli_item_id. Sin fila = 'noche'.

create table if not exists public.publicacion_periodo_precio (
  meli_item_id text primary key,
  periodo      text not null check (periodo in ('noche', 'semana', 'quincena', 'mes')),
  updated_at   timestamptz not null default now()
);

-- Solo acceso vía service_role (server-side).
alter table public.publicacion_periodo_precio enable row level security;
