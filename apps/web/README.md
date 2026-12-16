# apps/web (platform scaffold)

Target location for the new platform app (modular monolith) per `docs/architecture-store.md`.

Planned modules (`features/`): auth, catalog, vendors, checkout, orders, projects, messaging, admin.

Not initialized with a framework yet. Before wiring CI/deploy, decide runtime:
- Static export / IONOS webspace-compatible, or
- Node.js runtime (SSR/API) hosted separately and proxied from alassli.com.

Do not move legacy static files; keep them serving until the new routes are tested.
