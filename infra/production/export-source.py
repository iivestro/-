#!/usr/bin/env python3
"""Export a committed, allowlisted production source archive, not a database snapshot."""
import hashlib
from pathlib import Path, PurePosixPath
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
EXACT = {
    "README.md", "COPYRIGHT", "LICENSE", ".gitignore", "manifest.webmanifest",
    "apps/package.json", "apps/package-lock.json", "apps/README.md", "apps/.gitignore",
    "services/booking-api/manage.py", "services/booking-api/Dockerfile.native",
    "services/booking-api/Dockerfile.native.dockerignore",
    "services/booking-api/requirements.txt", "services/booking-api/requirements-native.txt",
    "infra/images/clamav.Dockerfile",
    "infra/images/postgres.Dockerfile", "infra/images/redis.Dockerfile",
    "infra/images/nginx.Dockerfile", "infra/images/prepare-runtime-config.sh",
    "docs/mobile-device-acceptance.md", "docs/legal/software-ownership-ar-en.md",
}
PREFIXES = (
    "apps/hader-patient/", "apps/hader-pro/", "apps/mobile-shared/", "apps/security/",
    "services/booking-api/native/", "services/booking-api/booking/",
    "services/booking-api/security/", "infra/production/", "web/portals/",
    "src/", "assets/css/", "app-icons/", "visual/",
)


def release_file(name: str) -> bool:
    path = PurePosixPath(name)
    if name in EXACT or (len(path.parts) == 1 and path.suffix == ".html"):
        return True
    if not name.startswith(PREFIXES):
        return False
    if name == "infra/production/.env.example":
        return True
    # Security regression checks executed by the actual Docker build are required inputs.
    if name == "services/booking-api/security/test-pillow-backport.py":
        return True
    excluded_dirs = {"tests", "fixtures", "node_modules", "dist", "__pycache__", ".gnupg", "private-keys-v1.d"}
    if excluded_dirs.intersection(path.parts):
        return False
    leaf = path.name
    if leaf in {"credentials.json", "id_rsa", "id_ed25519"} or path.suffix.lower() in {
        ".key", ".pem", ".pfx", ".p8", ".p12", ".jks", ".keystore",
        ".mobileprovision", ".provisionprofile", ".gpg", ".pgp", ".asc",
    }:
        return False
    if leaf in {"demo.ts", "demo.tsx"}:
        return False
    if (leaf.startswith((".env", "test_", "test-", "check-backup-encryption"))
            or leaf in {"tests.py", "rehearse_transfer.py"}
            or re.search(r"\.(?:test|spec)\.[^.]+$", leaf)):
        return False
    return True


def git_output(*args: str) -> bytes:
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def main() -> None:
    commit = git_output("rev-parse", "--verify", "HEAD").decode().strip()
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise RuntimeError("Expected a full Git commit ID")
    tracked = git_output("ls-tree", "-rz", "--name-only", commit).decode().split("\0")
    paths = sorted(name for name in tracked if name and release_file(name))
    required = EXACT | {
        "apps/hader-patient/eas.json", "apps/hader-pro/eas.json",
        "apps/security/patch-dependencies.mts", "infra/production/compose.yaml",
        "infra/production/.env.example", "services/booking-api/native/settings.py",
        "services/booking-api/security/test-pillow-backport.py", "web/portals/build.mts",
    }
    missing = required.difference(paths)
    if missing:
        raise RuntimeError(f"Missing release inputs: {sorted(missing)}")
    destination = ROOT / f"hader-production-{commit[:12]}.tar.gz"
    checksum = destination.with_suffix(destination.suffix + ".sha256")
    if checksum.exists():
        raise FileExistsError(checksum)
    archive = destination.open("xb")
    try:
        with archive:
            subprocess.run(
                ["git", "-C", str(ROOT), "archive", "--format=tar.gz", commit, "--", *paths],
                stdout=archive, check=True,
            )
        with destination.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        manifest = checksum.open("x", encoding="ascii", newline="\n")
        try:
            with manifest:
                manifest.write(f"{digest}  {destination.name}\n")
        except BaseException:
            checksum.unlink()
            raise
    except BaseException:
        destination.unlink()
        raise
    print(destination)


if __name__ == "__main__":
    main()
