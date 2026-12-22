/**
 * Resolves an internal portal route path while keeping development visual
 * preview navigation strictly inside the `/__preview` namespace.
 *
 * In production builds `import.meta.env.DEV` is statically false, so this
 * always returns `targetPath` unchanged.
 */
export function resolvePortalPath(currentPathname: string, targetPath: string): string {
  if (
    import.meta.env.DEV &&
    import.meta.env.VITE_VISUAL_PREVIEW === 'true' &&
    currentPathname.startsWith('/__preview/')
  ) {
    return `/__preview${targetPath}`;
  }
  return targetPath;
}
