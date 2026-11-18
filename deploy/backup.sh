#!/usr/bin/env sh
set -eu

backup_dir="${1:-./backups}"
mkdir -p "$backup_dir"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$backup_dir/duckie-data-$timestamp.tar.gz"

tar -czf "$archive" -C server data
echo "Created $archive"
echo "Copy this archive off the VDS and keep MESSAGE_MEDIA_ENCRYPTION_KEY backed up separately in a secure secret store."
