# L'image de la console MEGGA (console.megga.ai) : Next.js en sortie autonome (output: "standalone"), servie par Node.
# Le conteneur du Worker megga-console (hebergement/) la construit depuis ce dossier ; la CI la construit et la démarre une
# fois (.github/workflows/console.yml, job image). Ni le serveur d'agents de l'essai ni l'atelier d'essai (agents/) n'y
# entrent (.dockerignore).
# Les images de base par leur empreinte, comme socle/Dockerfile : l'image ne dépend pas du jour où elle est construite.
# linux/amd64 : la plateforme des conteneurs de Cloudflare.

FROM --platform=linux/amd64 node:24.22.1-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS construction
WORKDIR /console
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build
# L'outil de la migration en un seul fichier (migration/construire.mjs, phase 6, lot 3) : la sortie autonome de Next ne
# porte ni ses sources TypeScript, ni better-auth, ni kysely. pg reste dehors : la sortie autonome le porte déjà.
RUN node migration/construire.mjs .outils/migration.mjs

# Litestream, la recopie de la base de l'option B (docs/base-cloudflare/phase-6.md, section 3.3 ; ADR-006) : la même
# version et la même empreinte SHA-256 publiée par GitHub que socle/Dockerfile, installé ici, jamais au démarrage d'un
# conteneur. Le changer : la capture des opérations et l'aller et retour de l'intégration continue d'abord. Dans un étage à
# part : l'archive (17,5 Mo) ne reste pas dans l'image, seul le binaire passe.
FROM --platform=linux/amd64 node:24.22.1-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS litestream
ADD --checksum=sha256:d3687b9fd0f2e9426bbd3da828429ff3f1dfc5c9b74d54fdf028e4ee510e7dea \
    https://github.com/benbjohnson/litestream/releases/download/v0.5.18/litestream-0.5.18-linux-x86_64.tar.gz /tmp/litestream.tar.gz
RUN tar -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream && test "$(litestream version)" = "0.5.18"

FROM --platform=linux/amd64 node:24.22.1-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c

# Passé à la construction : le commit. /api/sante le rend ; le Worker le remplace au démarrage par l'étiquette du déploiement.
ARG CONSOLE_REVISION=inconnue
LABEL org.opencontainers.image.title="megga-console" \
      org.opencontainers.image.revision="${CONSOLE_REVISION}"

# CONSOLE_IMAGE : la console tourne dans son image, celle de la production. Sa garde (src/lib/donnees/recopie.ts) y refuse un
# fichier SQLite que rien ne recopie. Posée ici seulement : ni la construction (next build ouvre la base pour pré-rendre
# des routes), ni le poste, ni les essais.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    COPILOTKIT_TELEMETRY_DISABLED=true \
    CONSOLE_REVISION=${CONSOLE_REVISION} \
    CONSOLE_IMAGE=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

WORKDIR /console
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/litestream
COPY --from=construction /console/.next/standalone ./
COPY --from=construction /console/.next/static ./.next/static
# Les fichiers publics (les logos des applications, copiés sur notre domaine, sous-lot 26.1 du plan 26) : la sortie
# autonome de Next ne les porte pas.
COPY --from=construction /console/public ./public
# L'amorce (amorce/amorce.mjs, sans dépendance, hors de Next) et ses services à part (restauration.mjs, migration.mjs,
# lot 3) ; ses essais n'entrent pas dans l'image. Les sauvegardes chiffrées (sauvegarde/, lot 5, sans dépendance) : l'export
# (/interne/exporter) et la restauration depuis un export. L'outil de la migration, construit plus haut. La présence de
# migration.mjs fait annoncer la version 3 de l'échange (amorce.mjs, protocoles) ; sans l'outil, le service « migration »
# refuse tout de suite, avec la raison (migration.mjs, migrer).
COPY amorce/*.mjs ./amorce/
COPY sauvegarde/*.mjs ./sauvegarde/
COPY --from=construction /console/.outils/migration.mjs ./amorce/outils/migration.mjs
# Hors de l'option B, la base est Postgres (CONSOLE_BASE_URL) ; un essai de l'image sans elle nomme son fichier SQLite
# (CONSOLE_BASE) dans .donnees, le seul dossier de l'application où l'utilisateur sans droits peut écrire.
# /data : la base de l'option B et l'état de Litestream (le disque éphémère du conteneur), à l'utilisateur node.
RUN mkdir .donnees /data && chown node:node .donnees /data
USER node

EXPOSE 3000
# L'amorce : sans MEGGA_RECOPIE=1, elle se remplace par « node amorce/console.mjs server.js » (ses routes internes, puis
# la console) ; avec, elle restaure la base, vérifiée contre le témoin, puis la confie à Litestream, qui lance la console.
CMD ["node", "amorce/amorce.mjs"]
