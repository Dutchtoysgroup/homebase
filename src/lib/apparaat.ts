/** Een telefoon of tablet zonder muis en (dus meestal) zonder toetsenbord. Voor tekst die niet via CSS kan wisselen. */
export const alleenTouch = () => typeof window !== "undefined" && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
