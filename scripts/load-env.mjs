import { readFileSync } from "node:fs";
import path from "node:path";

/** Minimal local env loader for standalone scripts; never prints values. */
export function loadLocalEnv(cwd = process.cwd()) {
  for (const file of [".env", ".env.local"]) {
    const full = path.join(cwd, file);
    let raw;
    try {
      raw = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator < 1) continue;
      const key = trimmed.slice(0, separator).trim().replace(/^export\s+/, "");
      if (process.env[key] !== undefined) continue;
      let value = trimmed.slice(separator + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  }
}
