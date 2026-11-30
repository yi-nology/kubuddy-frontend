<div align="center">

# KuBuddy Frontend

**KuBuddy** is the web console for a multi-cluster Kubernetes management platform.

This repository holds the console front end: Vue 3 + Vite + TypeScript + Element Plus, driven by the routing, menu and resource model exposed by [kubuddy-service](https://github.com/yi-nology/kubuddy-service).

[Website & docs](https://yi-nology.github.io/kubuddy-site/) · [Changelog](https://yi-nology.github.io/kubuddy-site/changelog/) · [Server repository](https://github.com/yi-nology/kubuddy-service)

</div>

## Repository layout

| Repository | Contents |
| --- | --- |
| [yi-nology/kubuddy-service](https://github.com/yi-nology/kubuddy-service) | Go server (Hertz): menus, routing, cluster access, resource model |
| **yi-nology/kubuddy-frontend** (this repo) | Console front end |
| [yi-nology/kubuddy-site](https://github.com/yi-nology/kubuddy-site) | Website, docs, changelog, K8s deployment manifests |

All three repositories ship on the **same version line** (currently `v0.1.0`).

## Getting started

```bash
corepack enable
pnpm install
pnpm dev:ele
```

## Gates

```bash
pnpm lint
pnpm check:type
pnpm run build:ele
pnpm run check:version
```

## Releases

The **git tag is the single source of truth** for the version number:

```bash
pnpm run check:version
pnpm run gen:changelog
git tag v0.2.0 && git push origin v0.2.0
```

## Upstream

Built on [vue-vben-admin](https://github.com/vbenjs/vue-vben-admin) 5.7.0 (MIT). See [NOTICE.md](./NOTICE.md) for what was reworked and what was deliberately kept.

## License

MIT — see [LICENSE](./LICENSE).
