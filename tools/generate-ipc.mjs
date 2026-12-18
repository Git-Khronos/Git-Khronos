import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

// Rust is the only schema. The TypeScript AST adapter keeps existing named
// argument calls ergonomic without parsing Rust or duplicating its signatures.
// Hosting workflows opened by the user need not put command wrappers in
// the common startup module. The Rust registry still defines every wire type.
const deferredHosting = new Set([
  'connect_gitlab_note_account',
  'prepare_gitlab_note',
  'discard_gitlab_note',
  'submit_gitlab_note',
  'load_gitlab_merge_requests',
  'load_gitlab_merge_request_details',
  'discard_gitlab_fork_remote',
  'execute_gitlab_fork_remote',
  'load_ci_job_log',
  'preview_identity_scope',
  'apply_identity_scope',
  'load_hosted_filtered_pull_page',
  'load_hosted_reviewer_page',
  'workspace_github_review_account',
  'workspace_github_reviews',
  'workspace_gitlab_reviews',
  'load_hosted_pull_templates',
  'load_hosted_pull_commits',
  'load_hosted_issue',
  'prepare_issue_edit',
  'submit_issue_edit',
  'discard_issue_edit',
  'prepare_gitlab_fork_remote',
]);

export function adaptBindings(source) {
  return adaptBindingFiles(source).main;
}

export function adaptBindingFiles(source) {
  const file = ts.createSourceFile('native.ts', source, ts.ScriptTarget.Latest, true);
  const declaration = file.statements.flatMap(statement => ts.isVariableStatement(statement)
    ? [...statement.declarationList.declarations] : [])
    .find(declaration => declaration.name.getText(file) === 'commands');
  if (!declaration || !ts.isObjectLiteralExpression(declaration.initializer)) throw new Error('Missing generated commands');
  const entries = declaration.initializer.properties.map(property => {
    if (!ts.isPropertyAssignment(property) || !ts.isArrowFunction(property.initializer)) {
      throw new Error('Unexpected generated command');
    }
    const { body, parameters } = property.initializer;
    // The exporter appends transport options, named _options if the command has its own options.
    const transport = parameters.at(-1);
    if (!ts.isCallExpression(body) || body.expression.getText(file) !== '__TAURI_INVOKE'
        || !ts.isStringLiteral(body.arguments[0]) || body.typeArguments?.length !== 1
        || !transport?.questionToken || transport.type?.getText(file) !== 'InvokeOptions'
        || body.arguments[2]?.getText(file) !== transport.name.getText(file)) {
      throw new Error(`Missing native command for ${property.name.getText(file)}`);
    }
    const command = body.arguments[0].text;
    const fields = parameters.slice(0, -1).map(parameter => {
      const name = parameter.name.getText(file), type = parameter.type.getText(file);
      // Tauri accepts absent top-level Option arguments as null.
      const nullable = ts.isUnionTypeNode(parameter.type)
        && parameter.type.types.some(type => type.kind === ts.SyntaxKind.NullKeyword
          || (ts.isLiteralTypeNode(type) && type.literal.kind === ts.SyntaxKind.NullKeyword));
      return { name, type, nullable };
    });
    const args = fields.length
      ? `{ ${fields.map(field => `${field.name}${field.nullable ? '?' : ''}: ${field.type}`).join('; ')} }`
      : '{}';
    const optional = fields.every(field => field.nullable);
    const bind = optional ? '__bindOptionalCommand__' : '__bindCommand__';
    const signature = `(args${optional ? '?' : ''}: ${args}) => Promise<${body.typeArguments[0].getText(file)}>`;
    return { command, signature, bind };
  });
  const statement = file.statements.find(statement => ts.isVariableStatement(statement)
    && statement.declarationList.declarations.includes(declaration));
  const payloadsAndEvents = source.slice(0, statement.getStart(file)) + source.slice(statement.end);
  const transport = payloadsAndEvents.replace(
    'import { invoke as __TAURI_INVOKE } from "@tauri-apps/api/core";',
    "import { safeInvoke as TAURI_INVOKE } from './safe-json';",
  ).replace('import type { InvokeOptions } from "@tauri-apps/api/core";\n', '');
  if (transport === payloadsAndEvents) throw new Error('Missing generated Tauri transport import');
  // Factories share implementation, keep each export independently tree-shakable
  // and retain the previous distinction between required and default-empty calls.
  const binders = `
// Named-argument functions derived from the generated command AST.
function __bindCommand__<Args extends Record<string, unknown>, R>(command: string): (args: Args) => Promise<R> {
  return args => TAURI_INVOKE<R>(command, args);
}
function __bindOptionalCommand__<Args extends Record<string, unknown>, R>(command: string): (args?: Args) => Promise<R> {
  return (args: Args | Record<string, never> = {}) => TAURI_INVOKE<R>(command, args);
}

`;
  const deferred = entries.filter(entry => deferredHosting.has(entry.command));
  const immediate = entries.filter(entry => !deferredHosting.has(entry.command));
  const emit = ({ command, bind }, signature) =>
    `export const ${command}: ${signature} = /* @__PURE__ */ ${bind}(${JSON.stringify(command)});`;
  const main = transport + '\n' + binders
    + immediate.map(entry => emit(entry, entry.signature)).join('\n')
    + '\nexport type DeferredHostingCommandMap = {\n'
    + deferred.map(({ command, signature }) => `  ${command}: ${signature};`).join('\n')
    + '\n};\nexport type CommandMap = DeferredHostingCommandMap & {\n'
    + immediate.map(({ command }) => `  ${command}: typeof ${command};`).join('\n') + '\n};\n';
  const hosted = '// Generated from the Rust command registry by tools/generate-ipc.mjs. Do not edit.\n'
    + "import { safeInvoke as TAURI_INVOKE } from './safe-json';\n"
    + "import type { DeferredHostingCommandMap } from './native';\n"
    + binders
    + deferred.map(entry => emit(entry, `DeferredHostingCommandMap[${JSON.stringify(entry.command)}]`)).join('\n')
    + '\n';
  // Renderer models describe native output. Commands still use the exporter's
  // explicit _Deserialize inputs, where serde can accept omitted fields.
  return {
    main: main.replace(/^export type (\w+) = \1_Serialize \| \1_Deserialize;$/gm, 'export type $1 = $1_Serialize;')
      .replace(/^export type BinaryBody = .*$/m, 'export type BinaryBody = ArrayBuffer;')
      .replace(/[ \t]+$/gm, ''),
    hosted,
  };

}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const result = spawnSync('cargo', ['run', '--locked', '--quiet', '-p', 'git-khronos-desktop', '--features', 'export-ipc', '--example', 'export-ipc'],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || 'IPC generation failed');
  const output = adaptBindingFiles(result.stdout);
  const files = [
    ['libs/contracts/src/native.ts', output.main],
    ['libs/contracts/src/native-deferred-hosting.ts', output.hosted],
  ];
  for (const [path, content] of files) {
    if (process.argv.includes('--check')) {
      if (readFileSync(path, 'utf8') !== content) throw new Error(`Native IPC bindings are stale at ${path}. Run pnpm nx run contracts:generate`);
    } else {
      writeFileSync(path, content);
      console.log(`Generated ${path}`);
    }
  }
  if (process.argv.includes('--check')) console.log('Native IPC bindings are current.');
}
