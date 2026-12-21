import { useEffect } from "react";
import { emojiAusTextknoten } from "../lib/utils.js";

// Die älteren Ansichten setzen Emojis als Symbole (🔴 Status, 🏗️ Gewerk,
// 👷 Rolle). In Office-Version und Handy-App tragen Wort, Farbe und Linien-
// Icon die Bedeutung: Emojis aus allen Textknoten entfernen (auch aus
// Dialogen, die per Portal am <body> hängen), auch nach jedem Neuzeichnen.
// Eingabefelder (Werte) und editierbare Bereiche bleiben unberührt.
export function useOhneEmoji(aktiv = true) {
  useEffect(() => {
    if (!aktiv) return;
    const wurzel = document.body;
    const knoten = n => {
      if (n.nodeType === 3) { const neu = emojiAusTextknoten(n.nodeValue); if (neu !== n.nodeValue) n.nodeValue = neu; return; }
      if (n.nodeType !== 1 || n.isContentEditable) return;
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      for (let t = w.nextNode(); t; t = w.nextNode()) { const neu = emojiAusTextknoten(t.nodeValue); if (neu !== t.nodeValue) t.nodeValue = neu; }
    };
    knoten(wurzel);
    const beobachter = new MutationObserver(liste => {
      for (const m of liste) {
        if (m.type === "characterData") knoten(m.target);
        else m.addedNodes.forEach(knoten);
      }
    });
    beobachter.observe(wurzel, { subtree: true, childList: true, characterData: true });
    return () => beobachter.disconnect();
  }, [aktiv]);
}
