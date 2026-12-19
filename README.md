# Inventory Optimizer

Minimal React and TypeScript foundation for the Inventory Optimizer application.

## Source layout

- src/features/stock-upload/ contains CSV parsing, stock merging and upload previews.
- src/features/bill-generation/ contains bill math, candidate search and independent validation.
- src/domain/inventory.ts defines InventoryEntry, StockItem and inventoryKey for both features.
- Feature tests sit beside their modules. The React shell, entry point, global styles and test setup remain in src/.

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
