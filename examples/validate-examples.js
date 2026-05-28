#!/usr/bin/env node
// Validate the nine sprint-3 example JSON files against their v1 schemas with AJV.
// Run with: node examples/validate-examples.js
// Exits non-zero if any example fails to validate.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

// AJV is installed in workspace packages (services/scoring, packages/awf-cli),
// not hoisted to the repo root. Resolve from one of those workspaces so this
// script works whether or not the user installs ajv at root.
const ajvAnchorPkg = resolve(repoRoot, "services/scoring/package.json");
const require = createRequire(pathToFileURL(ajvAnchorPkg));
const Ajv = require("ajv/dist/2020.js");
const addFormats = require("ajv-formats");
const schemasDir = resolve(repoRoot, "schemas/v1");
const examplesDir = __dirname;

const ajv = new Ajv.default({ allErrors: true, strict: false });
addFormats.default(ajv);

const loadJson = (path) => JSON.parse(readFileSync(path, "utf8"));

const cases = [
  ["task_risk_profile.schema.json",            "task-risk-profiles/ui-refactor-low.json"],
  ["task_risk_profile.schema.json",            "task-risk-profiles/api-change-high.json"],
  ["task_risk_profile.schema.json",            "task-risk-profiles/db-migration-critical.json"],
  ["trust_capability_profile.schema.json",     "trust-capability-profiles/cursor-ui-refactor-high.json"],
  ["trust_capability_profile.schema.json",     "trust-capability-profiles/codex-db-migration-provisional.json"],
  ["trust_capability_profile.schema.json",     "trust-capability-profiles/claude-code-security-fix-high.json"],
  ["runtime_authorization_decision.schema.json", "runtime-authorization-decisions/codex-db-migration-blocked.json"],
  ["runtime_authorization_decision.schema.json", "runtime-authorization-decisions/cursor-ui-refactor-authorized.json"],
  ["runtime_authorization_decision.schema.json", "runtime-authorization-decisions/claude-api-change-supervised.json"],
];

const validators = new Map();
const validatorFor = (schemaFile) => {
  if (!validators.has(schemaFile)) {
    const schema = loadJson(resolve(schemasDir, schemaFile));
    validators.set(schemaFile, ajv.compile(schema));
  }
  return validators.get(schemaFile);
};

let failures = 0;
for (const [schemaFile, exampleFile] of cases) {
  const data = loadJson(resolve(examplesDir, exampleFile));
  const validate = validatorFor(schemaFile);
  if (validate(data)) {
    console.log(`PASS  ${exampleFile}  (${schemaFile})`);
  } else {
    failures++;
    console.log(`FAIL  ${exampleFile}  (${schemaFile})`);
    for (const err of validate.errors ?? []) {
      console.log(`        ${err.instancePath || "/"} ${err.message}`);
    }
  }
}

if (failures > 0) {
  console.log(`\n${failures} of ${cases.length} examples failed validation.`);
  process.exit(1);
}
console.log(`\nAll ${cases.length} examples validated successfully.`);
