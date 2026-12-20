# L'image unique des agents MEGGA : la même chez Cloudflare, en Suisse et chez le client.
# Publiée et signée par .github/workflows/publier.yml (docs/deploiement.md, « Publier une version »).
# Le service de fiche PDF (fiche/, Typst, et pdfme pour revenir en arrière) : ses dépendances, installées à part ; seuls
# Node et le service passent. Typst est un module natif (linux-x64-gnu) : l'étage reste en amd64 et glibc, comme l'image.
# Les images de base par leur empreinte : l'image signée ne dépend pas du jour où elle est construite.
FROM --platform=linux/amd64 node:22.11.0-slim@sha256:f035ba7ffee18f67200e2eb8018e0f13c954ec16338f264940f701997e3c12da AS fiche
WORKDIR /fiche
COPY fiche/package.json fiche/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY fiche/src ./src
COPY fiche/modeles ./modeles
# Le module natif de Typst se charge ici : un binaire absent ou d'une autre architecture fait échouer la construction,
# pas la première fiche en service (relecture du 16.12.2026).
RUN node -e "require('@myriaddreamin/typst-ts-node-compiler').NodeCompiler.create()"

FROM --platform=linux/amd64 python:3.12-slim@sha256:5e2bdb1b0d542d5039cffb8181c65930093949194a65c365dfb1b0fe13a4fa5b

# Passés à la construction : la version (celle de pyproject.toml) et le commit.
ARG MEGGA_VERSION=dev
ARG MEGGA_REVISION=inconnue
LABEL org.opencontainers.image.title="megga-agents" \
      org.opencontainers.image.version="${MEGGA_VERSION}" \
      org.opencontainers.image.revision="${MEGGA_REVISION}" \
      org.opencontainers.image.source="https://github.com/megga/megga-agents"

# PYTHONNOUSERSITE : un .pth posé dans ~/.local par un processus compromis ne s'exécute dans aucun Python de l'image.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONNOUSERSITE=1 \
    AGNO_TELEMETRY=false \
    MEGGA_REVISION=${MEGGA_REVISION} \
    PORT=8080

WORKDIR /app
# Litestream, la recopie de la base de l'option B (docs/base-cloudflare/README.md, section 5.5 ; ADR-006) : épinglé par
# sa version et par l'empreinte SHA-256 que publie GitHub, installé ici, jamais au démarrage d'un conteneur. Le changer :
# la capture des opérations et l'aller et retour de l'intégration continue d'abord (tests/test_amorce.py).
ADD --checksum=sha256:d3687b9fd0f2e9426bbd3da828429ff3f1dfc5c9b74d54fdf028e4ee510e7dea \
    https://github.com/benbjohnson/litestream/releases/download/v0.5.18/litestream-0.5.18-linux-x86_64.tar.gz /tmp/litestream.tar.gz
# Exécutable sans être lisible par l'utilisateur agent (root, 0711) : le noyau Linux rend alors Litestream non
# « dumpable » (would_dump, fs/exec.c), et un autre processus de l'agent ne lit plus son environnement (/proc/<pid>/environ).
RUN tar -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream && rm /tmp/litestream.tar.gz \
    && chown root:root /usr/local/bin/litestream && chmod 0711 /usr/local/bin/litestream \
    && test "$(litestream version)" = "0.5.18"
COPY --from=fiche /usr/local/bin/node /usr/local/bin/node
COPY --from=fiche /fiche ./fiche
COPY pyproject.toml ./
COPY noyau ./noyau
COPY packs ./packs
COPY atelier ./atelier
COPY pilote ./pilote
# La clé publique cosign de MEGGA (scripts/cle_signature.sh), quand elle existe : le pilote vérifie avec elle
# chaque image qu'on lui propose (le Dockerfile, toujours là, évite l'échec de COPY sans la clé).
COPY socle/Dockerfile socle/cosign.pu[b] ./socle/
# /data : la base locale d'une cellule passée à l'option B, et l'état de Litestream (disque éphémère du conteneur).
RUN if [ -f socle/cosign.pub ]; then cp socle/cosign.pub noyau/cosign.pub; fi \
    && pip install --no-cache-dir . && useradd --create-home --uid 10001 agent \
    && mkdir /sauvegardes /data && chown agent /sauvegardes /data
USER agent

EXPOSE 8080
# L'amorce (noyau/amorce.py) : sans MEGGA_RECOPIE=1, elle lance le noyau tel quel ; avec, elle restaure la base,
# vérifiée contre le témoin, puis la confie à Litestream.
CMD ["python", "-m", "noyau.amorce"]
