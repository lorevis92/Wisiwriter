-- Wisiwriter — migrazione 003: un solo documento originale per capitolo
-- * aggiunge processed_text (il testo al momento dell'ultima rielaborazione)
-- * crea la cronologia wisiwriter_original_versions
-- * unisce le sessioni di ogni capitolo nella prima (in ordine cronologico, separate da una riga vuota),
--   sposta lì i blocchi delle altre ed elimina le sessioni svuotate.
-- Nessun testo né mini-capitolo va perso. Si può eseguire più volte.
-- Richiede la migrazione 002.

begin;

alter table wisiwriter_sessions add column if not exists processed_text text;

create table if not exists wisiwriter_original_versions (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references wisiwriter_chapters(id) on delete cascade,
  text text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_wisiwriter_original_versions_chapter on wisiwriter_original_versions(chapter_id);

alter table wisiwriter_original_versions enable row level security;
drop policy if exists "anon_all" on wisiwriter_original_versions;
create policy "anon_all" on wisiwriter_original_versions for all to anon, authenticated using (true) with check (true);

-- Copia di sicurezza delle sessioni com'erano prima dell'unione (l'app non la usa)
create table if not exists wisiwriter_sessions_backup_003 as
  select * from wisiwriter_sessions;
alter table wisiwriter_sessions_backup_003 enable row level security;

do $$
declare
  ch record;
  first_id uuid;
  merged text;
  done_text text;
  last_processed timestamptz;
  last_updated timestamptz;
  merged_type text;
begin
  -- solo i capitoli ancora da sistemare: più sessioni, oppure rielaborati senza processed_text
  for ch in
    select chapter_id
    from wisiwriter_sessions
    group by chapter_id
    having count(*) > 1 or bool_or(processed_at is not null and processed_text is null)
  loop
    select id into first_id
    from wisiwriter_sessions
    where chapter_id = ch.chapter_id
    order by created_at, id
    limit 1;

    -- processed_text = testi già rielaborati (cioè con almeno un mini-capitolo).
    -- Un originale modificato dopo la rielaborazione è segnato con un marcatore,
    -- così la prossima "Rielabora" aggiorna i mini-capitoli invece di duplicarli.
    select
      string_agg(btrim(s.original_text, E' \n\r\t'), E'\n\n' order by s.created_at, s.id),
      string_agg(
        case
          when s.original_updated_at > s.processed_at then '[[ORIGINALE_MODIFICATO]]'
          else btrim(s.original_text, E' \n\r\t')
        end,
        E'\n\n' order by s.created_at, s.id
      ) filter (where s.done),
      max(s.processed_at) filter (where s.done),
      max(s.original_updated_at),
      case when count(distinct s.input_type) = 1 then min(s.input_type) else 'mixed' end
    into merged, done_text, last_processed, last_updated, merged_type
    from (
      select x.*,
        x.processed_at is not null and exists (select 1 from wisiwriter_blocks b where b.session_id = x.id) as done
      from wisiwriter_sessions x
      where x.chapter_id = ch.chapter_id
    ) s;

    update wisiwriter_blocks
    set session_id = first_id
    where session_id in (select id from wisiwriter_sessions where chapter_id = ch.chapter_id and id <> first_id);

    delete from wisiwriter_sessions where chapter_id = ch.chapter_id and id <> first_id;

    update wisiwriter_sessions
    set original_text = merged,
        processed_text = done_text,
        processed_at = case when done_text is null then null else last_processed end,
        original_updated_at = last_updated,
        input_type = merged_type
    where id = first_id;
  end loop;
end $$;

-- Prima versione in cronologia per ogni capitolo che non ne ha ancora
insert into wisiwriter_original_versions (chapter_id, text, created_at)
select s.chapter_id, s.original_text, coalesce(s.original_updated_at, s.created_at)
from wisiwriter_sessions s
where not exists (select 1 from wisiwriter_original_versions v where v.chapter_id = s.chapter_id);

-- Da qui in poi: una sola riga per capitolo
create unique index if not exists idx_wisiwriter_sessions_one_per_chapter on wisiwriter_sessions(chapter_id);

commit;
