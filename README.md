# Inventory Optimizer

Minimal React and TypeScript foundation for the Inventory Optimizer application.

## Source layout

- `src/features/*` contains stock-upload, bill-generation, manual-billing, and recovery UI modules.
- `src/application/{inventory,billing,manual-billing,recovery}/index.ts` are the public application facades.
- `src/domain/billing/index.ts` exposes billing domain APIs; `src/domain/inventory.ts`, `src/domain/pricing.ts`, and `src/domain/stockMerge.ts` are simple public domain modules.
- `src/shared/hash.ts` provides shared SHA-256 hashing.
- `src/ui/shared/` contains shared React UI components.
- `src/infrastructure/{memory,firebase,worker}/` contains concrete memory, Firebase, and worker adapters.
- `src/{App,Workspace,Staging,LocalWorkspace,main}.tsx` are composition/entry roots; `src/Workspace.tsx` exports `BillingWorkspace` and default `Workspace`.
- Feature tests remain beside their original modules; shell and test setup remain under `src/`.

## Prerequisites

- Node.js 22.12 or later
- npm
- Git

## Local installation

```powershell
npm install
```

## Development

```powershell
npm run dev
```

Vite prints the local URL when the development server starts.

## Checks

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

## Production build

```powershell
npm run build
```

The static output is written to `dist/`.
