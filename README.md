# Frigo Chef

Un frigo partagé, des idées de recettes et un chef. Hébergement : Cloudflare Workers + base D1, créée au premier déploiement.

1. Cloudflare > Workers & Pages > Create > importer ce dépôt. Commande de déploiement : `npx wrangler deploy`.
2. Dans le Worker, Settings > Variables and Secrets : ajouter le secret `CODE`, 12 caractères minimum. C'est le code de la maison, à entrer une fois par téléphone. Le changer déconnecte tout le monde.
3. Ouvrir l'adresse du site, entrer le code, puis Carnet > Sauvegarde pour importer ses données.

IA : modèle gratuit de Cloudflare (10 000 neurones par jour, partagés avec les autres applis du compte), 150 demandes par jour au plus. Ne jamais écrire le code dans ce dépôt, qui est public.
