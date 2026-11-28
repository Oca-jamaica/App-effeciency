-- Weekly goals: a task whose remaining work the scheduler spreads evenly over the days left until it is
-- due ("revise 3 hours this week"), rather than doing as much as possible as early as possible.
alter table public.tasks
  add column spread_until_due boolean default false;
