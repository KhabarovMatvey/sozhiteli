#!/bin/sh
# Удаляет данные указанного пользователя из БД приложения.
# Перед запуском отключите пользователя и завершите его сессии в Keycloak.
set -eu

if [ "$#" -ne 1 ] || ! printf '%s\n' "$1" | grep -Eq '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'; then
    echo "Использование: sh scripts/remove-user-data.sh UUID" >&2
    exit 2
fi

cd "$(dirname "$0")/.."
user_id=$1
psql() {
    docker compose --env-file .env -f compose.yaml exec -T postgres sh -eu -c '
        export PGPASSWORD="$POSTGRES_PASSWORD"
        exec psql -X -h 127.0.0.1 -U postgres -d "$1" -v ON_ERROR_STOP=1 -v "user_id=$2" -1 -f -
    ' sh "$1" "$user_id"
}

psql interaction_db <<'SQL'
DELETE FROM push_installation WHERE owner_id = :'user_id';
DELETE FROM contact_request WHERE sender_id = :'user_id' OR recipient_id = :'user_id';
DELETE FROM contact WHERE user_id = :'user_id';
DELETE FROM user_block WHERE blocker_id = :'user_id' OR blocked_id = :'user_id';
DELETE FROM report WHERE reporter_id = :'user_id' OR reported_id = :'user_id';
DELETE FROM favorite WHERE owner_id = :'user_id' OR user_id = :'user_id';
SQL

psql profile_db <<'SQL'
DELETE FROM profile WHERE user_id = :'user_id';
SQL

psql matching_db <<'SQL'
DELETE FROM candidate_view WHERE viewer_id = :'user_id' OR candidate_id = :'user_id';
SQL

echo "Данные приложения удалены. Удалите учётную запись в Keycloak."
