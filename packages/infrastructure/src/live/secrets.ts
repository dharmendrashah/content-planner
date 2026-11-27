import { readFileSync } from "node:fs";

export const parseEnvFile = (text: string, wanted: readonly string[]): Record<string, string> => {
  const found: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    const key = match?.[1];
    if (!match || !key || !wanted.includes(key)) continue;
    let value = (match[2] ?? "").trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (value.length > 0) found[key] = value;
  }
  return found;
};

export const loadSecrets = (path: string, wanted: readonly string[]): Record<string, string> => {
  const found = parseEnvFile(readFileSync(path, "utf8"), wanted);
  const missing = wanted.filter((k) => found[k] === undefined);
  if (missing.length > 0) throw new Error(`Missing in ${path}: ${missing.join(", ")}`);
  return found;
};
