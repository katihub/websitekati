# NowTech Center — La vitrine

Le site public de la boutique NowTech Center : catalogue, recherche, fiches
produit, panier, devis, commande (avec ou sans compte), paiement mobile et
suivi. Il ne garde presque rien en propre : produits, prix, stock, bannières et
comptoirs viennent de l'API, et les comptes clients de Supabase.

Next.js 16 · React · Tailwind CSS · hébergé sur Vercel

## Le tutoriel

[`documentation/tutoriel-vitrine.pdf`](documentation/tutoriel-vitrine.pdf) :
ce qui se change depuis le panel et ce qui demande une nouvelle version, les
variables, la mise en ligne sur Vercel, le chemin d'un changement jusqu'au site,
et le dépannage. Sa source est `documentation/tutoriel-vitrine.html`.

L'installation complète de la boutique (serveur, API, Supabase, puis cette
vitrine) est décrite par le guide d'installation livré avec l'API
(`livraison/guide-installation.pdf`).

## Les variables

Le modèle commenté est [`.env.example`](.env.example) : l'adresse de l'API,
l'adresse et la clé publique de Supabase, le secret partagé avec l'API, et un
complément facultatif d'adresses d'images. En production, elles se collent dans
Vercel ; le générateur du kit d'installation de l'API les écrit toutes.

La rédaction assistée des fiches du catalogue marchand utilise `OPENAI_API_KEY`
uniquement côté serveur. `OPENAI_PRODUCT_COPY_MODEL` permet de changer de modèle
sans modifier le code. Ces deux variables doivent être configurées dans
l'environnement d'hébergement, puis le site doit être redéployé.

L'enregistrement développeur Merchant API est disponible une seule fois par
projet Google Cloud via `POST /api/google-merchant/register`. Configurez les
variables `GOOGLE_MERCHANT_*` et `GOOGLE_SERVICE_ACCOUNT_*` dans l'environnement
serveur, ainsi qu'un `GOOGLE_MERCHANT_REGISTRATION_SECRET` aléatoire. Envoyez
ce dernier dans l'en-tête `x-merchant-registration-secret` lors de l'appel.
En local, configurez `GOOGLE_SERVICE_ACCOUNT_JSON_PATH` avec le chemin absolu du
JSON et gardez ce fichier hors du dépôt et des dossiers synchronisés. Configurez
aussi `GOOGLE_MERCHANT_REGISTRATION_SECRET_PATH` vers un fichier contenant un
secret aléatoire conservé hors des dossiers synchronisés. Sur Vercel, utilisez
les variables privées `GOOGLE_SERVICE_ACCOUNT_EMAIL`,
`GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` et `GOOGLE_MERCHANT_REGISTRATION_SECRET`
à la place. N'exposez jamais la clé privée ou le secret au navigateur. Le compte
Merchant doit être un compte de production avec site vérifié, et l'identité
utilisée pour l'appel doit disposer des droits ADMIN. L'adresse développeur doit
être liée à un compte Google et ne peut pas être une adresse de compte de service.

La synchronisation des offres publiques vers cette source se lance via
`/api/google-merchant/sync`. Elle envoie les offres tarifées avec photo et achat
direct, en français, en XAF et pour le Cameroun; les offres « devis uniquement »
sont ignorées. Les offres retirées du catalogue sont supprimées de cette source
uniquement si elles portent l'identifiant géré par KatiMarket. Configurez
`GOOGLE_MERCHANT_CATALOG_API_URL` avec l'URL interne du backend sur le réseau
Coolify (par exemple `http://backend:3001`, en utilisant le nom réseau et le
port réels) afin que la synchronisation serveur ne passe pas par Cloudflare.
`REVALIDATION_SECRET` doit correspondre au secret partagé avec le backend.
Sur Coolify, configurez une tâche planifiée quotidienne qui appelle la route;
`vercel.json` ne programme la synchronisation que pour les déploiements Vercel.
Pour une exécution manuelle, configurez
`GOOGLE_MERCHANT_SYNC_SECRET` (ou son chemin local) et envoyez-le dans
`Authorization: Bearer …` ou `x-merchant-sync-secret`. Le JSON de compte de
service et le secret restent privés côté serveur. Les mises à jour de la source
peuvent prendre plusieurs minutes à apparaître dans les produits traités.

Pour le catalogue Meta/Facebook, configurez l'URL de flux
`https://www.katimarket.com/feeds/meta-catalog.xml` dans Commerce Manager. Ce flux
RSS/XML est actualisé toutes les heures et ne contient que les offres avec prix,
photo HTTPS et état reconnu.

Le pixel Meta `1229182953014452` envoie les `AddToCart` du navigateur et l'API
Conversions avec le même `event_id`, pour permettre leur déduplication. Pour
activer l'envoi serveur, créez un jeton d'accès à l'API Conversions dans le
Gestionnaire d'événements, puis configurez `META_CONVERSIONS_API_ACCESS_TOKEN`
dans les variables serveur de Coolify avant de redéployer. Ne préfixez pas ce
secret avec `NEXT_PUBLIC_` et ne le partagez pas dans le navigateur.
L'adresse IP transmise à Meta vient de `cf-connecting-ip`, ou à défaut de la
première adresse valide de `x-forwarded-for`. Le serveur n'utilise pas
`x-real-ip`, qui peut être l'adresse partagée d'un proxy. Si aucun de ces
en-têtes ne contient une IP valide, l'adresse IP est omise de l'événement.

## Développer

Il faut Node.js 20.9 ou plus récent.

```bash
npm install
cp .env.example .env.local   # puis le remplir
npm run dev                  # http://localhost:3000
```

Avant de pousser : `npm run typecheck`, `npm run lint` et `npm run build`.
