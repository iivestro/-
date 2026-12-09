#!/bin/sh
# Assemble only the system configuration and package metadata needed at runtime.
# The source is the patched upstream image, never the repository or build host.
set -eu

case "${1-}" in
    postgres|seaweedfs) ;;
    *) exit 2 ;;
esac

mkdir -p /runtime-config /runtime-state
for entry in alpine-release os-release passwd group nsswitch.conf services protocols \
    localtime timezone profile shells inputrc \
    apk/repositories apk/keys apk/world apk/arch \
    ssl/openssl.cnf ssl/cert.pem ssl/certs ca-certificates.conf ca-certificates; do
    source="/etc/$entry"
    if [ -e "$source" ] || [ -L "$source" ]; then
        mkdir -p "/runtime-config/$(dirname "$entry")"
        cp -a "$source" "/runtime-config/$entry"
    fi
done
if [ "$1" = seaweedfs ]; then
    cp -a /etc/seaweedfs /runtime-config/seaweedfs
fi
# Retain installed-package records for independent vulnerability scanners,
# including Alpine versions using /var/lib/apk in addition to /lib/apk.
if [ -d /var/lib/apk ]; then
    cp -a /var/lib/apk /runtime-state/apk
fi

test -s /runtime-config/passwd
test -s /runtime-config/group
# Do not embed credential stores or TLS private keys in an image.
test ! -e /runtime-config/shadow
test ! -e /runtime-config/ssh
test ! -e /runtime-config/ssl/private
if [ -f /runtime-config/apk/repositories ] &&
    grep -Eq '://[^/[:space:]]+@' /runtime-config/apk/repositories; then
    echo "Credential-bearing package repository URL rejected" >&2
    exit 1
fi
if grep -r -q -E -- '-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----' /runtime-config; then
    echo "Private key rejected from runtime configuration" >&2
    exit 1
fi
