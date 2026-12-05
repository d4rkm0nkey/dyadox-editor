---
covers:
  - src/Retoure/**
titel: Eigene Schlüssel im Seitenkopf sind erlaubt und werden übergangen
---

# Retoure

Gleicher Name heißt gleiches Element. Tags stehen in eckigen Klammern, die Beschreibung nach dem Doppelpunkt, eine Gruppe ist eine Zeile mit Doppelpunkt und eingerückten Zeilen darunter.

## Kontext

<c4-context id="retoure-kontext">
  # Kommentarzeile
  Kundin [person]: meldet Rücksendungen an
  Shop:
    Retourenportal: Anmeldung und Etikett
    Bestellservice: bucht die Gutschrift
  Sage [extern]: Buchhaltung
  Kundin -> Retourenportal: meldet an
  Retourenportal --> Bestellservice: Retoure eingegangen
  Bestellservice -> Sage: bucht Gutschrift
</c4-context>

## Kennungen und eigenes HTML in einem Element

<flow direction="tb">
  k1 = Kundin [start]
  k2 = Kundin [ende]
  $k1 -> Retoure prüfen
  Retoure prüfen -> $k2: Gutschrift
</flow>

<c4-context>
  Zahlungsanbieter [extern]: zahlt aus
  Bestellservice -> Zahlungsanbieter: erstattet
  <part for="Zahlungsanbieter">
    <strong>PayFlux</strong><br>Erstattung in 1–2 Tagen
  </part>
</c4-context>

## Eingebettete Darstellung, Bild und Anhang

![Retouren-Kontext](Retoure/kontext.viz "height=320")

![Etikett](Retoure/etikett.png "=200 Etikett zum Ausdrucken")

[Ablauf als Text](Retoure/ablauf.txt)

## Code aus dem Repo

<code-file src="src/Retoure/Gutschrift.cs" lines="3-5" title="Gutschrift"></code-file>

Mehr dazu unter [Gutschrift](Retoure/Gutschrift.md).
