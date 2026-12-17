'use strict';

// A window can appear, disappear or change position while the picker is open.
// Keep the native objects in the main process and never select by list position.
function displayChoices(capturer, active, timeoutMs = 6000) {
  let choices = new Map();
  let generation = 0;
  return {
    async list(previews, pickerId) {
      if (!active()) return null;
      const current = ++generation;
      let timer;
      try {
        const sources = await Promise.race([
          capturer.getSources({
            types: ['screen', 'window'],
            thumbnailSize: previews ? { width: 320, height: 180 } : { width: 0, height: 0 },
          }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('source timeout')), timeoutMs);
          }),
        ]);
        if (!active() || current !== generation) return null;
        const next = new Map();
        const items = [];
        for (const source of sources) {
          if (source.id === pickerId) continue;
          const key = source.id;
          let image = '';
          if (previews && !source.thumbnail?.isEmpty()) {
            try {
              image = source.thumbnail.toDataURL();
            } catch {
              // A missing preview must not hide the window or block the other choices.
            }
          }
          next.set(key, source);
          items.push({ key, name: source.name, image });
        }
        choices = next;
        return items;
      } finally {
        clearTimeout(timer);
      }
    },
    lookup(key) {
      return active() ? choices.get(key) : undefined;
    },
  };
}

module.exports = { displayChoices };
