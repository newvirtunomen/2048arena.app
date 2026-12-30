# Security Policy — 2048 Arena

## Supported Versions
| Version | Supported |
| :--- | :---: |
| `5.0.x` (Arena Ascension) | Yes |
| `4.1.x` | Security fixes only |
| `< 4.1.0` | No |

## Security Architecture Highlights
- **Static File Allowlist**: `server.py` serves only explicitly allowlisted assets using percent-decoding, `posixpath.normpath`, and `os.path.realpath` containment (never falls back to directory browsing or arbitrary filesystem serving).
- **Authentication & Sessions**: PBKDF2-SHA256 (600,000 iterations), 256-bit `secrets.token_urlsafe(32)` session tokens stored SHA-256 hashed at rest, `HttpOnly; Secure; SameSite=Lax` cookies across `.2048arena.app`, account lockout protection, and full GDPR cascade deletion.
- **CSRF & CORS**: Rejects `Origin: null` and cross-site `Sec-Fetch-Site` on state-changing requests; production CORS never reflects `http://localhost`.
- **Zero-Code Sandboxes**: ARL custom rules and AI model imports prohibit `eval`, `Function`, `fetch`, prototype pollution, and cyclic graphs both client-side and server-side.
- **Competitive Integrity**: Competitive runs enforce deterministic replay verification, forbid `customStart` tampering, and enforce strict ownership RBAC across tournaments, models, spectator feeds, and series.

## Reporting a Vulnerability
Please **do not** disclose security vulnerabilities in public GitHub issues. Report privately via GitHub Security Advisories on `newvirtunomen/2048arena.app` or contact the maintainer directly. Include reproduction steps and affected versions; we aim to acknowledge reports within 72 hours.
