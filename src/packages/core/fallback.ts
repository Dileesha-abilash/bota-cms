// The same precedence is used by the generator and the runtime.
export function fallbackPaths(base: string[], defaultRole: string, custom?: string) {
  const levels: string[][] = [];
  for (let i = base.length; i >= 0; i--) {
    levels.push(base.slice(0, i));
    if (i === 3 && base[2] !== defaultRole) levels.push([...base.slice(0, 2), defaultRole]);
  }
  return custom ? [...levels.map((p) => [...p, custom]), ...levels] : levels;
}
