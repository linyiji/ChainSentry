// Update an unpacked standalone prototype from the same sources used by /prototype.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile, mkdir, copyFile, stat } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
const root = fileURLToPath(new URL("../", import.meta.url));
if (!process.argv[2])
  throw Error(
    "Usage: node scripts/export-prototype.mjs <unpacked-prototype-directory>",
  );
const dest = path.resolve(process.argv[2]);
const pkg = JSON.parse(await readFile(path.join(dest, "package.json"), "utf8"));
if (pkg.name !== "chainsentry-prototype" || dest === root)
  throw Error("Select the unpacked chainsentry-prototype package.");
const require = createRequire(path.join(dest, "package.json"));
const { metafile } = await require("esbuild").build({
  absWorkingDir: root,
  entryPoints: ["src/app/prototype/WorkstationPrototype.tsx"],
  bundle: true,
  packages: "external",
  write: false,
  metafile: true,
  jsx: "automatic",
});
const files = new Set([
  ...Object.keys(metafile.inputs),
  "src/lib/sentinel-types.ts",
  "src/app/style.css",
  "src/app/prototype/prototype.css",
  "src/frozen/contracts/artifacts-v2/StrategyVaultV2.abi.json",
]);
for (const name of files) {
  if (!name.startsWith("src/") || name.includes(".."))
    throw Error("Unexpected package input " + name);
  await stat(path.join(root, name));
  await mkdir(path.dirname(path.join(dest, name)), { recursive: true });
  await copyFile(path.join(root, name), path.join(dest, name));
}
execFileSync(process.execPath, ["build.cjs"], { cwd: dest, stdio: "inherit" });
console.log(
  "Exported",
  files.size,
  "shared inputs to",
  path.join(dest, "index.html"),
);
