# SuperDoc Server in .NET

Architektur- und Umsetzungsentwurf für das Backend von **SuperDoc Server** (Phase 2, Meilensteine M7–M9), von Hand geschrieben in **.NET 11**. Die Doku ist zugleich ein Beispiel für SuperDoc: Sie beschreibt den Server so, wie später jede Firma ihre Services beschreiben soll.

Ziel dieser Doku: Wer sie von oben nach unten liest, kann den Dienst **Schritt für Schritt herunterprogrammieren**. Sie legt Module, Datenmodell, Endpunkte, Abläufe, Betrieb und die Reihenfolge der Umsetzung fest. Den Code schreibt der Mensch, das Design steht hier.

<columns>
  <kpi label="Dienste im Betrieb" value="2" note="Server-Container ohne Zustand + PostgreSQL"></kpi>
  <kpi label="Module" value="11" note="modularer Monolith"></kpi>
  <kpi label="Endpunkte" value="84" note="Oberfläche 22 · Verwaltung 46 · SCIM 12 · Betrieb 4"></kpi>
  <kpi label="Umsetzungsschritte" value="11" note="S1–S11, je mit Abnahmetest"></kpi>
</columns>

## Das Wichtigste in einem Bild

![Container](Architektur/container.viz)

## Leitentscheidungen

| # | Entscheidung | Kurz begründet |
|---|---|---|
| 1 | **Modularer Monolith** in einem Prozess | on-prem: ein Docker-Image ohne Zustand. Keine verteilten Fehler. |
| 2 | **PostgreSQL** als einzige Datenbank | betreiben Kunden ohnehin, deutsche Volltextsuche, Weg zu gehosteter Version und Hochverfügbarkeit |
| 3 | **Inhalte in der Datenbank** nach dem Git-Prinzip (Blobs, Revisionen, Änderungssätze), Git nur als Exportformat | Schreiben, Versionen und Index in einer Transaktion, Sicherung = Datenbanksicherung |
| 4 | **Push statt Pull**: Repos veröffentlichen per `superdoc publish` | Server braucht keinen Zugang zur Git-Plattform |
| 5 | **Rechte nur pro Space**, im Speicher berechnet | eine Stelle prüft alles: Oberfläche, API, Suche, SSE, Backlinks |
| 6 | **BFF mit Cookie** für den Browser, Tokens für Skripte | keine Tokens im Browser, CSRF klein halten |
| 7 | **Minimal APIs** und Module als Ordner, keine Mediator-Bibliothek | wenig Zeremonie für eine Person |
| 8 | **Was nicht sichtbar ist, gibt es nicht** (404 statt 403) | Titel und Existenz fremder Spaces werden nie verraten |
| 9 | **Live-Bearbeitung mit zentraler Reihenfolge**: Schritte von CodeMirror, der Server prüft nur die Version | mehrere Personen in einer Seite wie in Google Docs, ohne CRDT-Bibliothek im Server |

Begründungen und verworfene Alternativen: [Architektur → Entscheidungen](Architektur.md#entscheidungen).

## Wo finde ich was?

| Seite | Inhalt |
|---|---|
| [Architektur](Architektur.md) | Systemkontext, Container, Technik, Entscheidungen |
| [Module](Architektur/Module.md) | die 11 Module, Abhängigkeiten, Projektstruktur, Schnittstellen im Code |
| [Datenmodell](Architektur/Datenmodell.md) | Tabellen, Beziehungen, Indizes, PostgreSQL-Einrichtung |
| [Rechte](Architektur/Rechte.md) | Rollen, Vererbung, Algorithmus, Beispiel, Testmatrix |
| [Speicher](Architektur/Speicher.md) | Inhalte nach dem Git-Prinzip in PostgreSQL, Schreiben, Konflikte, Versionen, Export |
| [Live-Bearbeitung](Architektur/Live-Bearbeitung.md) | mehrere Personen in einer Seite: Verfahren, Protokoll, Checkpoints, Umbau im Browser |
| [Schnittstellen](Schnittstellen.md) | Konventionen, Fehler, Authentifizierung, alle Endpunkte |
| [Abläufe](Ablaeufe.md) | Anmeldung, Veröffentlichen, Bearbeiten, Suche, MR aus dem Browser |
| [Betrieb](Betrieb.md) | Docker, Konfiguration, Sicherung, Updates, Monitoring, Sicherheit |
| [Umsetzung](Umsetzung.md) | Schritte S1–S11, Tests, Definition of Done, Risiken |

<card title="Woher die Anforderungen stammen" tone="info">
Planungsdokumente im SuperDoc-Projekt: `docs/16-server.md` (Konzept Server), `docs/13-produktrichtung.md`, Meilensteine M7–M9 in `docs/06-roadmap.md` und Etappen E3–E5 in `docs/15-roadmap-phase-1-2.md`. Die REST-Schnittstelle der Oberfläche folgt der heutigen POC-API in `app/server/docsApi.ts`.
</card>
