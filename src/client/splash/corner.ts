/** The window's top-right corner, shared by the Sharp Eye tab and the workshop plaque: a wrapping row, so neither covers the other (see `.stage-corner` in splash.css). */
export function cornerOf(stage: HTMLElement): HTMLElement {
  let corner = stage.querySelector<HTMLElement>(':scope > .stage-corner');
  if (!corner) {
    corner = document.createElement('div');
    corner.className = 'stage-corner';
    stage.append(corner);
  }
  return corner;
}
