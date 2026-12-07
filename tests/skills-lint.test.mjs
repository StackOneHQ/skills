import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_DESCRIPTION = 1024;

function findSkillFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir)) {
    if (entry === ".git" || entry === "node_modules") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...findSkillFiles(full));
    else if (entry === "SKILL.md") found.push(full);
  }
  return found.sort();
}

export function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    fields[kv[1]] = value;
  }
  return { fields, body: text.slice(match[0].length) };
}

// Backticked tokens that look like repo paths: contain a slash or end in a
// file extension, with no spaces, placeholders, globs, URLs or absolute paths.
export function pathReferences(markdown) {
  const withoutFences = markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  const refs = [];
  for (const m of withoutFences.matchAll(/`([^`\n]+)`/g)) {
    const token = m[1].trim();
    if (/[\s<>*{}$|()[\]:=@#!?]/.test(token)) continue;
    if (token.startsWith("/") || token.startsWith("~") || token.startsWith("-")) continue;
    if (!/\/|\.[A-Za-z0-9]{1,5}$/.test(token)) continue;
    refs.push(token.replace(/[.,;]+$/, ""));
  }
  return refs;
}

function resolves(file, ref) {
  const skillDir = dirname(file);
  return [root, skillDir].some((base) => existsSync(resolve(base, ref)));
}

const skills = findSkillFiles(root);

test("at least one SKILL.md is found", () => {
  assert.ok(skills.length > 0);
});

for (const file of skills) {
  const rel = relative(root, file);
  const folder = relative(root, dirname(file)).split("/").pop();
  const text = readFileSync(file, "utf8");

  test(`${rel}: frontmatter`, () => {
    const parsed = parseFrontmatter(text);
    assert.ok(parsed, "missing frontmatter block");
    assert.equal(parsed.fields.name, folder, "name must equal the folder name");
    assert.ok(parsed.fields.description, "description is required");
    assert.ok(
      parsed.fields.description.length <= MAX_DESCRIPTION,
      `description is ${parsed.fields.description.length} characters, limit ${MAX_DESCRIPTION}`,
    );
  });

  test(`${rel}: backticked paths resolve`, () => {
    const dead = [...new Set(pathReferences(text))].filter((ref) => !resolves(file, ref));
    assert.deepEqual(dead, [], `dead path references: ${dead.join(", ")}`);
  });
}
