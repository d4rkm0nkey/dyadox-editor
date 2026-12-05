# Betrieb

## Lagebild

![Lagebild](Betrieb/lage.viz)

## Spalten mit Karten und Markdown darin

<columns>
  <card title="Bereitschaft" tone="warnung">
    Diese Woche: **Team Retoure**, erreichbar über [Start](README.md).
  </card>
  <ampel stand="gelb">
    Zahlungsanbieter langsam, *Bestellungen laufen*.
  </ampel>
</columns>

## Eigene Diagrammtypen

<abhaengigkeiten>
  Retouren-API [kritisch]: muss laufen
  Retouren-API -> Datenbank
  Retouren-API ..> Mailversand: optional
</abhaengigkeiten>

<lage-board height="160">
  <kpi id="k1" label="Durchsatz" value="120" unit="/min"></kpi>
</lage-board>

## Code

```cs title="Program.cs" {2} lines collapse=false
var app = WebApplication.Create();
app.MapGet("/", () => "ok");
app.Run();
```

```diff ts
- const alt = 1;
+ const neu = 2;
```

| Umgebung | Adresse |
|---|---|
| Test | `retoure.test.intern` |
| Live | `retoure.intern` |

## Eigenes HTML

<div class="hinweis">Wartung jeden Dienstag 06:00 Uhr.</div>

<style>
  .hinweis { background: var(--doc-warning-bg); border-radius: var(--doc-radius); padding: var(--doc-space-m); }
</style>

<script>
  root.querySelector('.hinweis')?.setAttribute('data-gesehen', '1');
</script>
