/**
 * `npm start`: compila la interfaz si hace falta y enciende Django (en Windows, dentro de WSL).
 * `npm run vista`: lo mismo, pero en vez de encenderlo guarda una copia para Go Live.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const windows = process.platform === "win32";

const newest = (folder) =>
  Math.max(
    ...readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => statSync(join(entry.parentPath, entry.name)).mtimeMs),
  );

if (!existsSync("node_modules")) {
  spawnSync("npm", ["ci", "--no-audit", "--no-fund"], { stdio: "inherit", shell: windows });
}
const manifest = "static/dist/.vite/manifest.json";
if (!existsSync(manifest) || newest("frontend/src") > statSync(manifest).mtimeMs) {
  const { status } = spawnSync("npm", ["run", "build"], { stdio: "inherit", shell: windows });
  if (status) process.exit(status);
}

const command = ["bash", "scripts/servidor.sh", ...process.argv.slice(2)];
if (windows) command.unshift("wsl.exe", "--cd", root, "--");
const server = spawn(command[0], command.slice(1), { stdio: "inherit" });
server.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
