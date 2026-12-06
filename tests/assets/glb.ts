// Node helpers for the asset tests: list the shipped GLBs and read the JSON chunk of each. Node types are not in the test project,
// so the modules are typed here by hand (the same pattern as tests/parts/loader-glb.test.ts).
interface NodeFs {
  readFileSync(path: string): Uint8Array;
  readdirSync(path: string): string[];
  statSync(path: string): { isDirectory(): boolean; size: number };
}
interface NodeChildProcess {
  execFileSync(file: string, args: string[], options: { encoding: 'utf8'; timeout: number }): string;
}
interface NodeProcess {
  cwd(): string;
  execPath: string;
}

export const fs = (await import('node:fs' as string)) as NodeFs;
export const childProcess = (await import('node:child_process' as string)) as NodeChildProcess;
export const proc = (globalThis as unknown as { process: NodeProcess }).process;

/** The folder of the shipped assets, with forward slashes. */
export const PUBLIC_DIR = `${proc.cwd()}/src/client/public`.split(String.fromCharCode(92)).join('/');

/** Every .glb under `dir` (a path under PUBLIC_DIR), as paths relative to PUBLIC_DIR. */
export function listGlbs(dir = `${PUBLIC_DIR}/assets/models`): string[] {
  const out: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    const path = `${dir}/${name}`;
    if (fs.statSync(path).isDirectory()) out.push(...listGlbs(path));
    else if (name.endsWith('.glb')) out.push(path.slice(PUBLIC_DIR.length + 1));
  }
  return out.sort();
}

/** The JSON chunk of a GLB (relative to PUBLIC_DIR), as text. */
export function glbJson(relPath: string): string {
  const bytes = fs.readFileSync(`${PUBLIC_DIR}/${relPath}`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== 'glTF') throw new Error(`${relPath} is not a GLB`);
  const length = view.getUint32(12, true);
  const type = String.fromCharCode(...bytes.subarray(16, 20));
  if (type !== 'JSON') throw new Error(`${relPath} has no JSON chunk first`);
  return new TextDecoder().decode(bytes.subarray(20, 20 + length));
}

/** Socket count of a GLB: the nodes whose name starts with SOCKET_ (the empties the blueprints seat parts on). */
export function socketCount(relPath: string): number {
  const json = JSON.parse(glbJson(relPath)) as { nodes?: { name?: string }[] };
  return (json.nodes ?? []).filter((n) => (n.name ?? '').startsWith('SOCKET_')).length;
}
