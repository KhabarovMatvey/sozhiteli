#!/bin/sh
# Настраивает SMTP и параметры входа realm sozhiteli.
set -eu

usage() {
    echo "Использование: sh scripts/keycloak-mail.sh configure SMTP_JSON" >&2
    echo "               sh scripts/keycloak-mail.sh enable" >&2
    echo "               sh scripts/keycloak-mail.sh setup-policy" >&2
    exit 2
}

run() {
    deploy_dir="$(cd "$(dirname "$0")/.." && pwd)"
    docker compose --env-file "$deploy_dir/.env" -f "$deploy_dir/compose.yaml" exec -T keycloak sh -eu -c '
        umask 077
        temp_config="$(mktemp -d)"
        trap '\''rm -f "$temp_config/config"; rmdir "$temp_config"'\'' EXIT
        kcadm=/opt/keycloak/bin/kcadm.sh
        "$kcadm" config credentials --config "$temp_config/config" --server http://localhost:8080/id \
            --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"
        "$kcadm" "$@" --config "$temp_config/config"
    ' sh "$@"
}

case "${1-}" in
    configure)
        [ "$#" -eq 2 ] && [ -f "$2" ] && [ -r "$2" ] || usage
        run update realms/sozhiteli -f - < "$2"
        ;;
    enable)
        [ "$#" -eq 1 ] || usage
        run update realms/sozhiteli -s verifyEmail=true -s resetPasswordAllowed=true
        ;;
    setup-policy)
        [ "$#" -eq 1 ] || usage
        profile="$(run get users/profile -r sozhiteli)"
        updated="$(printf '%s\n' "$profile" | python3 -c '
import json
import sys

profile = json.load(sys.stdin)
attribute = {
    "name": "sozhiteliEmailVerification",
    "displayName": "Email verification at sign-in",
    "permissions": {"view": ["admin"], "edit": ["admin"]},
    "validations": {"options": {"options": ["required", "optional"]}},
    "multivalued": False,
}
attributes = profile["attributes"]
for index, current in enumerate(attributes):
    if current["name"] == attribute["name"]:
        attributes[index] = attribute
        break
else:
    attributes.append(attribute)
json.dump(profile, sys.stdout)
')"
        printf '%s\n' "$updated" | run update users/profile -r sozhiteli -f -
        ;;
    *) usage ;;
esac
