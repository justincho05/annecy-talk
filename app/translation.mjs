// Local processing needs no remote consent. Never carry approval from one host to another.
export function configureTranslation(p, ai, selection) {
  if (selection) {
    p.language = selection.language;
    p.translationOff = selection.auto === false;
    p.translationHost =
      selection.auto === true && !ai.localChat && selection.provider === ai.chat ? ai.chat : '';
  } else if (p.translationOff == null) {
    // Legacy clients saved false even when the employee only changed the menu language.
    p.translationOff = false;
    p.translationHost = p.auto && p.provider === ai.chat && !ai.localChat ? ai.chat : '';
  }
  p.auto = !!(ai.chat && !p.translationOff && (ai.localChat || p.translationHost === ai.chat));
  p.provider = p.auto ? ai.chat : '';
}
