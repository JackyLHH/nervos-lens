-- Nervos Lens private daily counters. Run in a dedicated Supabase project.
-- Replace the placeholder in lens_stats.allowed with the lowercase SHA-256 hex digest of
-- the server's high-entropy LENS_STATS_SECRET (hash the UTF-8 string).
create schema lens_stats;
revoke all on schema lens_stats from public, anon, authenticated;
grant usage on schema lens_stats to anon;

create table lens_stats.days (
  day date not null,
  section text not null check (section in
    ('today','feed','x','nervos-talk','reddit','telegram','analysis','digest','issue','event','methodology')),
  views bigint not null default 0,
  measured bigint not null default 0,
  active_ms bigint not null default 0,
  pdf bigint not null default 0,
  jpg bigint not null default 0,
  markdown bigint not null default 0,
  share_x bigint not null default 0,
  originals bigint not null default 0,
  primary key (day, section)
);

-- One probabilistic counter per day. No IP, browser signature, page history or user row.
create table lens_stats.reach (
  day date primary key,
  slots bit(65536) default B'0'::bit(65536),
  occupied integer not null default 0
);
alter table lens_stats.days enable row level security;
alter table lens_stats.reach enable row level security;

create function lens_stats.allowed() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(encode(sha256(convert_to(
    current_setting('request.headers', true)::jsonb ->> 'x-lens-key', 'UTF8'
  )), 'hex') = '__SERVER_KEY_SHA256__', false)
$$;
revoke all on function lens_stats.allowed() from public, authenticated;
grant execute on function lens_stats.allowed() to anon;
grant select, insert, update on lens_stats.days, lens_stats.reach to anon;
create policy server_counters on lens_stats.days for all to anon
  using ((select lens_stats.allowed())) with check ((select lens_stats.allowed()));
create policy server_reach on lens_stats.reach for all to anon
  using ((select lens_stats.allowed())) with check ((select lens_stats.allowed()));

create function public.lens_record(p_day date, p_section text, p_kind text,
    p_slot integer, p_ms integer, p_first boolean)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  utc_day date := (now() at time zone 'UTC')::date;
begin
  if not lens_stats.allowed() then raise insufficient_privilege; end if;
  if p_day not between utc_day - 1 and utc_day or p_kind is null
     or p_kind not in ('view','time','pdf','jpg','markdown','shareX','originals')
     or (p_kind = 'time' and (p_ms is null or p_ms not between 1 and 60000 or p_first is null))
     or (p_kind = 'view' and (p_slot is null or p_slot not between 0 and 65535)) then
    raise exception 'Invalid audience measurement';
  end if;
  insert into lens_stats.days as d
    (day,section,views,measured,active_ms,pdf,jpg,markdown,share_x,originals)
  values (p_day,p_section,(p_kind = 'view')::int,(p_kind = 'time' and p_first)::int,
          case when p_kind = 'time' then p_ms else 0 end,
          (p_kind = 'pdf')::int,(p_kind = 'jpg')::int,(p_kind = 'markdown')::int,
          (p_kind = 'shareX')::int,(p_kind = 'originals')::int)
  on conflict (day,section) do update set
    views=d.views+excluded.views, measured=d.measured+excluded.measured,
    active_ms=d.active_ms+excluded.active_ms, pdf=d.pdf+excluded.pdf,
    jpg=d.jpg+excluded.jpg, markdown=d.markdown+excluded.markdown,
    share_x=d.share_x+excluded.share_x, originals=d.originals+excluded.originals;
  if p_kind = 'view' then
    insert into lens_stats.reach as r (day,slots,occupied)
      values (p_day, set_bit(B'0'::bit(65536),p_slot,1),1)
      on conflict (day) do update set slots=set_bit(r.slots,p_slot,1), occupied=r.occupied+1
      where get_bit(r.slots,p_slot)=0;
  end if;
end
$$;

create function public.lens_report() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if not lens_stats.allowed() then raise insufficient_privilege; end if;
  with totals as (
    select day, coalesce(section, 'all') as section,
      sum(views) as views, sum(measured) as measured, sum(active_ms) as "activeMs",
      sum(pdf) as pdf, sum(jpg) as jpg, sum(markdown) as markdown,
      sum(share_x) as "shareX", sum(originals) as originals
    from lens_stats.days where day >= (now() at time zone 'UTC')::date - 364
    group by grouping sets ((day,section),(day))
  )
  select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('visitors',
    case when section = 'all' and r.occupied > 0 then
      least(t.views, round(-65536 * ln(greatest(1,65536-r.occupied)/65536.0)))
    else 0 end) order by t.day desc, t.section), '[]'::jsonb) into result
  from totals t left join lens_stats.reach r using (day);
  return result;
end
$$;
revoke all on function public.lens_record(date,text,text,integer,integer,boolean), public.lens_report()
  from public, anon, authenticated;
grant execute on function public.lens_record(date,text,text,integer,integer,boolean), public.lens_report() to anon;

create extension if not exists pg_cron;
select cron.schedule('lens-audience-retention','12 0 * * *', $job$
  update lens_stats.reach set slots=null where day < (now() at time zone 'UTC')::date - 1 and slots is not null;
  delete from lens_stats.days where day < (now() at time zone 'UTC')::date - 364;
  delete from lens_stats.reach where day < (now() at time zone 'UTC')::date - 364;
$job$);
