# Bearbeiten

Gilt für **Server-Spaces** und **Entwürfe**. Repo-Spaces sind im Server nur lesbar, dort zeigt die Oberfläche „Im Repo bearbeiten“ (Link aus `editUrlTemplate`) und ab M9 „Im Browser bearbeiten“.

Mehrere Personen können dieselbe Seite gleichzeitig bearbeiten, wie in Google Docs. Das Verfahren, das Protokoll und den Umbau im Browser beschreibt [Live-Bearbeitung](../Architektur/Live-Bearbeitung.md). Den Weg für Skripte und Bilder beschreibt [Speicher → Schreiben](../Architektur/Speicher.md#schreiben-in-einem-server-space). Hier der Blick des Browsers:

![Zustände](Bearbeiten/zustaende.viz)

## Fälle

| Fall | Server | Oberfläche |
|---|---|---|
| eine Person tippt | jeder `push` wird ein Schritt, nach 3 s Pause ein Checkpoint, nach 10 min Pause ist die Version abgeschlossen | „gespeichert“, sobald alle Schritte bestätigt sind |
| zwei Personen, verschiedene Seiten | Schritte in zwei Dateien, beide landen im selben offenen Änderungssatz des Space, mit zwei Autoren | SSE meldet die fremde Änderung im Baum |
| zwei Personen, dieselbe Seite | der langsamere `push` bekommt `behind`, der Browser gleicht ab und schickt erneut | beide sehen sofort den gemeinsamen Text und den Cursor der anderen Person |
| zwei Personen, derselbe Knoten im Diagramm | die spätere Änderung gilt | Graph zeichnet neu, die frühere Änderung ist im Verlauf sichtbar |
| Seite wird umbenannt, während jemand tippt | `Files.Id` bleibt, Abo bleibt, `moved` an alle | Oberfläche folgt dem neuen Pfad, nichts geht verloren |
| Seite wird gelöscht, während jemand tippt | `closed` mit `deleted` | Hinweis, Text bleibt zum Kopieren |
| Person verliert das Recht während der Bearbeitung | `closed` mit `access` bzw. `not-found` | Hinweis, Text bleibt zum Kopieren |
| Verbindung bricht kurz ab | nichts, Schritte warten in der Datenbank | „nicht verbunden“, weiter tippen. Beim Wiederverbinden `open` mit `since`, nachholen, eigene Schritte senden. |
| Server startet neu | Schritte sind in der Datenbank, offene Checkpoints holt der Worker beim Start nach | Browser verbinden neu wie oben, SSE baut sich neu auf |
| Skript schreibt dieselbe Seite per `PUT` | wird ein Schritt mit `clientId = "api"` | erscheint live im Editor |
| Lizenz abgelaufen (nach Kulanz) | `push` → `error` `license`, Lesen und Mitlesen gehen | Editor nur lesbar, Hinweis an Admins |

## Warum keine Sperre „Seite wird bearbeitet“

Sperren müssen wieder freigegeben werden: nach geschlossenem Tab, Netzwerkabbruch oder Urlaub. Mit der Live-Bearbeitung braucht es keine. Wer eine Seite offen hat, sieht, wer sonst noch darin arbeitet.
