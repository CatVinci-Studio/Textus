import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { layerRoot, type Layer } from "../tokens/layers";

/** Draws `children` in window layer `layer` (engine/tokens/layers.ts). */
export function Overlay({
  layer,
  children,
}: {
  layer: Layer;
  children: ReactNode;
}) {
  return createPortal(children, layerRoot(layer));
}
