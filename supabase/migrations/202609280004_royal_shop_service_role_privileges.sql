grant usage on schema royal_shop to service_role;
grant all privileges on all tables in schema royal_shop to service_role;
grant all privileges on all sequences in schema royal_shop to service_role;
grant execute on all functions in schema royal_shop to service_role;

alter default privileges for role postgres in schema royal_shop
  grant all privileges on tables to service_role;
alter default privileges for role postgres in schema royal_shop
  grant all privileges on sequences to service_role;
alter default privileges for role postgres in schema royal_shop
  grant execute on functions to service_role;
