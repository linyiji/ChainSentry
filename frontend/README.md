# Frontend and bilingual workbench

From the repository root, run `npm ci --prefix frontend && npm --prefix frontend run dev` with Node 22.13+ and npm. Open the local landing page at port 3000. Public evidence is bundled. Read-only RPC overrides are optional. [Environment examples](.env.example)

| Route | Use |
|---|---|
| `/` | English / Chinese landing with product, custody, Reactive and MCP explanations |
| `/prototype` | Bilingual seven-workspace terminal. Compare strategies, manage positions, create, inspect pools, follow Sentinel events, inject simulated shocks and inspect ledgers. Simulated signatures stay local. |
| `/archive` | Run 003 archive. Compare the missed remote drain with the confirmed sell-shock callback. |
| `/strategies` | Aggregate strategy view with Run 004, wallet read-only and archived contexts |
| `/create`, `/sentinel`, `/simulate` | Product configuration, cross-chain monitoring and isolated interactive drills |
| `/workstation` | Compatibility redirect to strategies, the wallet context with `?mode=live`, or drills with `?mode=demo` |

**Signing gate.** The selected release must have finalized evidence. Its run ID and the registry must match, as must the Base vault, Base router, Lasna shard and Lasna Primary Guardian. Run 004 is partial. The 004B Anvil ledger has its own source and cannot unlock product writes. [Deployment resolver](src/lib/workstation-deployment.ts) · [Selected frozen evidence](src/frozen/evidence/current.json)

**Offline HTML.** The exporter updates an existing unpacked `chainsentry-prototype` template. It expects the template's package.json, build.cjs and installed esbuild dependency. Supply your own template directory. The root checkout provides the /prototype Next.js entry point. Both builds use the same workbench sources.

```sh
node frontend/scripts/export-prototype.mjs /path/to/unpacked/chainsentry-prototype
```

Open the resulting `index.html` in that directory. For source and snapshot verification from the root:

```sh
node frontend/scripts/frozen-inputs.mjs --check
(cd frontend && npm test && npm run lint && npm run build && ./node_modules/.bin/tsc --noEmit)
```

[Seven workspaces and AI functions](../docs/PRODUCT_OVERVIEW.md) · [Frozen evidence projection](scripts/frozen-inputs.mjs) · [Testnet proof index](../evidence/README.md)
