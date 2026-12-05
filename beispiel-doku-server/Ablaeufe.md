# Abläufe

Was im Server passiert, wenn jemand etwas tut. Das Bild zeigt die Ereignisse im Überblick, die Unterseiten zeigen je Ablauf, wer wen in welcher Reihenfolge aufruft.

![Überblick](Ablaeufe/eventstorming.viz)

*Rote Zettel = bekannte Schwachstellen. Ungültiges `layout.json` nach gleichzeitigem Verschieben repariert der Browser, dessen Schritt es verursacht hat. Liegengebliebene Vorschauen löscht der Aufräum-Job nach 14 Tagen.*

| Ablauf | Auslöser | Ergebnis | Seite |
|---|---|---|---|
| Anmeldung | Person öffnet den Server | Cookie, Person und Gruppen abgeglichen | [Anmeldung](Ablaeufe/Anmeldung.md) |
| Veröffentlichen | Pipeline nach Merge oder in einer MR | neuer Stand eines Repo- oder Vorschau-Space | [Veröffentlichen](Ablaeufe/Veroeffentlichen.md) |
| Bearbeiten | eine oder mehrere Personen tippen in einer Seite eines Server-Space | Schritte sofort bei allen, Revision nach dem Checkpoint | [Bearbeiten](Ablaeufe/Bearbeiten.md) |
| Suchen | Person tippt in die Suche | Treffer nur aus sichtbaren Spaces | [Suche](Ablaeufe/Suche.md) |
| Repo-Doku im Browser ändern (M9) | Person klickt „Bearbeiten“ in einem Repo-Space | MR in GitLab oder GitHub | [MR aus dem Browser](Ablaeufe/MR-Bearbeitung.md) |

## Hintergrund-Jobs

Alle Jobs laufen im selben Prozess als `BackgroundService`. Es gibt keinen Scheduler wie Quartz oder Hangfire. Periodische Jobs nehmen vorher einen `pg_try_advisory_lock`, damit sie auch bei einer späteren zweiten Instanz nur einmal laufen. Bearbeitungssitzungen brauchen keinen Job: Sie werden beim nächsten Schreiben geschlossen.

| Job | Modul | Takt | Aufgabe |
|---|---|---|---|
| `OutboxWorker` | Common | sofort per `LISTEN`, sonst alle 5 s | offene `OutboxEvents` holen (`FOR UPDATE SKIP LOCKED`), an die Handler verteilen: Index (`Pages`, `Links`), SSE, Lizenzzählung |
| `CheckpointWorker` | Content | per `NOTIFY superdoc_live`, 3 s nach dem letzten Schritt einer Datei, spätestens nach 30 s, beim Start | Schritte zu Blob, Revision und `ContentChanged` |
| `PreviewCleanupJob` | Publishing | stündlich | Vorschauen ohne Veröffentlichung seit 14 Tagen löschen |
| `StaleSpaceJob` | Publishing | täglich | Repo-Spaces markieren, die seit 90 Tagen nicht veröffentlicht wurden (Hinweis im Baum) |
| `DraftStateJob` | Platform | alle 10 min | Status offener MRs abfragen, gemergte und geschlossene Entwürfe abschließen |
| `AuditRetentionJob` | Audit | täglich | Einträge älter als 2 Jahre löschen |
| `LicenseCheckJob` | Licensing | täglich | Ablauf prüfen, aktive Bearbeiter zählen, Warnung an Admins |
| `BlobCleanupJob` | Content | täglich | Blobs ohne Verweis löschen, erledigte Outbox-Einträge älter als 7 Tage und Schritte älter als 24 h nach dem Checkpoint löschen |

Jeder Job fängt seine Fehler selbst, schreibt sie ins Log und eine Metrik (`superdoc_job_failures_total{job}`) und macht beim nächsten Takt weiter. Ein Job darf den Prozess nie beenden.
