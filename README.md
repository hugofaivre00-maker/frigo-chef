# Frigo Chef

Un frigo partagé, des idées de recettes et un chef. Hébergement : Cloudflare Workers + base D1, créée au premier déploiement.

1. Cloudflare > Workers & Pages > Create > importer ce dépôt. Commande de déploiement : `npx wrangler deploy`.
2. Ouvrir l'adresse du site. Aucun code ni compte : chaque visiteur reçoit son propre frigo, retenu sur son téléphone.
3. « Partager ce frigo » crée un lien valable 7 jours, pour avoir le même frigo à plusieurs.

IA : modèle gratuit de Cloudflare (10 000 neurones par jour, partagés avec les autres applis du compte), 60 demandes par frigo et 200 en tout par jour au plus.
