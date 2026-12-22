/**
 * Centralized, strict opt-in feature flags for isolated UI preview and the
 * zero-cost public portfolio demo build (`VITE_PUBLIC_PORTFOLIO_DEMO=true`).
 *
 * Normal production builds leave `VITE_PUBLIC_PORTFOLIO_DEMO` unset (`false`),
 * keeping all preview routes excluded and all live backend protections active.
 */

export function isPublicPortfolioDemoEnabled(): boolean {
  return import.meta.env.VITE_PUBLIC_PORTFOLIO_DEMO === 'true';
}

export function isPreviewModeEnabled(): boolean {
  return (
    (import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true') ||
    isPublicPortfolioDemoEnabled()
  );
}
