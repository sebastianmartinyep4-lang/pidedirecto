-- Notificaciones: al cliente cuando el local responde, al local cuando entra un pedido del menú y al administrador cuando se registra un negocio.
-- El cambio en public.pedidos llama a la función "avisar" (supabase/functions/avisar), que es quien las envía.
-- En cada proyecto hay que decir una vez dónde está esa función:
--   insert into privado.ajustes values ('funcion_avisos', 'https://<proyecto>.supabase.co/functions/v1/avisar');
create extension if not exists pg_net with schema extensions;

create table privado.ajustes (clave text primary key, valor text not null);

create table privado.avisos_cliente (
  pedido uuid not null references public.pedidos on delete cascade,
  endpoint text not null, p256dh text not null, auth text not null,
  avisado text not null, -- último estado que el cliente ya conoce
  primary key (pedido, endpoint)
);
create table privado.avisos_local (
  endpoint text primary key, p256dh text not null, auth text not null,
  negocio_id uuid references public.negocios on delete cascade, -- vacío: administrador, solo avisos de registros
  user_id uuid not null references auth.users on delete cascade
);
create index on privado.avisos_local (negocio_id);
create table privado.avisos_nuevos (pedido uuid primary key references public.pedidos on delete cascade); -- ya avisados al local
create table privado.avisos_registros (negocio uuid primary key references public.negocios on delete cascade); -- ya avisados al administrador
alter table privado.ajustes enable row level security;
alter table privado.avisos_cliente enable row level security;
alter table privado.avisos_local enable row level security;
alter table privado.avisos_nuevos enable row level security;
alter table privado.avisos_registros enable row level security;

-- Solo se envía a los servicios de notificaciones de los navegadores, nunca a otra dirección.
create function privado.revisar_suscripcion(s jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(s->>'endpoint', '') !~ '^https://(([a-z0-9-]+\.)*google\.com|fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
    or length(s->>'endpoint') > 1000
    or coalesce(s->'keys'->>'p256dh', '') !~ '^[A-Za-z0-9_-]{80,100}=*$' or coalesce(s->'keys'->>'auth', '') !~ '^[A-Za-z0-9_-]{16,40}=*$'
    then raise exception 'Este navegador no permite notificaciones.'; end if;
end $$;

create function public.clave_avisos() returns text
language sql stable security definer set search_path = '' as $$ select valor from privado.ajustes where clave = 'vapid_publica' $$;

create function public.avisar_cliente(p_pedido uuid, p_suscripcion jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare e text;
begin
  perform privado.revisar_suscripcion(p_suscripcion);
  select estado into e from public.pedidos where id = p_pedido and origen = 'menu' for update;
  if e is null then raise exception 'Ese pedido no existe.'; end if;
  if e in ('entregado', 'rechazado', 'cancelado') then return true; end if;
  if (select count(*) from privado.avisos_cliente where pedido = p_pedido) >= 5 then return false; end if;
  insert into privado.avisos_cliente (pedido, endpoint, p256dh, auth, avisado)
    values (p_pedido, p_suscripcion->>'endpoint', p_suscripcion->'keys'->>'p256dh', p_suscripcion->'keys'->>'auth', e)
    on conflict do nothing;
  return true;
end $$;

create function public.avisar_local(p_negocio uuid, p_suscripcion jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (case when p_negocio is null then privado.es_admin() else privado.es_miembro(p_negocio) end) then raise exception 'No tienes acceso a este local.'; end if;
  perform privado.revisar_suscripcion(p_suscripcion);
  insert into privado.avisos_local as a (endpoint, p256dh, auth, negocio_id, user_id)
    values (p_suscripcion->>'endpoint', p_suscripcion->'keys'->>'p256dh', p_suscripcion->'keys'->>'auth', p_negocio, (select auth.uid()))
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id,
      negocio_id = case when a.user_id = excluded.user_id then coalesce(excluded.negocio_id, a.negocio_id) else excluded.negocio_id end;
end $$;
create function public.no_avisar_local(p_endpoint text) returns void
language sql security definer set search_path = '' as
$$ delete from privado.avisos_local where endpoint = p_endpoint and user_id = (select auth.uid()) $$;

-- ---------- solo para la función "avisar" ----------
-- Lo que falta avisar de un pedido. Lo marca como avisado al entregarlo: llamarla dos veces no repite el aviso.
create function public.avisos_por_enviar(p_pedido uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.pedidos; n public.negocios; titulo text; texto text; r jsonb := '[]';
begin
  select * into o from public.pedidos where id = p_pedido for update;
  if o.id is null then return r; end if;
  select * into n from public.negocios where id = o.negocio_id;

  if o.origen = 'menu' and o.estado = 'nuevo' then
    insert into privado.avisos_nuevos values (o.id) on conflict do nothing;
    if found then
      select coalesce(jsonb_agg(jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth, 'aviso', jsonb_build_object(
        'titulo', 'Pedido nuevo #' || o.num || ' por aceptar',
        'texto', case o.tipo when 'local' then 'Comer aquí' || case when o.mesa <> '' then ', mesa ' || o.mesa else '' end when 'retiro' then 'Para llevar' else 'Domicilio' end || ' · $' || o.total,
        'tag', 'local-' || o.id, 'url', 'local/'))), '[]') into r
      from privado.avisos_local a where a.negocio_id = n.id;
    end if;
    return r;
  end if;

  titulo := case o.estado
    when 'preparando' then n.nombre || ' aceptó tu pedido' when 'rechazado' then n.nombre || ' rechazó tu pedido' when 'cancelado' then n.nombre || ' canceló tu pedido'
    when 'listo' then 'Tu pedido está listo' when 'entregado' then case when o.tipo = 'delivery' then 'Tu pedido va en camino' end end;
  texto := 'Pedido #' || o.num || '. ' || case o.estado
    when 'preparando' then 'Estará listo cerca de las ' || to_char(o.para at time zone 'America/Guayaquil', 'HH24:MI') || '.'
    when 'listo' then case o.tipo when 'retiro' then 'Ya puedes pasar por él.' when 'delivery' then 'Sale pronto a tu dirección.' else 'Ya te lo llevan.' end
    when 'entregado' then 'Salió a tu dirección.' else 'Motivo: ' || o.motivo || '.' end;
  with x as (update privado.avisos_cliente set avisado = o.estado where pedido = o.id and avisado <> o.estado returning *)
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', x.endpoint, 'p256dh', x.p256dh, 'auth', x.auth,
      'aviso', jsonb_build_object('titulo', titulo, 'texto', texto, 'tag', 'pedido-' || o.id, 'url', 'carta/?n=' || n.slug || case when o.mesa <> '' then '&mesa=' || o.mesa else '' end))), '[]') into r from x;
  if o.estado in ('entregado', 'rechazado', 'cancelado') then delete from privado.avisos_cliente where pedido = o.id; end if;
  return case when titulo is null then '[]' else r end;
end $$;
-- Un negocio nuevo se avisa a los dispositivos de los administradores.
create function public.registro_por_avisar(p_negocio uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.negocios; r jsonb;
begin
  select * into n from public.negocios where id = p_negocio;
  if n.id is null then return '[]'; end if;
  insert into privado.avisos_registros values (n.id) on conflict do nothing;
  if not found then return '[]'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', a.endpoint, 'p256dh', a.p256dh, 'auth', a.auth, 'aviso', jsonb_build_object(
    'titulo', 'Se registró un negocio', 'texto', n.nombre || '. Revísalo en la lista de locales.', 'tag', 'registro-' || n.id, 'url', 'local/'))), '[]') into r
  from privado.avisos_local a join public.admins d on d.user_id = a.user_id;
  return r;
end $$;
create function public.avisos_quitar(p_endpoints text[]) returns void
language sql security definer set search_path = '' as $$
  delete from privado.avisos_cliente where endpoint = any(p_endpoints);
  delete from privado.avisos_local where endpoint = any(p_endpoints);
$$;
-- Las claves con que se firman los envíos: la función las crea la primera vez y se quedan en la base.
create function public.avisos_claves(p_publica text default null, p_privada text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_publica is not null and p_privada is not null then
    insert into privado.ajustes values ('vapid', jsonb_build_object('publica', p_publica, 'privada', p_privada)::text) on conflict do nothing;
    if found then insert into privado.ajustes values ('vapid_publica', p_publica); end if;
  end if;
  return (select valor::jsonb from privado.ajustes where clave = 'vapid');
end $$;

create function privado.llamar_avisar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  select valor into u from privado.ajustes where clave = 'funcion_avisos';
  if u is not null and (exists (select 1 from privado.avisos_cliente where pedido = new.id)
    or (tg_op = 'INSERT' and exists (select 1 from privado.avisos_local where negocio_id = new.negocio_id))) then
    perform net.http_post(url := u, body := jsonb_build_object('pedido', new.id));
  end if;
  return null;
exception when others then
  raise warning 'aviso no enviado: %', sqlerrm; -- un aviso que falla nunca detiene un pedido
  return null;
end $$;
create trigger avisar_nuevo after insert on public.pedidos for each row when (new.origen = 'menu') execute function privado.llamar_avisar();
create trigger avisar_cambio after update of estado on public.pedidos for each row when (new.origen = 'menu' and old.estado is distinct from new.estado) execute function privado.llamar_avisar();

create function privado.llamar_registro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  select valor into u from privado.ajustes where clave = 'funcion_avisos';
  if u is not null then perform net.http_post(url := u, body := jsonb_build_object('negocio', new.id)); end if;
  return null;
exception when others then
  raise warning 'aviso no enviado: %', sqlerrm;
  return null;
end $$;
create trigger avisar_registro after insert on public.negocios for each row execute function privado.llamar_registro();

-- ---------- rechazar un registro ----------
alter table public.negocios drop constraint negocios_estado_check,
  add constraint negocios_estado_check check (estado in ('pendiente', 'activo', 'pausado', 'rechazado'));
create or replace function public.cambiar_estado_negocio(p_negocio uuid, p_estado text) returns public.negocios
language plpgsql security definer set search_path = '' as $$
declare n public.negocios;
begin
  if not privado.es_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  if p_estado is null or p_estado not in ('activo', 'pausado', 'rechazado') then raise exception 'Estado no válido.'; end if;
  -- rechazar es solo para registros sin aprobar; a un local que ya trabaja se le pausa
  update public.negocios set estado = p_estado where id = p_negocio and (p_estado <> 'rechazado' or estado in ('pendiente', 'rechazado')) returning * into n;
  if n.id is null then raise exception 'Ese cambio no se puede hacer. Actualiza la lista.'; end if;
  return n;
end $$;
create or replace function public.ver_carta(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', n.id, 'slug', n.slug, 'nombre', n.nombre, 'categoria', n.categoria, 'whatsapp', n.whatsapp, 'direccion', n.direccion,
    'color', n.color, 'recibe', n.estado = 'activo' and n.abierto, 'formas', n.formas,
    'mesas', coalesce((select jsonb_agg(i->>'n') from jsonb_array_elements(n.croquis) i where i->>'clase' = 'mesa'), '[]'),
    'menu', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'categoria', p.categoria, 'nombre', p.nombre, 'descripcion', p.descripcion,
      'precio', p.precio, 'foto', p.foto, 'disponible', p.disponible, 'opciones', p.opciones) order by p.orden, p.creado, p.id)
      from public.platos p where p.negocio_id = n.id), '[]'))
  from public.negocios n where n.slug = p_slug and n.estado not in ('pendiente', 'rechazado')
$$;

revoke all on function privado.revisar_suscripcion(jsonb), privado.llamar_avisar(), privado.llamar_registro() from public, anon, authenticated;
revoke all on function public.clave_avisos(), public.avisar_cliente(uuid, jsonb), public.avisar_local(uuid, jsonb), public.no_avisar_local(text),
  public.avisos_por_enviar(uuid), public.registro_por_avisar(uuid), public.avisos_quitar(text[]), public.avisos_claves(text, text) from public, anon, authenticated;
grant execute on function public.clave_avisos(), public.avisar_cliente(uuid, jsonb) to anon, authenticated;
grant execute on function public.avisar_local(uuid, jsonb), public.no_avisar_local(text) to authenticated;
grant execute on function public.avisos_por_enviar(uuid), public.registro_por_avisar(uuid), public.avisos_quitar(text[]), public.avisos_claves(text, text) to service_role;
