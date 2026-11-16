/**
 * Double de `@/lib/admin-step-up-http` pour les tests d'echec.
 *
 * La reauthentification reelle exige un code personnel recent ; la rejeter
 * ferait echouer les tests avant que la dependance en panne ne soit
 * sollicitee. Le double absorbe la reauthentification : les tests verifient
 * les pannes de Vercel et de Supabase, pas la chaine de step-up.
 */

export async function exigerReauthentification() {
  return null;
}
