-- The old app's 17 gym-region slugs are gone from the code (ADR 0031): a muscle is a leaf or a group.
-- An exercise that still named one would stop this here, on its foreign key, instead of losing a share.
delete from app.muscles where kind = 'legacy';
alter table app.muscles drop constraint muscles_kind_check;
alter table app.muscles add constraint muscles_kind_check check (kind in ('leaf', 'group'));
