FROM postgres:16-alpine
COPY --chmod=644 schema.sql /docker-entrypoint-initdb.d/01-schema.sql
