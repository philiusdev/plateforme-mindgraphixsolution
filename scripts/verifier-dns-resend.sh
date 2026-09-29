#!/usr/bin/env bash
# Verifie que les enregistrements DNS de Resend sont bien en place.
#
# Ce controle ne dit pas si Resend a verifie le domaine, seulement si les
# enregistrements repondent comme attendu. Resend peut rester en attente
# alors que le DNS est bon.
#
# Usage : bash scripts/verifier-dns-resend.sh [domaine]

set -uo pipefail

DOMAINE="${1:-mindgraphix.bf}"
ATTENDU_MX="feedback-smtp.us-east-1.amazonses.com"
ATTENDU_CNAME="send.forge.rmta.net"
ATTENDU_SPF="amazonses.com"

# Certains environnements (conteneurs, hotes sans acces au port 53) ne
# repondent pas a dig. On passe alors par DNS-over-HTTPS, qui passe par le
# meme chemin reseau que le reste.
DOH="https://dns.google/resolve"

doh() {
  local nom="$1" type="$2"
  curl -s --max-time 15 "$DOH?name=$nom&type=$type" 2>/dev/null
}

resoudre() {
  local nom="$1" type="$2"
  local sortie
  sortie=$(dig +short "$type" "$nom" 2>/dev/null)
  if [ -n "$sortie" ]; then
    printf '%s' "$sortie"
    return 0
  fi

  # Repli sur DoH, et sur le code de statut : 3 veut dire NXDOMAIN, donc le
  # nom n'existe pas du tout, ce qui n'est pas la meme chose qu'une absence
  # d'enregistrement.
  doh "$nom" "$type" | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      try {
        const j = JSON.parse(s);
        if (j.Status === 3) { console.log("NXDOMAIN"); return; }
        if (!j.Answer) return;
        for (const a of j.Answer) {
          if (a.type === 5) console.log(a.data.replace(/\.$/, ""));
          else if (a.type === 15) console.log(a.data.split(" ")[0].replace(/"/g, ""));
          else if (a.type === 16) console.log(a.data.replace(/"/g, ""));
        }
      } catch {}
    });
  '
}

verifier() {
  local type="$1" nom="$2" attendu="$3"
  local trouve
  trouve=$(resoudre "$nom" "$type")

  if [ "$trouve" = "NXDOMAIN" ]; then
    printf '  \033[31mdomaine inexistant\033[0m %s\n' "$nom"
    KO=$((KO + 1))
    return
  fi
  if [ -z "$trouve" ]; then
    printf '  \033[31manque\033[0m   %-5s %s\n' "$type" "$nom"
    KO=$((KO + 1))
    return
  fi
  if [ -n "$attendu" ] && ! printf '%s' "$trouve" | grep -qF "$attendu"; then
    printf '  \033[31mdifferent\033[0m %-5s %s\n' "$type" "$nom"
    printf '           attendu : %s\n' "$attendu"
    printf '           trouve  : %s\n' "$trouve"
    KO=$((KO + 1))
    return
  fi
  printf '  \033[32mok\033[0m       %-5s %s\n' "$type" "$nom"
  OK=$((OK + 1))
}

OK=0
KO=0

echo "Verification DNS pour $DOMAINE"
echo
verifier TXT "resend._domainkey.$DOMAINE" ""
verifier MX  "send.$DOMAINE" "$ATTENDU_MX"
verifier TXT "send.$DOMAINE" "$ATTENDU_SPF"
verifier CNAME "rsend.$DOMAINE" "$ATTENDU_CNAME"

echo
if [ "$KO" -eq 0 ]; then
  printf '\033[32mLes %d enregistrements repondent.\033[0m\n' "$OK"
  echo "Relance la configuration pour que Resend confirme :"
  echo "  node scripts/configurer-resend.mjs"
  exit 0
fi

# NXDOMAIN n'est pas la meme chose qu'un enregistrement absent : le domaine
# n'existe pas du tout. C'est bloquant, pas une question de propagation.
if [ "$(resoudre "$DOMAINE" NS)" = "NXDOMAIN" ]; then
  printf '\033[31mLe domaine %s n existe pas dans le DNS.\033[0m\n' "$DOMAINE"
  echo
  echo "Tant qu'il n'est pas enregistre, Resend ne peut pas le verifier, et aucun"
  echo "client ne peut recevoir un email depuis cette adresse. Ce n'est pas un"
  echo "detail de configuration : le domaine doit d'abord exister."
  exit 1
fi

printf '\n%d enregistrement(s) sans reponse sur %d.\n' "$KO" "$((OK + KO))"
echo "Le domaine existe, donc c'est probablement de la propagation, quelques"
echo "heures. Le cas le plus courant reste le sous-domaine que le registrar"
echo "refuse : mets alors le nom a la racine du domaine et la valeur sous le"
echo "nom, sur la meme ligne."
