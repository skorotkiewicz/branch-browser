import { createCard, renderCard, bindCanvasInput } from './card.js';
import { RESIZE_GRIP } from './geometry.mjs';

const surface = document.body;
surface.style.setProperty('--resize-grip', `${RESIZE_GRIP}px`);
const input = window.branch.frameInput;
bindCanvasInput(surface, input);
let card;
window.branch.onState((tab) => {
  if (card?.root.dataset.id !== tab.id) {
    card = createCard(tab.id, input);
    card.root.classList.add('selected');
    surface.replaceChildren(card.root);
  }
  surface.classList.toggle('rose', tab.rose);
  renderCard(card, tab);
});
