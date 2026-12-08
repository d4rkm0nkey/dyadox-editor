# Retouren

<columns widths="2fr 3fr">
<column>

Eine Retoure startet, wenn die Kundin im Kundenkonto eine Rücksendung anmeldet. Sie druckt das Etikett aus und schickt das Paket ans Lager.

Ist die Ware in Ordnung, gibt es die Gutschrift. Ist sie beschädigt, klärt das Service-Team den Fall und entscheidet über Kulanz.

<card title="Frist" tone="warnung">
  Gutschriften müssen spätestens **14 Tage** nach Eingang der Ware gebucht sein.
</card>

</column>
<column>

<flow direction="tb">
  Angemeldet [start] -> Etikett erstellt
  Etikett erstellt -> Eingegangen: Paket im Lager
  Eingegangen [frage] -> Gutschrift: Ware in Ordnung
  Eingegangen -> Klärung: beschädigt
  Klärung --> Gutschrift: Kulanz
  Gutschrift -> Erledigt [ende]
</flow>

</column>
</columns>

## Zuständigkeit

Das Service-Team prüft alle Fälle im Zustand *Klärung*. Die Gutschrift bucht der [Bestellservice](../Architektur/Bestellservice.md).
![Eventstorming](Retouren/eventstorming.viz)
