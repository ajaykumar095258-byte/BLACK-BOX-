import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

const root = process.cwd();
const output = join(root, "dist", "blackbox-portable");
const include = ["src", "public", "image-model", "language-model", "scripts", "test-data", "package.json", "README.md", "DEPLOYMENT.md", ".nvmrc", ".python-version"];
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const entry of include) {
  try {
    await cp(join(root, entry), join(output, entry), { recursive: true, filter: source => !source.includes("/__pycache__/") && !source.endsWith(".pyc") });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
const pkg = JSON.parse(await readFile(join(output, "package.json"), "utf8"));
const manifest = {
  name: "BLACKBOX",
  version: pkg.version,
  packageType: "portable-source",
  generatedAt: new Date().toISOString(),
  platform: process.platform,
  architecture: process.arch,
  minimumNode: pkg.engines.node,
  included: include
};
await writeFile(join(output, "blackbox-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`Portable package created: dist/blackbox-portable (version ${pkg.version})`);
