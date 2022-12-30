FROM postgres:16-alpine
COPY --chmod=644 schema.sql /docker-entrypoint-initdb.d/01-schema.sql
COPY --chmod=644 seed.sql /docker-entrypoint-initdb.d/02-seed.sql
