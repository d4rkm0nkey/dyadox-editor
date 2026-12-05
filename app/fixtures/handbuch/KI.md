# KI

SuperDoc bringt **keine eigene KI** mit. Du schließt deine eigene an, lokal oder beim Anbieter deiner Wahl. Die Doku verlässt deinen Rechner nur, wenn du das selbst so einstellst.

## Anbinden

1. <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>L</kbd> öffnet den KI-Assistenten rechts.
2. Beim ersten Mal fragt er nach der Verbindung. Jede Schnittstelle, die wie OpenAI spricht, geht:

| Anbieter | Adresse | Hinweis |
|---|---|---|
| Ollama | `http://localhost:11434/v1` | lokal und kostenlos, Modell z. B. `qwen3:8b` |
| LM Studio | `http://localhost:1234/v1` | lokal und kostenlos, Server in LM Studio starten |
| OpenAI | `https://api.openai.com/v1` | braucht einen API-Schlüssel |
| Firmen-Proxy | Adresse vom Admin | |

3. **Verbindung testen** prüft sie und listet die Modelle.

Die Verbindung liegt in `~/.config/superdoc/ai.json`, also **nicht** im Doku-Ordner. So landet der Schlüssel nie mit Git im Repository. Der Browser bekommt den Schlüssel nie zu sehen.

## Was die KI kann

Die KI bekommt gezielte Werkzeuge statt der ganzen Doku: Sie kann Seiten suchen, lesen, Links verfolgen und Seiten ändern. Frag zum Beispiel:

- „Wo steht, wie man eine Zeitachse schreibt?“
- „Füg auf der Seite Zahlen ein Balkendiagramm mit den Monaten Mai bis Juli hinzu.“
- „Fass die Seite Tastatur in fünf Punkten zusammen.“

## Prüfen oder Auto

<columns>
  <card title="Prüfen" tone="info">Jede Änderung der KI erscheint zuerst als Vergleich (vorher/nachher). Du übernimmst oder verwirfst sie.</card>
  <card title="Auto">Änderungen werden sofort übernommen. Mit <kbd>Strg</kbd>+<kbd>Z</kbd> nimmst du sie zurück.</card>
</columns>
