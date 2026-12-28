import { state } from '../core.js';
import { wrappedRouter } from '../router.js';

// Apply current pin-style + marker-size to all live places without
// rebuilding the map. Falls back to a full router pass if no map.
export function refreshPlaceMarkerIcons() {
  if (!state._placeClusterGroup) { wrappedRouter(); return; }
  state._placeClusterGroup.redraw();
}
