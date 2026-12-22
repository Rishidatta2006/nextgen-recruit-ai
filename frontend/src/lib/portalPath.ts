import { isPreviewModeEnabled } from './demoMode';

/**
 * Resolves an internal portal route path while keeping development visual
 * preview or public portfolio demo navigation strictly inside `/__preview`.
 *
 * In normal production builds both flags are false, so this returns `targetPath` unchanged.
 */
export function resolvePortalPath(currentPathname: string, targetPath: string): string {
  if (isPreviewModeEnabled() && currentPathname.startsWith('/__preview/')) {
    return `/__preview${targetPath}`;
  }
  return targetPath;
}
