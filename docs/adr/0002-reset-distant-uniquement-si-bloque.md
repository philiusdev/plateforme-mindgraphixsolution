# ADR 0002 — Réinitialisation distante d'un code personnel uniquement si le compte cible est bloqué

**Date** : 2026-11-18 · **Statut** : accepté (PR #149)

## Contexte

La réinitialisation distante du code personnel (`POST /api/admin/security-phrase/reset`)
permettait à un administrateur `platform_admins.manage` de remplacer le code de
n'importe quel compte à tout moment. Un compte volé aurait pu faire sauter la
protection d'un autre administrateur **sans que le blocage automatique
(essais répétés) puisse jamais intervenir**.

## Décision

Le reset distant n'est permis que si, au moment de la requête, le compte cible
remplit l'une des conditions :

- `locked_until > now()` (verrouillage actif), ou
- `failed_attempts ≥ 5` (seuil du blocage automatique).

Sinon : **403**. L'auto-réinitialisation par le titulaire
(`PATCH /api/admin/security-phrase`) reste possible à tout moment.

## Conséquences

- Un compte oublié n'est plus « secouru » à la demande : il passe par le
  mécanisme automatique (5 échecs) ou par la voie du titulaire.
- La route `unlock` reste alignée : le reset journalise `phrase_securite_reinit`.

## Vérification

`tests/admin-login-security.test.mjs` (extrait sur le HTTP reset : prérequis du
registre + verrou obligatoire), PR #149 mergée, prod `/api/health` → `ok`.
