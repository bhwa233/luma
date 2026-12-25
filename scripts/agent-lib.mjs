import ts from "typescript";
import { readFileSync } from "node:fs";
const load = (name) =>
  readFileSync("packages/contracts/src/" + name + ".ts", "utf8");
const source =
  load("operationNames") +
  "\n" +
  load("agentCatalog").replace(
    'import { operationNames } from "./operationNames";',
    "",
  );
const js = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
}).outputText;
export const {
  toolsFor,
  classifyCommand,
  operationNames,
  bindStep,
  mayExecute,
  requiresReview,
  createdTargets,
} = await import(
  "data:text/javascript;base64," + Buffer.from(js).toString("base64")
);
