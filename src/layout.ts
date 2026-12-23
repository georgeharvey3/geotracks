/**
 * Shared geometry for the game screen's two-layer layout (map + control panel).
 *
 * An Equal Earth world is roughly 2:1, which drives the whole split:
 *
 *   Landscape — the viewport is close enough to the world's own shape that the
 *     map can cover it edge to edge, and the panel floats over one corner.
 *   Portrait — the two stack: the panel is a tray at the bottom sized to its
 *     own content, and the map covers every pixel it leaves. The world fills the
 *     band's height and the player pans sideways to the rest of it.
 */
export const LANDSCAPE_QUERY = "(min-aspect-ratio: 13/10)";

/** The same breakpoint as an `sx` key. */
export const LANDSCAPE_MEDIA = `@media ${LANDSCAPE_QUERY}`;

/** Vertical space the overlay chrome (home button + title) needs left clear. */
export const CHROME_CLEARANCE = 56;

/** Landscape: the panel's width, and its gap from the edge of the screen. */
export const PANEL_WIDTH = 380;
export const PANEL_MARGIN = 24;

/**
 * What floats over the game's map, in px along each edge, so that a country the
 * map brings into view does not arrive underneath it. Landscape has the panel on
 * the right; portrait has the standings under the chrome, and its tray sits
 * below the map rather than over it.
 */
export const GAME_MAP_INSETS = {
  landscape: {
    top: CHROME_CLEARANCE,
    right: PANEL_WIDTH + PANEL_MARGIN,
    bottom: 0,
    left: 0,
  },
  portrait: { top: CHROME_CLEARANCE + 80, right: 0, bottom: 0, left: 0 },
};

/**
 * Portrait ceiling on the tray. The tray is content-sized, and collapsed it
 * stays well under this; the cap only bites when the player expands the guess
 * board, and it guarantees the map keeps a usable band of the screen.
 */
export const PORTRAIT_PANEL_MAX_HEIGHT = "72%";

/**
 * The parts of the viewport an iPhone keeps for itself.
 *
 * Installed to a home screen the app is drawn edge to edge — `viewport-fit=cover`
 * in `index.html` is what asks for that — which means the notch or Dynamic
 * Island overlaps the top of the screen, the home indicator overlaps the bottom,
 * and in landscape one whole side is behind the camera housing. The map wants
 * exactly that: it is the ground, and ground should reach the edges. Everything
 * *placed on* the map does not, so each piece of floating chrome adds the inset
 * on the edge it is pinned to.
 *
 * `env()` resolves to 0 wherever there is nothing to avoid — every desktop
 * browser, and any iOS that insets the web view itself instead — so these are
 * additive rather than a branch, and the layout is unchanged everywhere else.
 * The fallback argument matters: an engine that has never heard of `env()` drops
 * the whole declaration, and `calc(24px + 0px)` is the value we wanted anyway.
 *
 * @param edge  which inset to read
 * @param base  the spacing the design already wanted there, in px
 */
export const safeArea = (
  edge: "top" | "right" | "bottom" | "left",
  base: number,
): string => `calc(${base}px + env(safe-area-inset-${edge}, 0px))`;
