/** The scores to choose from, and what the reader has made of them. Changes are kept in the browser, for each score apart. */
const files = import.meta.glob<string>('../examples/*.jianpu', { query: '?raw', import: 'default', eager: true });

const BLANK = 'T:\nK:C\nM:4/4\nQ:90\n\n| 1 2 3 4 | 5 - - - |]\n';

export interface Source {
  id: string;
  name: string;
  original: string;
}

const title = (text: string) => text.match(/^T:\s*(.+)$/m)?.[1]!.trim();

export const sources: Source[] = [
  { id: 'new', name: 'New score', original: BLANK },
  ...Object.entries(files).map(([path, original]) => ({ id: path.replace(/^.*\/|\.jianpu$/g, ''), name: title(original) ?? path, original }))
];

// Private windows may have no storage; then nothing is remembered.
const attempt = <T>(action: () => T): T | undefined => {
  try {
    return action();
  } catch {
    return undefined;
  }
};
const KEY = 'musojianpu:';
export const load = (key: string) => attempt(() => localStorage.getItem(KEY + key)) ?? undefined;
export const save = (key: string, value: string) => attempt(() => localStorage.setItem(KEY + key, value));
export const forget = (key: string) => attempt(() => localStorage.removeItem(KEY + key));

// ---- Links ----

const through = async (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** The whole score goes into the link, after the #, which browsers do not send to the server. */
export async function toLink(text: string): Promise<string> {
  const packed = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  const code = btoa(Array.from(packed, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${location.origin}${location.pathname}#score=${code}`;
}

export async function fromLink(hash: string): Promise<string | undefined> {
  const code = hash.match(/^#score=([\w-]+)$/)?.[1];
  if (!code) return undefined;
  try {
    const packed = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    return new TextDecoder().decode(await through(packed, new DecompressionStream('deflate-raw')));
  } catch {
    return undefined;
  }
}
