'use strict';

// Build-time adapter. The host owns media loading, controls and preferences.
const {themes, notice} = require('./themes.json');

function extendCatalog(deck, approvedImages = {}) {
  const extended = {...deck};
  const ready = themes.every(({baseScene, image}) =>
    Object.hasOwn(deck, baseScene) && deck[baseScene] &&
    Object.hasOwn(approvedImages, image) && approvedImages[image]);
  if (!ready) return extended;

  for (const {id, title, baseScene, image, caption, staticUI} of themes) {
    if (Object.hasOwn(deck, id)) throw new Error('Duplicate scene ID: ' + id);
    extended[id] = Object.freeze({
      ...deck[baseScene], id, title, baseScene, caption, staticUI,
      plate: approvedImages[image], notice
    });
  }
  return extended;
}

module.exports = {extendCatalog};
