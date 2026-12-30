-- El cliente recibe una notificación por cada paso. Antes compartían etiqueta y "listo" borraba "aceptó tu pedido"; "entregado" solo avisaba a domicilio.
create or replace function public.avisos_por_enviar(p_pedido uuid) returns jsonb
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
    when 'listo' then 'Tu pedido está listo' when 'entregado' then case when o.tipo = 'delivery' then 'Tu pedido va en camino' else 'Pedido entregado' end end;
  texto := 'Pedido #' || o.num || '. ' || case o.estado
    when 'preparando' then 'Estará listo cerca de las ' || to_char(o.para at time zone 'America/Guayaquil', 'HH24:MI') || '.'
    when 'listo' then case o.tipo when 'retiro' then 'Ya puedes pasar por él.' when 'delivery' then 'Sale pronto a tu dirección.' else 'Ya te lo llevan.' end
    when 'entregado' then case when o.tipo = 'delivery' then 'Salió a tu dirección.' else 'Gracias por pedir directo.' end else 'Motivo: ' || o.motivo || '.' end;
  with x as (update privado.avisos_cliente set avisado = o.estado where pedido = o.id and avisado <> o.estado returning *)
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', x.endpoint, 'p256dh', x.p256dh, 'auth', x.auth,
      'aviso', jsonb_build_object('titulo', titulo, 'texto', texto, 'tag', 'pedido-' || o.id || '-' || o.estado, 'url', 'carta/?n=' || n.slug || case when o.mesa <> '' then '&mesa=' || o.mesa else '' end))), '[]') into r from x;
  if o.estado in ('entregado', 'rechazado', 'cancelado') then delete from privado.avisos_cliente where pedido = o.id; end if;
  return case when titulo is null then '[]' else r end;
end $$;
