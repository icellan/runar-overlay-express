import { readFileSync } from 'fs';
import { basename } from 'path';
import { compile } from 'runar-compiler';
import type { RunarArtifact } from 'runar-ir-schema';

/**
 * Compile a `.runar.ts` contract source file into a `RunarArtifact`.
 *
 * @param sourcePath  Absolute path to the contract source file.
 * @param fileName    Optional override for the file name passed to the compiler;
 *                    defaults to `basename(sourcePath)`.
 */
export function compileContract(sourcePath: string, fileName?: string): RunarArtifact {
  const source = readFileSync(sourcePath, 'utf-8');
  const result = compile(source, { fileName: fileName ?? basename(sourcePath) });
  if (!result.artifact) {
    throw new Error(`Compile failed: ${JSON.stringify(result.diagnostics)}`);
  }
  return result.artifact;
}
