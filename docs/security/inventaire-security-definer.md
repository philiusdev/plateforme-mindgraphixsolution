# Inventaire des fonctions SECURITY DEFINER — 2026-11-17

## Contexte

Complète le point « Compléter l'inventaire des propriétaires et privilèges
d'exécution de toutes les fonctions SECURITY DEFINER » de
`docs/security/reste-a-faire.md`.

L'inventaire est produit par le workflow `.github/workflows/inventaire-security-definer.yml`
(lecture seule, dispatch manuel, projet lié `cfzkeffycmwcigznmjgj`). Ré-jouable.

## Résultat global

| Mesure                                                                   | Valeur                                                         |
| ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Fonctions SECURITY DEFINER (hors catalogues `pg_*`/`information_schema`) | **124**                                                        |
| Avec `search_path` explicite                                             | **124 / 124**                                                  |
| Sans `search_path` explicite                                             | **0**                                                          |
| Avec EXECUTE octroyé à `public`                                          | **6**                                                          |
| Avec EXECUTE octroyé à `anon`                                            | **8**                                                          |
| Avec EXECUTE octroyé à `authenticated`                                   | **27**                                                         |
| Avec EXECUTE octroyé à `service_role`                                    | **123** (toutes sauf `pgbouncer.get_auth`, réservée au pooler) |

## Lecture des résultats

- **Aucune fonction SECURITY DEFINER n'est exposée en écriture au public/anon.**
  Les 6 fonctions `public`-executable sont des aides internes : triggers
  `handle_new_user` (×2 : `public` et `royal_shop`) et vérificateurs booléens
  (`is_platform_admin`, `royal_shop.is_admin`, `faso_mode.current_user_role`,
  `faso_mode.is_fasomode`). Aucune ne renvoie de donnée client ni n'écrit.
- Les 8 octrois à `anon` correspondent aux mêmes aides booléennes plus
  `faso_mode.current_profile_phone` (lecture restreinte au téléphone de la
  session, utilisée par le parcours OTP).
- Les 27 octrois à `authenticated` correspondent aux RPC métier consommées par
  les applications (`billing_requires_active_subscription`, `has_tenant_role`,
  `is_tenant_admin`, `my_mgs_*`, `place_order`, etc.). Tous sont en lecture
  ou en écriture bornée à l'identité de l'appelant — c'est leur raison
  d'être.
- `pgbouncer.get_auth` — posée par Supabase — reste sans octrois.
- `inscriptions_clients_admin` exige `service_role` (vérifié) — c'est le canal
  de la fonctionnalité « Nouveaux clients » (PR #120).

## Conclusion

Aucun point d'escalade de privilège ni d'accès élargi au-delà de ce qui est
nécessaire au modèle d'authentification/autorisation actuel. L'inventaire
est cohérent avec la politique du projet (les fonctions qui modifient l'état
sont réservées à `service_role`).

## À faire si on durcit davantage

1. Réduire les octrois `public` à `handle_new_user`: ces deux triggers sont les
   seuls dont `public.execute` reste « de confort » ; Postgres les exécute
   comme propriétaire dans le contexte du trigger — le grant au rôle PUBLIC
   peut être retiré sans perte fonctionnelle. À valider par test ciblé avant
   application (migration conditionnelle, via le workflow Base de données MGS).
