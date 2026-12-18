// The same precedence is used by the generator and the runtime.
export function fallbackPaths(
  base: string[],
  defaultRole: string,
  custom?: string,
  methodScoped = false,
) {
  const levels: string[][] = [];
  for (let i = base.length; i >= 0; i--) {
    levels.push(base.slice(0, i));
    if (i === 3 && base[2] !== defaultRole) levels.push([...base.slice(0, 2), defaultRole]);
  }
  if (!custom) return levels;
  // A method-scoped function may inherit role and method hooks only.
  // Regular lifecycle hooks still fall back through the table and global levels.
  const customLevels = methodScoped
    ? levels.filter((p) => p.length >= 2)
    : levels.filter((p) => p.length === 1);
  return [...customLevels.map((p) => [...p, custom]), ...levels];
}
