import ts from "typescript";
import path from "node:path";

// 根tsconfig包含work下旧Firebase快照。本检查显式排除该副本，不修改项目配置。
const configPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, "tsconfig.json");
if (!configPath) throw new Error("tsconfig.json not found");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath));
const files = parsed.fileNames.filter((file) => !path.relative(process.cwd(), file).replaceAll("\\", "/").startsWith("work/"));
const program = ts.createProgram(files, { ...parsed.options, noEmit: true, incremental: false });
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
console.log("Active project typecheck: src/tests/examples/scripts; work/ snapshot excluded; no files emitted.");
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: process.cwd,
    getNewLine: () => "\n",
  }));
  process.exitCode = 1;
} else {
  console.log("Typecheck passed (" + files.length + " root files).");
}
