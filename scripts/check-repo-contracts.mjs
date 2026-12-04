import fs from "node:fs/promises"
import path from "node:path"
import { builtinModules } from "node:module"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const builtins = new Set(builtinModules.map((name) => name.replace(/^node:/, "")))

const privateVariables = [
  "BANGUMI_ACCESS_TOKEN",
  "BLOB_READ_WRITE_TOKEN",
  "VERCEL_OIDC_TOKEN",
  "CRON_SECRET",
  "ANIME_SYNC_SECRET",
  "PAPERS_SYNC_SECRET",
]

export async function checkContracts(root = repository) {
  const errors = []
  const sources = new Map()
  const report = (file, message) => errors.push(`${file}: ${message}`)
  async function scan(directory) {
    for (const entry of await fs.readdir(path.join(root, directory), { withFileTypes: true })) {
      const name = `${directory}/${entry.name}`
      if (entry.isDirectory()) await scan(name)
      else if (/\.[cm]?[jt]sx?$/.test(name) && !/\.(?:test|spec)\.[^.]+$|\.d\.ts$/.test(name)) {
        const source = ts.createSourceFile(
          name,
          await fs.readFile(path.join(root, name), "utf8"),
          ts.ScriptTarget.Latest,
          true,
        )
        sources.set(name, source)
      }
    }
  }
  for (const directory of ["app", "components", "lib"]) await scan(directory)

  function resolve(from, name) {
    const base = name.startsWith("@/")
      ? name.slice(2)
      : path.posix.normalize(path.posix.join(path.posix.dirname(from), name))
    return [
      base,
      ...[".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"].map(
        (extension) => base + extension,
      ),
    ].find((candidate) => sources.has(candidate))
  }
  const edges = new Map()

  for (const [name, source] of sources) {
    const imports = []
    edges.set(name, imports)
    function visit(node) {
      if (
        (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
        privateVariables.some((key) => node.text === `NEXT_PUBLIC_${key}`)
      )
        report(name, "private credentials must not use NEXT_PUBLIC_")

      let imported
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
        const bindings = node.importClause?.namedBindings
        const onlyTypes =
          !node.importClause?.name &&
          bindings &&
          ts.isNamedImports(bindings) &&
          bindings.elements.length > 0 &&
          bindings.elements.every((element) => element.isTypeOnly)
        if (!onlyTypes) imported = node.moduleSpecifier
      } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
        if (
          !node.exportClause ||
          !ts.isNamedExports(node.exportClause) ||
          node.exportClause.elements.some((element) => !element.isTypeOnly)
        )
          imported = node.moduleSpecifier
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText(source) === "require")
      )
        imported = node.arguments[0]
      if (imported && ts.isStringLiteralLike(imported)) {
        const target = imported.text

        imports.push({ target, resolved: resolve(name, target) })
      } else if (imported) {
        imports.push({ target: "<computed import>" })
      }

      ts.forEachChild(node, visit)
    }
    visit(source)
  }

  const visited = new Set()
  function browser(name, origin) {
    if (visited.has(name)) return
    visited.add(name)
    const source = sources.get(name)
    for (const { target, resolved } of edges.get(name) ?? []) {
      if (
        target === "<computed import>" ||
        target === "server-only" ||
        target === "@vercel/blob" ||
        builtins.has(target.replace(/^node:/, ""))
      )
        report(name, `${origin} reaches server dependency ${target}`)
      if (resolved) browser(resolved, origin)
    }
    const property = (node) =>
      ts.isPropertyAccessExpression(node)
        ? node.name.text
        : node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)
          ? node.argumentExpression.text
          : null
    const isEnvironment = (node) =>
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "process" &&
      property(node) === "env"
    function visit(node) {
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        if (isEnvironment(node.expression)) {
          const key = property(node)
          if (!key?.startsWith("NEXT_PUBLIC_"))
            report(name, `${origin} reaches a private or computed environment variable`)
        } else if (
          isEnvironment(node) &&
          !(ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent))
        )
          report(name, `${origin} reaches the private environment object`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  for (const [name, source] of sources) {
    if (
      source.statements.some(
        (statement) =>
          ts.isExpressionStatement(statement) &&
          ts.isStringLiteral(statement.expression) &&
          statement.expression.text === "use client",
      )
    )
      browser(name, name)
  }

  return [...new Set(errors)]
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = await checkContracts()
  if (errors.length) {
    console.error(errors.join("\n"))
    process.exitCode = 1
  } else console.log("Repository contracts passed")
}
