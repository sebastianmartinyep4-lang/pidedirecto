-- Pedidos reales: negocios separados, carta, croquis y pedidos.
-- Reglas que esta base hace cumplir, aunque alguien se salte la app:
--   * un local solo ve y cambia lo suyo; el público no puede leer ninguna tabla;
--   * el público solo puede ver una carta activa, crear un pedido y seguir el suyo;
--   * un negocio no recibe pedidos hasta que un administrador lo activa;
--   * los precios y el total los calcula la base, no el celular del cliente.
-- Se ejecuta una sola vez en un proyecto nuevo de Supabase.

create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated;

-- ---------- tablas ----------
create table public.admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table public.negocios (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  nombre text not null check (length(trim(nombre)) between 1 and 60),
  categoria text not null default '' check (length(categoria) <= 60),
  whatsapp text not null default '' check (length(whatsapp) <= 25),
  direccion text not null default '' check (length(direccion) <= 200),
  color text not null default '#b3000f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'activo', 'pausado')),
  abierto boolean not null default false,
  formas text[] not null default '{local,retiro,delivery}' check (formas <@ '{local,retiro,delivery}'::text[]),
  demora int not null default 20 check (demora between 5 and 180),
  croquis jsonb not null default '[]' check (jsonb_typeof(croquis) = 'array' and length(croquis::text) <= 30000),
  creado timestamptz not null default now()
);

create table public.miembros (
  negocio_id uuid not null references public.negocios on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key (negocio_id, user_id)
);
create index on public.miembros (user_id);

create table public.platos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios on delete cascade,
  categoria text not null default 'Carta' check (length(trim(categoria)) between 1 and 60),
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  descripcion text not null default '' check (length(descripcion) <= 400),
  precio numeric(10,2) check (precio >= 0), -- vacío = precio pendiente, no se puede pedir
  foto text not null default '' check (foto = '' or foto ~ '^https://'),
  disponible boolean not null default true,
  -- [{"nombre":"Tamaño","valores":[{"n":"Entero","precio":8},{"n":"Medio"}]}]
  opciones jsonb not null default '[]' check (jsonb_typeof(opciones) = 'array' and length(opciones::text) <= 8000),
  orden int not null default 0,
  creado timestamptz not null default now()
);
create index on public.platos (negocio_id, orden);

create table public.pedidos (
  id uuid primary key, -- lo crea el celular: si reintenta por mala señal, no se duplica
  negocio_id uuid not null references public.negocios on delete cascade,
  num int not null,
  origen text not null check (origen in ('menu', 'local')),
  tipo text not null check (tipo in ('local', 'retiro', 'delivery')),
  mesa text not null default '',
  llegada text not null default '',
  cliente text not null default '',
  telefono text not null default '',
  direccion text not null default '',
  nota text not null default '',
  items jsonb not null, -- [{"nombre","detalle","cant","precio"}]
  total numeric(10,2) not null,
  estado text not null check (estado in ('nuevo', 'preparando', 'listo', 'entregado', 'rechazado', 'cancelado')),
  motivo text not null default '',
  para timestamptz, -- hora prometida
  mesa_libre boolean not null default false,
  huella text not null, -- para reconocer un reintento idéntico
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  unique (negocio_id, num)
);
create index on public.pedidos (negocio_id, creado desc);
create index on public.pedidos (negocio_id, estado) where estado in ('nuevo', 'preparando', 'listo');

create table privado.contadores (
  negocio_id uuid primary key references public.negocios on delete cascade,
  ultimo int not null default 0
);

-- ---------- permisos ----------
create function privado.es_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.admins where user_id = (select auth.uid())) $$;

create function privado.es_miembro(n uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.miembros where negocio_id = n and user_id = (select auth.uid())) $$;

revoke all on all functions in schema privado from public, anon;
grant execute on function privado.es_admin(), privado.es_miembro(uuid) to authenticated;

alter table public.admins enable row level security;
alter table public.negocios enable row level security;
alter table public.miembros enable row level security;
alter table public.platos enable row level security;
alter table public.pedidos enable row level security;
alter table privado.contadores enable row level security;

revoke all on public.admins, public.negocios, public.miembros, public.platos, public.pedidos from public, anon, authenticated;
grant select on public.admins, public.negocios, public.miembros, public.platos, public.pedidos to authenticated;
-- el estado, el enlace y la fecha de alta no los cambia el local
grant update (nombre, categoria, whatsapp, direccion, color, abierto, formas, demora, croquis) on public.negocios to authenticated;
grant insert (negocio_id, categoria, nombre, descripcion, precio, foto, disponible, opciones, orden) on public.platos to authenticated;
grant update (categoria, nombre, descripcion, precio, foto, disponible, opciones, orden) on public.platos to authenticated;
grant delete on public.platos to authenticated;

create policy "verse a sí mismo" on public.admins for select to authenticated using (user_id = (select auth.uid()));
create policy "ver mis membresías" on public.miembros for select to authenticated using (user_id = (select auth.uid()));
create policy "ver mi negocio" on public.negocios for select to authenticated using (privado.es_miembro(id) or (select privado.es_admin()));
create policy "cambiar mi negocio" on public.negocios for update to authenticated
  using (privado.es_miembro(id) or (select privado.es_admin())) with check (privado.es_miembro(id) or (select privado.es_admin()));
create policy "ver mis platos" on public.platos for select to authenticated using (privado.es_miembro(negocio_id) or (select privado.es_admin()));
create policy "agregar mis platos" on public.platos for insert to authenticated with check (privado.es_miembro(negocio_id) or (select privado.es_admin()));
create policy "cambiar mis platos" on public.platos for update to authenticated
  using (privado.es_miembro(negocio_id) or (select privado.es_admin())) with check (privado.es_miembro(negocio_id) or (select privado.es_admin()));
create policy "borrar mis platos" on public.platos for delete to authenticated using (privado.es_miembro(negocio_id) or (select privado.es_admin()));
-- El administrador NO ve pedidos: ahí hay nombres, teléfonos y direcciones de clientes.
create policy "ver mis pedidos" on public.pedidos for select to authenticated using (privado.es_miembro(negocio_id));

-- ---------- registro y aprobación ----------
create function public.registrar_negocio(p_nombre text, p_whatsapp text default '') returns public.negocios
language plpgsql security definer set search_path = '' as $$
declare
  yo uuid := auth.uid();
  base text;
  intento text;
  i int := 1;
  n public.negocios;
begin
  if yo is null then raise exception 'Entra con tu cuenta primero.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(yo::text, 0));
  if exists (select 1 from public.miembros where user_id = yo) then raise exception 'Esta cuenta ya tiene un local registrado.'; end if;
  if length(trim(coalesce(p_nombre, ''))) not between 1 and 60 then raise exception 'Escribe el nombre del local (hasta 60 letras).'; end if;
  if length(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g')) not between 9 and 15 then raise exception 'Escribe un WhatsApp válido.'; end if;
  base := trim(both '-' from left(trim(both '-' from regexp_replace(
    translate(lower(trim(p_nombre)), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc'), '[^a-z0-9]+', '-', 'g')), 50));
  if base = '' then base := 'local'; end if;
  intento := base;
  loop
    insert into public.negocios (slug, nombre, whatsapp) values (intento, trim(p_nombre), trim(p_whatsapp))
      on conflict (slug) do nothing returning * into n;
    exit when n.id is not null;
    i := i + 1;
    intento := base || '-' || i;
  end loop;
  insert into public.miembros values (n.id, yo);
  insert into privado.contadores (negocio_id) values (n.id);
  return n;
end $$;

create function public.cambiar_estado_negocio(p_negocio uuid, p_estado text) returns public.negocios
language plpgsql security definer set search_path = '' as $$
declare n public.negocios;
begin
  if not privado.es_admin() then raise exception 'Solo el administrador puede hacer esto.'; end if;
  if p_estado is null or p_estado not in ('activo', 'pausado') then raise exception 'Estado no válido.'; end if;
  update public.negocios set estado = p_estado where id = p_negocio returning * into n;
  if n.id is null then raise exception 'Ese local no existe.'; end if;
  return n;
end $$;

-- ---------- pedidos ----------
-- Convierte [{"plato":uuid,"cant":2,"op":[0,1]}] en líneas con nombre, detalle y precio de la carta.
create function privado.armar_items(p_negocio uuid, p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  linea jsonb; p public.platos; grupo jsonb; valor jsonb; g int; cual int;
  cant int; precio numeric; detalle text; salida jsonb := '[]';
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Agrega al menos un plato.'; end if;
  if jsonb_array_length(p_items) > 60 then raise exception 'El pedido tiene demasiados platos.'; end if;
  for linea in select * from jsonb_array_elements(p_items) loop
    begin
      cant := (linea->>'cant')::int;
      select * into p from public.platos where id = (linea->>'plato')::uuid and negocio_id = p_negocio;
    exception when others then raise exception 'El pedido no es válido.';
    end;
    if p.id is null then raise exception 'Un plato ya no está en la carta. Revisa tu pedido.' using errcode = 'PD002'; end if;
    if cant is null or cant not between 1 and 50 then raise exception 'Revisa la cantidad de %.', p.nombre; end if;
    if not p.disponible then raise exception '% se agotó. Quítalo del pedido.', p.nombre using errcode = 'PD002'; end if;
    precio := p.precio; detalle := ''; g := 0;
    for grupo in select * from jsonb_array_elements(p.opciones) loop
      begin
        cual := (linea->'op'->>g)::int;
      exception when others then cual := null;
      end;
      valor := case when cual >= 0 then grupo->'valores'->cual end;
      if valor is null then raise exception 'Elige % en %.', grupo->>'nombre', p.nombre using errcode = 'PD002'; end if;
      detalle := detalle || case when detalle = '' then '' else ', ' end || (valor->>'n');
      if jsonb_typeof(valor->'precio') = 'number' then precio := round((valor->>'precio')::numeric, 2); end if;
      g := g + 1;
    end loop;
    if precio is null or precio < 0 then raise exception '% todavía no tiene precio.', p.nombre using errcode = 'PD002'; end if;
    salida := salida || jsonb_build_object('nombre', p.nombre, 'detalle', detalle, 'cant', cant, 'precio', precio);
  end loop;
  return salida;
end $$;

-- Guarda el pedido. La usan crear_pedido (público) y tomar_orden (personal).
create function privado.guardar_pedido(p_id uuid, n public.negocios, p_origen text, d jsonb, p_total numeric) returns public.pedidos
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  o public.pedidos; lineas jsonb; suma numeric; marca text; numero int;
  tipo text := coalesce(d->>'tipo', '');
  mesa text := trim(coalesce(d->>'mesa', ''));
  llegada text := trim(coalesce(d->>'llegada', ''));
  cliente text := trim(coalesce(d->>'cliente', ''));
  telefono text := trim(coalesce(d->>'telefono', ''));
  direccion text := trim(coalesce(d->>'direccion', ''));
  nota text := trim(coalesce(d->>'nota', ''));
begin
  if p_id is null then raise exception 'El pedido no es válido.'; end if;
  marca := md5(d::text);
  -- un pedido a la vez por local: números seguidos y sin duplicados
  update privado.contadores set ultimo = ultimo + 1 where negocio_id = n.id returning ultimo into numero;
  select * into o from public.pedidos where id = p_id;
  if o.id is not null then
    update privado.contadores set ultimo = ultimo - 1 where negocio_id = n.id;
    if o.negocio_id = n.id and o.origen = p_origen and o.huella = marca then return o; end if;
    raise exception 'Este pedido ya se había enviado antes de tus últimos cambios.' using errcode = 'PD001';
  end if;

  if tipo not in ('local', 'retiro', 'delivery') then raise exception 'Elige cómo quieres el pedido.'; end if;
  if p_origen = 'menu' then
    if n.estado <> 'activo' or not n.abierto then raise exception 'El local no está recibiendo pedidos en este momento.' using errcode = 'PD002'; end if;
    if not tipo = any (n.formas) then raise exception 'El local no ofrece esa forma de pedir.' using errcode = 'PD002'; end if;
    if cliente = '' then raise exception 'Escribe tu nombre.'; end if;
    if length(regexp_replace(telefono, '\D', '', 'g')) not between 9 and 15 then raise exception 'Escribe un teléfono válido.'; end if;
    if (select count(*) from public.pedidos x where x.negocio_id = n.id and x.estado = 'nuevo'
        and right(regexp_replace(x.telefono, '\D', '', 'g'), 9) = right(regexp_replace(telefono, '\D', '', 'g'), 9)) >= 3
      then raise exception 'Ya tienes pedidos esperando respuesta del local.'; end if;
    if (select count(*) from public.pedidos x where x.negocio_id = n.id and x.estado = 'nuevo') >= 40
      then raise exception 'El local tiene muchos pedidos por aceptar. Intenta en unos minutos.'; end if;
  else
    if n.estado <> 'activo' then raise exception 'Tu local todavía no está activado.'; end if;
    if tipo = 'local' and mesa = '' then raise exception 'Elige la mesa.'; end if;
    if tipo <> 'local' and cliente = '' then raise exception 'Escribe el nombre del cliente.'; end if;
    if tipo = 'delivery' and telefono = '' then raise exception 'Escribe el teléfono.'; end if;
  end if;
  if tipo = 'delivery' and direccion = '' then raise exception 'Escribe la dirección de entrega.'; end if;
  if tipo <> 'local' then mesa := ''; llegada := ''; end if;
  if tipo <> 'delivery' then direccion := ''; end if;
  if mesa <> '' and not exists (select 1 from jsonb_array_elements(n.croquis) i where i->>'clase' = 'mesa' and i->>'n' = mesa)
    then raise exception 'La mesa % no existe en este local.', left(mesa, 14); end if;
  if length(cliente) > 80 or length(telefono) > 25 or length(direccion) > 250 or length(nota) > 300 or length(llegada) > 60
    then raise exception 'Uno de los textos es demasiado largo.'; end if;

  lineas := privado.armar_items(n.id, d->'items');
  select sum((i->>'cant')::int * (i->>'precio')::numeric) into suma from jsonb_array_elements(lineas) i;
  if suma > 9999 then raise exception 'El pedido es demasiado grande. Llama al local.'; end if;
  if p_total is distinct from suma then raise exception 'Los precios cambiaron. Revisa el nuevo total antes de enviar.' using errcode = 'PD002'; end if;

  insert into public.pedidos (id, negocio_id, num, origen, tipo, mesa, llegada, cliente, telefono, direccion, nota, items, total, estado, para, huella)
  values (p_id, n.id, numero, p_origen, tipo, mesa, llegada, cliente, telefono, direccion, nota, lineas, suma,
    case p_origen when 'menu' then 'nuevo' else 'preparando' end,
    case p_origen when 'menu' then null else now() + make_interval(mins => n.demora) end, marca)
  returning * into o;
  return o;
end $$;

-- Lo que el cliente puede saber de su pedido. Sin datos personales.
create function privado.resumen(o public.pedidos) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'num', o.num, 'estado', o.estado, 'tipo', o.tipo, 'mesa', o.mesa, 'motivo', o.motivo, 'para', o.para, 'total', o.total, 'creado', o.creado)
$$;

create function public.crear_pedido(p_id uuid, p_slug text, p_datos jsonb, p_total numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n public.negocios;
begin
  if length(p_datos::text) > 20000 then raise exception 'El pedido no es válido.'; end if;
  select * into n from public.negocios where slug = p_slug and estado <> 'pendiente';
  if n.id is null then raise exception 'Este local no existe.'; end if;
  return privado.resumen(privado.guardar_pedido(p_id, n, 'menu', p_datos, p_total));
end $$;

create function public.ver_pedido(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as
$$ select privado.resumen(o) from public.pedidos o where o.id = p_id $$;

create function public.tomar_orden(p_id uuid, p_negocio uuid, p_datos jsonb, p_total numeric) returns public.pedidos
language plpgsql security definer set search_path = '' as $$
declare n public.negocios;
begin
  if not privado.es_miembro(p_negocio) then raise exception 'No tienes acceso a este local.'; end if;
  select * into n from public.negocios where id = p_negocio;
  return privado.guardar_pedido(p_id, n, 'local', p_datos, p_total);
end $$;

-- p_de es el estado que la persona veía: si otro dispositivo ya lo cambió, no se pisa.
create function public.mover_pedido(p_id uuid, p_de text, p_a text, p_minutos int default null, p_motivo text default '') returns public.pedidos
language plpgsql security definer set search_path = '' as $$
declare o public.pedidos;
begin
  select * into o from public.pedidos where id = p_id for update;
  if o.id is null or not privado.es_miembro(o.negocio_id) then raise exception 'Ese pedido no existe.'; end if;
  if o.estado is distinct from p_de then raise exception 'Otro dispositivo ya cambió el pedido #%.', o.num using errcode = 'PD003'; end if;
  if (p_de, p_a) not in (('nuevo', 'preparando'), ('nuevo', 'rechazado'), ('preparando', 'listo'), ('preparando', 'cancelado'), ('listo', 'entregado'), ('listo', 'cancelado'))
    then raise exception 'Ese cambio no se puede hacer.'; end if;
  if p_a = 'preparando' and (p_minutos is null or p_minutos not between 1 and 240) then raise exception 'Elige en cuánto tiempo está listo.'; end if;
  if p_a in ('rechazado', 'cancelado') and trim(coalesce(p_motivo, '')) = '' then raise exception 'Elige el motivo.'; end if;
  update public.pedidos set estado = p_a, actualizado = now(),
    para = case when p_a = 'preparando' then now() + make_interval(mins => p_minutos) else para end,
    motivo = case when p_a in ('rechazado', 'cancelado') then left(trim(p_motivo), 120) else motivo end
  where id = p_id returning * into o;
  return o;
end $$;

create function public.liberar_mesa(p_negocio uuid, p_mesa text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_miembro(p_negocio) then raise exception 'No tienes acceso a este local.'; end if;
  if exists (select 1 from public.pedidos where negocio_id = p_negocio and mesa = p_mesa and estado in ('nuevo', 'preparando', 'listo'))
    then raise exception 'La mesa % todavía tiene pedidos sin terminar.', p_mesa; end if;
  update public.pedidos set mesa_libre = true, actualizado = now() where negocio_id = p_negocio and mesa = p_mesa and not mesa_libre;
end $$;

-- ---------- carta pública ----------
create function public.ver_carta(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', n.id, 'slug', n.slug, 'nombre', n.nombre, 'categoria', n.categoria, 'whatsapp', n.whatsapp, 'direccion', n.direccion,
    'color', n.color, 'recibe', n.estado = 'activo' and n.abierto, 'formas', n.formas,
    'mesas', coalesce((select jsonb_agg(i->>'n') from jsonb_array_elements(n.croquis) i where i->>'clase' = 'mesa'), '[]'),
    'menu', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'categoria', p.categoria, 'nombre', p.nombre, 'descripcion', p.descripcion,
      'precio', p.precio, 'foto', p.foto, 'disponible', p.disponible, 'opciones', p.opciones) order by p.orden, p.creado, p.id)
      from public.platos p where p.negocio_id = n.id), '[]'))
  from public.negocios n where n.slug = p_slug and n.estado <> 'pendiente'
$$;

-- ---------- quién puede llamar cada función ----------
revoke all on all functions in schema privado from public, anon, authenticated;
grant execute on function privado.es_admin(), privado.es_miembro(uuid) to authenticated;
revoke all on function public.registrar_negocio(text, text), public.cambiar_estado_negocio(uuid, text), public.crear_pedido(uuid, text, jsonb, numeric),
  public.ver_pedido(uuid), public.tomar_orden(uuid, uuid, jsonb, numeric), public.mover_pedido(uuid, text, text, int, text),
  public.liberar_mesa(uuid, text), public.ver_carta(text) from public, anon, authenticated;
grant execute on function public.ver_carta(text), public.crear_pedido(uuid, text, jsonb, numeric), public.ver_pedido(uuid) to anon, authenticated;
grant execute on function public.registrar_negocio(text, text), public.cambiar_estado_negocio(uuid, text), public.tomar_orden(uuid, uuid, jsonb, numeric),
  public.mover_pedido(uuid, text, text, int, text), public.liberar_mesa(uuid, text) to authenticated;

-- ---------- avisos en vivo ----------
alter publication supabase_realtime add table public.pedidos, public.platos, public.negocios;
