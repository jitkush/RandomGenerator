// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

type Edge = { from: string; to: string; specifier: string }

const COMPOSITION_ROOTS = new Set([
  'src/App.tsx',
  'src/Workspace.tsx',
  'src/Staging.tsx',
  'src/LocalWorkspace.tsx',
  'src/main.tsx',
  'src/index.css',
  'src/workspace.css',
])
const PUBLIC_APP = new Set([
  'application/inventory',
  'application/billing',
  'application/manual-billing',
  'application/recovery',
])
const PUBLIC_DOMAIN = new Set([
  'domain/billing',
  'domain/inventory',
  'domain/pricing',
  'domain/stockMerge',
])

function isProductionFile(file: string) {
  const base = path.basename(file)
  return (file.endsWith('.ts') || file.endsWith('.tsx'))
    && !base.includes('.test.')
    && base !== 'setupTests.ts'
}

function walk(dir: string, files: string[] = []): string[] {
  if (!fs.existsSync(dir)) return files
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(file, files)
    else if (isProductionFile(file)) files.push(file)
  }
  return files
}

function resolveFile(from: string, specifier: string, root: string): string | null {
  const base = specifier.startsWith('.')
    ? path.resolve(path.dirname(from), specifier)
    : specifier.startsWith('src/')
      ? path.resolve(root, specifier)
      : null
  if (!base) return null
  const candidates = [base]
  if (!path.extname(base)) {
    candidates.push(
      ...['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.css'].map(ext => `${base}${ext}`),
      ...['index.ts', 'index.tsx', 'index.mts', 'index.cts', 'index.js', 'index.jsx']
        .map(index => path.join(base, index)),
    )
  }
  return candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null
}

function rel(root: string, file: string) {
  return path.relative(root, file).replace(/\\/g, '/')
}

function layer(root: string, file: string): string {
  const relFile = rel(root, file)
  if (COMPOSITION_ROOTS.has(relFile)) return 'composition'
  if (relFile.startsWith('src/features/') && relFile.split('/').length > 3) {
    return 'feature:' + relFile.split('/')[2]
  }
  if (relFile.startsWith('src/application/') && relFile.split('/').length > 3) {
    return 'application:' + relFile.split('/')[2]
  }
  if (relFile.startsWith('src/domain/')) return 'domain'
  if (relFile.startsWith('src/infrastructure/') && relFile.split('/').length > 3) {
    return 'infrastructure:' + relFile.split('/')[2]
  }
  if (relFile.startsWith('src/ui/shared/')) return 'ui'
  if (relFile.startsWith('src/shared/')) return 'shared'
  return 'unknown'
}

function modulePath(root: string, target: string): string | null {
  const relTarget = rel(root, target)
  if (!relTarget.startsWith('src/')) return null
  return relTarget.slice(4).replace(/\/index\.(ts|tsx)$/, '').replace(/\.(ts|tsx)$/, '')
}

function isPublicApplication(root: string, target: string): boolean {
  const relTarget = rel(root, target)
  const module = modulePath(root, target)
  return !!module && PUBLIC_APP.has(module)
    && /^src\/application\/.+\/index\.(ts|tsx)$/.test(relTarget)
}

function isPublicDomain(root: string, target: string): boolean {
  const module = modulePath(root, target)
  return !!module && PUBLIC_DOMAIN.has(module)
}

function moduleSpecifiers(source: ts.SourceFile): string[] {
  const specifiers: string[] = []
  const visit = (node: ts.Node) => {
    let specifier: string | null = null
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifier = node.moduleSpecifier.text
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
      && node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) {
      specifier = node.arguments[0].text
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteralLike(node.argument.literal)) {
      specifier = node.argument.literal.text
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL'
      && node.arguments?.length && ts.isStringLiteralLike(node.arguments[0])) {
      specifier = node.arguments[0].text
    }
    if (specifier !== null) specifiers.push(specifier)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return specifiers
}

function isLocalSpecifier(specifier: string): boolean {
  return specifier.startsWith('.') || specifier.startsWith('src/')
}

function sourceFile(file: string): ts.SourceFile {
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}

function collectEdges(root: string, files: string[]): Edge[] {
  const edges: Edge[] = []
  for (const file of files) {
    for (const specifier of moduleSpecifiers(sourceFile(file))) {
      if (!isLocalSpecifier(specifier)) continue
      const target = resolveFile(file, specifier, root)
      if (target) edges.push({ from: file, to: target, specifier })
    }
  }
  return edges
}

function collectUnresolved(root: string, files: string[]): string[] {
  const unresolved: string[] = []
  for (const file of files) {
    for (const specifier of moduleSpecifiers(sourceFile(file))) {
      if (isLocalSpecifier(specifier) && !resolveFile(file, specifier, root)) {
        unresolved.push(`Unresolved relative import: ${rel(root, file)} -> ${specifier}`)
      }
    }
  }
  return unresolved
}

function cyclical(root: string, files: string[], edges: Edge[]): string[] {
  const ids = new Set(files)
  const graph = new Map(files.map(file => [file, [] as string[]]))
  for (const edge of edges) if (ids.has(edge.from) && ids.has(edge.to)) graph.get(edge.from)?.push(edge.to)
  for (const adjacent of graph.values()) adjacent.sort()
  const state = new Map<string, 'active' | 'done'>()
  const active: string[] = []
  const cycles = new Set<string>()
  const visit = (file: string) => {
    if (state.get(file) === 'active') {
      const start = active.indexOf(file)
      cycles.add([...active.slice(start), file].map(item => rel(root, item)).join(' -> '))
      return
    }
    if (state.get(file) === 'done') return
    state.set(file, 'active')
    active.push(file)
    for (const next of graph.get(file) ?? []) visit(next)
    active.pop()
    state.set(file, 'done')
  }
  for (const file of [...files].sort()) visit(file)
  return [...cycles]
}

function dependencyViolation(root: string, edge: Edge, from: string, to: string): string | null {
  const source = rel(root, edge.from)
  const target = rel(root, edge.to)
  if (to === 'unknown') return `Unknown target layer: ${source} -> ${edge.specifier}`
  if (from === 'unknown') return null
  if (to === 'composition' && from !== 'composition') {
    return `Non-root source imports composition root: ${source} -> ${target}`
  }
  if (from === 'composition') return null
  if (from === 'domain' || from === 'shared') {
    return to === 'domain' || to === 'shared'
      ? null
      : `Forbidden domain/shared dependency: ${source} -> ${target}`
  }
  if (from.startsWith('feature:')) {
    if (to === from || to === 'shared' || to === 'ui') return null
    if (to.startsWith('feature:')) return `Cross-feature import: ${source} -> ${target}`
    if (to.startsWith('application:')) {
      return isPublicApplication(root, edge.to) ? null : `Private application import: ${source} -> ${target}`
    }
    if (to === 'domain') {
      return isPublicDomain(root, edge.to) ? null : `Private domain import: ${source} -> ${target}`
    }
    return `Forbidden feature dependency: ${source} -> ${target}`
  }
  if (from.startsWith('application:')) {
    if (to === from || to === 'shared') return null
    if (to.startsWith('application:')) {
      return isPublicApplication(root, edge.to) ? null : `Private cross-application import: ${source} -> ${target}`
    }
    if (to === 'domain') {
      return isPublicDomain(root, edge.to) ? null : `Private domain import in application: ${source} -> ${target}`
    }
    if (to.startsWith('infrastructure:')) return `Application imports infrastructure: ${source} -> ${target}`
    return `Forbidden application dependency: ${source} -> ${target}`
  }
  if (from.startsWith('infrastructure:')) {
    if (to === from || to === 'shared') return null
    if (to.startsWith('application:')) {
      return isPublicApplication(root, edge.to) ? null : `Private application import in infrastructure: ${source} -> ${target}`
    }
    if (to === 'domain') {
      return isPublicDomain(root, edge.to) ? null : `Private domain import in infrastructure: ${source} -> ${target}`
    }
    return `Forbidden infrastructure dependency: ${source} -> ${target}`
  }
  if (from === 'ui') {
    if (to === 'ui' || to === 'shared') return null
    if (to.startsWith('application:')) {
      return isPublicApplication(root, edge.to) ? null : `Private application import in UI: ${source} -> ${target}`
    }
    if (to === 'domain') {
      return isPublicDomain(root, edge.to) ? null : `Private domain import in UI: ${source} -> ${target}`
    }
    if (to.startsWith('feature:')) return `UI imports feature: ${source} -> ${target}`
    if (to.startsWith('infrastructure:')) return `UI imports infrastructure: ${source} -> ${target}`
    return `Forbidden UI dependency: ${source} -> ${target}`
  }
  return null
}

export function auditArchitecture(root: string) {
  const files = walk(path.join(root, 'src'))
  if (!files.length) return { errors: ['No production source files found'], cycles: [] as string[] }
  const edges = collectEdges(root, files)
  const errors: string[] = []
  errors.push(...collectUnresolved(root, files))
  for (const file of files) {
    if (layer(root, file) === 'unknown') errors.push(`Unknown source layer: ${rel(root, file)}`)
  }
  for (const edge of edges) {
    const from = layer(root, edge.from)
    const to = layer(root, edge.to)
    const violation = dependencyViolation(root, edge, from, to)
    if (violation) errors.push(violation)
  }

  for (const file of files) {
    const source = sourceFile(file)
    const from = layer(root, file)
    if (from.startsWith('domain') || from === 'shared' || from.startsWith('application:')
      || from === 'ui') {
      const visit = (node: ts.Node) => {
        if (ts.isIdentifier(node) && (node.text === 'window' || node.text === 'document')) {
          errors.push(`DOM global in ${rel(root, file)}: ${node.text}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    for (const specifier of moduleSpecifiers(source)) {
      const isReact = specifier === 'react' || specifier.startsWith('react/')
        || specifier === 'react-dom' || specifier.startsWith('react-dom/')
      const isFirebase = specifier === 'firebase' || specifier.startsWith('firebase/')
        || specifier.startsWith('@firebase/')
      if (isReact && !(from.startsWith('feature:') || from === 'ui' || from === 'composition')) {
        errors.push(`React import outside presentation/composition: ${rel(root, file)} -> ${specifier}`)
      }
      if (isFirebase && !(from.startsWith('infrastructure:') || from === 'composition')) {
        errors.push(`Firebase import outside infrastructure/composition: ${rel(root, file)} -> ${specifier}`)
      }
    }
  }
  return { errors: [...new Set(errors)], cycles: cyclical(root, files, edges) }
}

function fixture(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inventory-architecture-'))
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
  }
  return dir
}

describe('production architecture guard', () => {
  it('accepts the actual source graph', () => {
    const result = auditArchitecture(process.cwd())
    expect(result.errors).toEqual([])
    expect(result.cycles).toEqual([])
  })

  it('rejects cross-feature, app-to-infrastructure, private imports and cycles', () => {
    const dir = fixture({
      'src/features/a/a.ts': "import { b } from '../b/b'",
      'src/features/b/b.ts': "export const b = 1",
      'src/application/billing/billFlow.ts': "import { x } from '../../infrastructure/firebase/firestoreInventory'",
      'src/features/bill-generation/panel.ts': "import { preview } from '../../application/inventory/inventoryStore'",
      'src/domain/a.ts': "import { b } from './b'",
      'src/domain/b.ts': "export { a } from './a'",
    })
    const result = auditArchitecture(dir)
    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.cycles.length).toBeGreaterThan(0)
  })

  it('accepts a positive facade and private same-group fixture', () => {
    const dir = fixture({
      'src/domain/pricing.ts': 'export const price = 1',
      'src/application/inventory/index.ts': "export { parse } from './inventory'",
      'src/application/inventory/inventory.ts': "import { price } from '../../domain/pricing'",
      'src/application/billing/billing.ts': "import { parse } from '../inventory'",
      'src/features/stock-upload/panel.ts': "import { parse } from '../../application/inventory'",
      'src/features/stock-upload/domain.ts': "import { price } from '../../domain/pricing'",
      'src/shared/hash.ts': 'export const digest = async () => ""',
    })
    const result = auditArchitecture(dir)
    expect(result.errors).toEqual([])
    expect(result.cycles).toEqual([])
  })

  it('reports each forbidden dependency direction and private facade import', () => {
    const dir = fixture({
      'src/Workspace.tsx': 'export {}',
      'src/features/a/panel.ts': [
        "import '../b/panel'",
        "import '../../infrastructure/memory/MemoryInventory'",
        "import '../../Workspace'",
      ].join('\n'),
      'src/features/b/panel.ts': 'export const b = 1',
      'src/infrastructure/memory/MemoryInventory.ts': 'export {}',
      'src/application/billing/flow.ts': [
        "import '../../infrastructure/memory/MemoryInventory'",
        "import '../inventory/private'",
        "import '../../features/a/panel'",
        "import '../../ui/shared/BillTable'",
      ].join('\n'),
      'src/application/inventory/private.ts': 'export const privateValue = 1',
      'src/domain/logic.ts': "import '../features/a/panel'",
      'src/domain/private.ts': 'export const domainPrivate = 1',
      'src/shared/hash.ts': "import '../infrastructure/memory/MemoryInventory'",
      'src/infrastructure/worker/worker.ts': [
        "import '../../features/a/panel'",
        "import '../../application/inventory/private'",
        "import '../../domain/private'",
      ].join('\n'),
      'src/ui/shared/BillTable.tsx': [
        "import '../../features/a/panel'",
        "import '../../infrastructure/memory/MemoryInventory'",
        "import '../../Workspace'",
        "import '../../domain/private'",
      ].join('\n'),
      'src/features/a/domain.ts': "import '../../domain/private'",
      'src/application/billing/domain.ts': "import '../../domain/private'",
    })
    const { errors } = auditArchitecture(dir)
    expect(errors).toEqual(expect.arrayContaining([
      'Cross-feature import: src/features/a/panel.ts -> src/features/b/panel.ts',
      'Forbidden feature dependency: src/features/a/panel.ts -> src/infrastructure/memory/MemoryInventory.ts',
      'Non-root source imports composition root: src/features/a/panel.ts -> src/Workspace.tsx',
      'Application imports infrastructure: src/application/billing/flow.ts -> src/infrastructure/memory/MemoryInventory.ts',
      'Private cross-application import: src/application/billing/flow.ts -> src/application/inventory/private.ts',
      'Forbidden application dependency: src/application/billing/flow.ts -> src/features/a/panel.ts',
      'Forbidden application dependency: src/application/billing/flow.ts -> src/ui/shared/BillTable.tsx',
      'Forbidden domain/shared dependency: src/domain/logic.ts -> src/features/a/panel.ts',
      'Forbidden domain/shared dependency: src/shared/hash.ts -> src/infrastructure/memory/MemoryInventory.ts',
      'Forbidden infrastructure dependency: src/infrastructure/worker/worker.ts -> src/features/a/panel.ts',
      'Private application import in infrastructure: src/infrastructure/worker/worker.ts -> src/application/inventory/private.ts',
      'Private domain import in infrastructure: src/infrastructure/worker/worker.ts -> src/domain/private.ts',
      'UI imports feature: src/ui/shared/BillTable.tsx -> src/features/a/panel.ts',
      'UI imports infrastructure: src/ui/shared/BillTable.tsx -> src/infrastructure/memory/MemoryInventory.ts',
      'Non-root source imports composition root: src/ui/shared/BillTable.tsx -> src/Workspace.tsx',
      'Private domain import in UI: src/ui/shared/BillTable.tsx -> src/domain/private.ts',
      'Private domain import: src/features/a/domain.ts -> src/domain/private.ts',
      'Private domain import in application: src/application/billing/domain.ts -> src/domain/private.ts',
    ]))
  })

  it('checks dynamic, type-only, re-export, require and worker URL edges and actual CSS files', () => {
    const dir = fixture({
      'src/features/a/types.ts': "type Inventory = import('../../application/inventory/private').Inventory",
      'src/features/a/dynamic.ts': "void import('../b/panel')",
      'src/features/a/styles.ts': "import './styles.css'",
      'src/features/a/missing.ts': "import './assets.css'",
      'src/features/a/assets.css/nested.ts': 'export {}',
      'src/features/a/panel.ts': 'export {}',
      'src/features/a/styles.css': '',
      'src/features/b/panel.ts': 'export const b = 1',
      'src/application/inventory/private.ts': 'export interface Inventory {}',
      'src/infrastructure/worker/reexport.ts': "export { privateValue } from '../../application/inventory/private'",
      'src/infrastructure/worker/required.ts': "const feature = require('../../features/a/panel')",
      'src/infrastructure/worker/worker.ts': "new URL('../../features/b/panel.ts', import.meta.url)",
    })
    const { errors } = auditArchitecture(dir)
    expect(errors).toEqual(expect.arrayContaining([
      'Private application import: src/features/a/types.ts -> src/application/inventory/private.ts',
      'Cross-feature import: src/features/a/dynamic.ts -> src/features/b/panel.ts',
      'Unresolved relative import: src/features/a/missing.ts -> ./assets.css',
      'Private application import in infrastructure: src/infrastructure/worker/reexport.ts -> src/application/inventory/private.ts',
      'Forbidden infrastructure dependency: src/infrastructure/worker/required.ts -> src/features/a/panel.ts',
      'Forbidden infrastructure dependency: src/infrastructure/worker/worker.ts -> src/features/b/panel.ts',
    ]))
    expect(errors).not.toContain('Unresolved relative import: src/features/a/styles.ts -> ./styles.css')
  })

  it('rejects unknown root sources and imports into them', () => {
    const dir = fixture({
      'src/LooseRoot.ts': 'export const loose = true',
      'src/features/a/panel.ts': "import '../../LooseRoot'",
      'src/features/LooseFeature.ts': 'export const looseFeature = true',
    })
    const { errors } = auditArchitecture(dir)
    expect(errors).toEqual(expect.arrayContaining([
      'Unknown source layer: src/LooseRoot.ts',
      'Unknown source layer: src/features/LooseFeature.ts',
      'Unknown target layer: src/features/a/panel.ts -> ../../LooseRoot',
    ]))
  })

  it('detects cycles by their concrete source files', () => {
    const dir = fixture({
      'src/domain/first.ts': "import './second'",
      'src/domain/second.ts': "import './first'",
    })
    const { cycles } = auditArchitecture(dir)
    expect(cycles).toEqual(['src/domain/first.ts -> src/domain/second.ts -> src/domain/first.ts'])
  })

  it('restricts React and Firebase imports without matching comments or strings', () => {
    const dir = fixture({
      'src/domain/bad.ts': [
        "import 'react'",
        "import 'firebase/app'",
        "import '@firebase/app'",
        '// document, window, react and firebase are only words here',
        "const note = 'document window react firebase'",
        'export const portable = [Date.now(), new TextEncoder(), globalThis.crypto]',
      ].join('\n'),
      'src/application/billing/bad.ts': "import 'firebase/firestore'",
      'src/infrastructure/worker/react.ts': "import 'react'",
      'src/features/presentation/panel.ts': "import 'react'",
      'src/ui/shared/Table.tsx': "import 'react'",
      'src/App.tsx': "import 'react'",
      'src/Staging.tsx': "import 'firebase/app'",
    })
    const { errors } = auditArchitecture(dir)
    expect(errors).toEqual(expect.arrayContaining([
      'React import outside presentation/composition: src/domain/bad.ts -> react',
      'Firebase import outside infrastructure/composition: src/domain/bad.ts -> firebase/app',
      'Firebase import outside infrastructure/composition: src/domain/bad.ts -> @firebase/app',
      'Firebase import outside infrastructure/composition: src/application/billing/bad.ts -> firebase/firestore',
      'React import outside presentation/composition: src/infrastructure/worker/react.ts -> react',
    ]))
    expect(errors).not.toContain('React import outside presentation/composition: src/features/presentation/panel.ts -> react')
    expect(errors).not.toContain('React import outside presentation/composition: src/ui/shared/Table.tsx -> react')
    expect(errors).not.toContain('React import outside presentation/composition: src/App.tsx -> react')
    expect(errors).not.toContain('Firebase import outside infrastructure/composition: src/Staging.tsx -> firebase/app')
    expect(errors).not.toContain('DOM global in src/domain/bad.ts: document')
    expect(errors).not.toContain('DOM global in src/domain/bad.ts: window')
  })
})
