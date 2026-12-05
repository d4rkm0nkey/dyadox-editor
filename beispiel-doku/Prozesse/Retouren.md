# Retouren

Eine Retoure startet, wenn die Kundin im Kundenkonto eine Rücksendung anmeldet.

<flow>
  Angemeldet [start] -> Etikett erstellt
  Etikett erstellt -> Eingegangen: Paket im Lager
  Eingegangen [frage] -> Gutschrift: Ware in Ordnung
  Eingegangen -> Klärung: beschädigt
  Klärung --> Gutschrift: Kulanz
  Gutschrift -> Erledigt [ende]
</flow>

<card title="Frist" tone="warnung">
  Gutschriften müssen spätestens **14 Tage** nach Eingang der Ware gebucht sein.
</card>
## Zuständigkeit

Das Service-Team prüft alle Fälle im Zustand *Klärung*. Die Gutschrift bucht der [Bestellservice](../Architektur/Bestellservice.md).
![Eventstorming](Retouren/eventstorming.viz)
