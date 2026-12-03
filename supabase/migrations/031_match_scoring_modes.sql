-- 031: Per-match scoring format (decimal 10.9 or whole-number 10).
-- Existing matches retain decimal scoring to preserve their historical results.

alter table public.matches
  add column if not exists scoring_mode text not null default 'decimal'
  check (scoring_mode in ('decimal', 'whole'));

-- Once the first score exists, the scoring format cannot be changed.
create or replace function public.prevent_scoring_mode_change_after_scores()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.scoring_mode is distinct from old.scoring_mode
     and exists (select 1 from public.match_scores where match_id = old.id) then
    raise exception 'Scoring format is locked because scores have already been entered';
  end if;
  return new;
end;
$$;

drop trigger if exists matches_lock_scoring_mode on public.matches;
create trigger matches_lock_scoring_mode
before update of scoring_mode on public.matches
for each row execute function public.prevent_scoring_mode_change_after_scores();

-- Whole-number matches accept only integer shot values and integer sheet totals.
-- The existing check_match_score trigger continues to enforce the maximum score.
create or replace function public.validate_match_scoring_mode()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_mode text;
  v_val numeric;
  v_sheet numeric;
  v_row jsonb;
  v_el jsonb;
  v_i int;
  v_j int;
begin
  select scoring_mode into v_mode from public.matches where id = new.match_id;
  if v_mode = 'whole' then
    if new.sheet_scores is not null then
      foreach v_sheet in array new.sheet_scores loop
        if v_sheet is not null and v_sheet <> trunc(v_sheet) then
          raise exception 'Whole-number scoring accepts only integer sheet totals';
        end if;
      end loop;
    end if;

    if new.shot_scores is not null and jsonb_typeof(new.shot_scores) = 'array' then
      for v_i in 0 .. jsonb_array_length(new.shot_scores) - 1 loop
        v_row := new.shot_scores -> v_i;
        if jsonb_typeof(v_row) = 'array' then
          for v_j in 0 .. jsonb_array_length(v_row) - 1 loop
            v_el := v_row -> v_j;
            if jsonb_typeof(v_el) = 'number' then
              v_val := (v_el #>> '{}')::numeric;
              if v_val <> trunc(v_val) then
                raise exception 'Whole-number scoring accepts only integer shot values';
              end if;
            end if;
          end loop;
        end if;
      end loop;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists match_scores_validate_scoring_mode on public.match_scores;
create trigger match_scores_validate_scoring_mode
before insert or update of sheet_scores, shot_scores, match_id
on public.match_scores
for each row execute function public.validate_match_scoring_mode();
