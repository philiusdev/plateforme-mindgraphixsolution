-- Réparation : colonnes d'authentification NULL sur le backend commun
--
-- Symptôme : POST /auth/v1/token et POST /auth/v1/otp renvoyaient 500
-- ("Database error querying schema" / "Database error finding user")
-- pour tout utilisateur EXISTANT, alors qu'une adresse inconnue renvoyait
-- 400 invalid_credentials. Le service Auth était sain (health 200) et le
-- schéma auth était strictement identique à celui d'un projet fonctionnel
-- (mêmes tables, fonctions, index, colonnes, types, ACL et roles).
--
-- Cause : les comptes avaient été dupliqués par INSERT SQL direct plutôt
-- que créés via l'API Auth. Les lignes portaient NULL sur quatre colonnes
-- que GoTrue scanne dans des champs Go non nullables. Le SELECT aboutissait
-- bien (visible en pg_stat_activity, state=idle) mais la lecture du
-- résultat échouait : "converting NULL to string is unsupported".
--
-- Preuve : sur le projet témoin, les mêmes colonnes valent '' et non NULL.
--
-- GoTrue écrit '' lui-même à l'origine ; la correction rétablit donc la
-- valeur qu'il attend, et non un format inventé. coalesce() rend
-- l'opération idempotente.

update auth.users
   set confirmation_token     = coalesce(confirmation_token, ''),
       email_change           = coalesce(email_change, ''),
       email_change_token_new = coalesce(email_change_token_new, ''),
       recovery_token         = coalesce(recovery_token, '')
 where confirmation_token is null
    or email_change is null
    or email_change_token_new is null
    or recovery_token is null;

-- Vérification attendue : 0
select count(*) as restants_null
  from auth.users
 where confirmation_token is null
    or email_change is null
    or email_change_token_new is null
    or recovery_token is null;
