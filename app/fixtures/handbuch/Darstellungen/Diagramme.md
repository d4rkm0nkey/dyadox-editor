# Diagramme

Kästen und Pfeile in der [gemeinsamen Kurzschreibweise](../Darstellungen.md). Das Layout rechnet Dyadox selbst aus. Wenn dir eine Position nicht gefällt, zieh das Element einfach woanders hin (siehe [Bearbeiten](../Bearbeiten.md)).

## C4-Kontext

Das System in seiner Umgebung: Wer benutzt es, mit welchen anderen Systemen spricht es?

<c4-context direction="tb">
  Kundin [person]: bestellt im Shop
  Service-Team [person]: beantwortet Anfragen

  Shop:
    Web-Shop: Katalog und Kasse
    Bestellservice: Bestellungen und Status
    Web-Shop -> Bestellservice: legt Bestellung an

  Kundin -> Web-Shop: bestellt
  Service-Team -> Bestellservice: prüft
  Web-Shop -> Zahlungsanbieter [extern]: Zahlung autorisieren
  Bestellservice --> Paketdienst [extern]: Sendung anmelden
</c4-context>

`direction="tb"` zeichnet von oben nach unten, `direction="lr"` von links nach rechts.

## C4-Container

Die Ebene darunter: Aus welchen laufenden Teilen besteht das System? Die Technik steht vorn in der Beschreibung.

<c4-container>
  Kundin [person]
  Shop:
    Web-Shop [web]: Vue.js · Katalog und Kasse
    Bestell-API: .NET · Bestellungen
    Bestell-DB [db]: PostgreSQL
    Versand-Job [job]: nachts · meldet Sendungen
    Web-Shop -> Bestell-API: REST
    Bestell-API -> Bestell-DB: liest und schreibt
    Versand-Job -> Bestell-DB: liest
  Kundin -> Web-Shop: bestellt
  Bestell-API --> order.created [topic]: veröffentlicht
  Versand-Job -> Paketdienst [extern]: Sendungen
</c4-container>

Arten: `[person]`, `[web]`, `[db]`, `[topic]`, `[job]`, `[extern]`, `[ki]`.

## Klassendiagramm

Eigenschaften und Methoden stehen eingerückt unter der Klasse.

<classes direction="lr">
  Bestellung:
    +nummer: string
    +status: Status
    +summe(): Geld
  Position:
    +menge: int
    +preis: Geld
  Artikel:
    +name: string
  Buch:
    +isbn: string
  Gutschein:
    +wert: Geld
  Bestellung "1" *-- "1..*" Position
  Position "*" -- "1" Artikel
  Artikel <|-- Buch
  Artikel <|-- Gutschein
</classes>

| Pfeil | Bedeutung |
|---|---|
| `A -- B` | Assoziation |
| `A -> B` | gerichtete Assoziation |
| `A ..> B` | Abhängigkeit |
| `A <\|-- B` | B erbt von A |
| `B ..\|> A` | B realisiert die Schnittstelle A |
| `A *-- B` | Komposition: B gehört zu A |
| `A o-- B` | Aggregation |

Multiplizitäten stehen in Anführungszeichen neben dem Pfeil: `Bestellung "1" *-- "1..*" Position`. Mehrere Unterklassen derselben Oberklasse hängen an einem gemeinsamen Stamm.

## Ablauf

Prozesse, Statusmodelle und Entscheidungswege.

<flow>
  Eingang [start] -> Prüfung
  Prüfung [frage] -> Versand: ok
  Prüfung -> Klärung [fehler]: unklar
  Klärung --> Prüfung: nach Rückfrage
  Versand -> Fertig [ende]
</flow>

Arten: `[start]`, `[ende]`, `[frage]`, `[db]`, `[dokument]`, `[person]`, `[fehler]`.

## C4-Komponente

Die dritte Ebene: Wie ist ein einzelner Dienst innen aufgebaut? Die Gruppe ist die Containergrenze.

<c4-component>
  Web-Shop [container]
  Bestell-API:
    Bestell-Controller [api]: ASP.NET · REST-Endpunkte
    Bestell-Dienst: Regeln und Preise
    Bestell-Repository [repo]: EF Core
    Bestell-Controller -> Bestell-Dienst
    Bestell-Dienst -> Bestell-Repository
  Bestell-DB [db]: PostgreSQL
  Web-Shop -> Bestell-Controller: REST
  Bestell-Repository -> Bestell-DB: SQL
  Bestell-Dienst --> order.created [topic]: veröffentlicht
</c4-component>

Arten: `[api]`, `[repo]`, `[db]`, `[topic]`, `[container]`, `[extern]`.

## Deployment

Wo läuft was? Gruppen lassen sich beliebig tief verschachteln: Umgebung, Cluster, Namespace. Instanzen, Technik und Ports stehen in der Beschreibung.

<deployment>
  Kundin [person]
  Produktion [umgebung]:
    prod-1 [cluster]:
      shop [namespace]:
        Ingress [lb]: nginx · :443
        Web-Shop: 2× · Vue.js
        Bestell-API: 3× · .NET 8
        Ingress -> Web-Shop
        Ingress -> Bestell-API: /api
    Datenbank-Server [knoten]:
      Bestell-DB [db]: PostgreSQL 16 · primär
      Bestell-DB-Replik [db]: PostgreSQL 16 · lesend
      Bestell-DB --> Bestell-DB-Replik: Streaming-Replikation
  Kundin -> Ingress: HTTPS
  Bestell-API -> Bestell-DB: :5432
</deployment>

Arten: `[lb]`, `[db]`, `[queue]`, `[job]`, `[speicher]`, `[person]`, `[extern]`. Arten von Gruppen stehen als Marke am Titel: `[umgebung]`, `[zone]`, `[cluster]`, `[namespace]`, `[knoten]`.

## System Design

Das große Bild für ein Design-Review: Wie läuft eine Anfrage durchs System, wo wird skaliert, zwischengespeichert und abgelegt? Weniger formal als C4 und ohne Ebenen. Gruppen sind Regionen oder Zonen.

<system-design>
  Kundin [client]: Browser · App
  CDN [cdn]: Bilder · JS
  eu-central [region]:
    Load Balancer [lb]
    Gateway [gateway]: Auth · Rate Limit
    Bestell-Dienst: 3× · Go
    Redis [cache]: Warenkörbe
    Bestell-DB [db]: PostgreSQL · Replik
    orders [queue]: Kafka
    Versand-Worker [worker]
    Load Balancer -> Gateway
    Gateway -> Bestell-Dienst
    Bestell-Dienst -> Redis
    Bestell-Dienst -> Bestell-DB
    Bestell-Dienst --> orders: OrderPlaced
    orders --> Versand-Worker
  Kundin -> CDN
  Kundin -> Load Balancer: HTTPS
</system-design>

Arten: `[client]`, `[cdn]`, `[lb]`, `[gateway]`, `[cache]`, `[db]`, `[suche]`, `[speicher]`, `[queue]`, `[worker]`, `[extern]`. Arten von Gruppen: `[region]`, `[zone]`.

## Messaging

Ein Pfeil in ein Topic heißt veröffentlichen, ein Pfeil aus einem Topic heißt abonnieren.

<messaging>
  Bestell-API -> order.created [topic]: OrderCreated
  order.created -> Versand-Dienst: sub versand
  order.created -> Rechnungs-Dienst: sub rechnung
  Rechnungs-Dienst ..> order.created.dlq [dlq]: nach 3 Versuchen
</messaging>

Arten: `[topic]`, `[dlq]`, `[db]`, `[extern]`. `..>` steht für den Weg bei Fehlern.

## ER-Diagramm

Spalten stehen eingerückt unter der Tabelle, `PK` und `FK` am Ende der Zeile. Der Krähenfuß zeigt auf die „viele“-Seite, der Querstrich auf die „eins“-Seite. Eine Linie setzt an der Zeile des Fremdschlüssels an, der nach der anderen Tabelle heißt (`kunde_id` gehört zu `Kunde`), und dort am Primärschlüssel.

<erd>
  Kunde:
    id: uuid PK
    email: text
  Bestellung:
    id: uuid PK
    kunde_id: uuid FK
  Position:
    bestellung_id: uuid FK
    menge: int
  Kunde --< Bestellung: gibt auf
  Bestellung --< Position [schwach]: enthält
</erd>

| Pfeil | Bedeutung |
|---|---|
| `A -- B` | eins zu eins |
| `A --< B` | eins zu viele |
| `A >--< B` | viele zu viele |
| `A ..< B` | eins zu viele, optional |

Arten: `[schwach]` (hängt von einer anderen Tabelle ab), `[view]`, `[extern]`.

## Context Map

Bounded Contexts aus Domain-Driven Design. Der Pfeil zeigt von Upstream zu Downstream, das Muster steht in der Beschriftung.

<context-map>
  Bestellung [kern]: Warenkorb, Kasse, Status
  Versand [unterstuetzend]
  Katalog [generisch]
  Zahlung [extern]
  Bestellung -> Versand: OHS / ACL
  Katalog -> Bestellung: PL
  Zahlung -> Bestellung: CF
</context-map>

`<->` Partnerschaft, `--` Shared Kernel, `..` getrennte Wege. Arten: `[kern]`, `[unterstuetzend]`, `[generisch]`, `[extern]`, `[legacy]`.

## Zustandsautomat

Ein Übergang hat die Form `Von -> Nach: Ereignis [Bedingung] / Aktion`, jeder Teil ist freiwillig. Im Bild steht das Ereignis in mittlerer Stärke, die Bedingung gedämpft in Monospace und die Aktion kursiv.
`[start]` und `[ende]` zeichnen Start- und Endpunkt, Unterzustände schreibst du als Gruppe.

<states>
  Start [start] -> Neu
  Neu -> Bezahlt: Zahlung da / Lager informieren
  Neu --> Storniert: nach 14 Tagen
  Bezahlt -> Versendet: [verpackt] / Mail an Kunde
  Versendet -> Klärung [fehler]: Adresse falsch
  Versendet -> Zugestellt
  Klärung -> Klärung: Rückfrage
  Klärung --> Storniert: nicht erreichbar
  Zugestellt -> Ende [ende]
  Storniert -> Ende
</states>

Arten: `[start]`, `[ende]`, `[fehler]`, `[warten]`. `-->` steht für automatische oder zeitgesteuerte Übergänge.

## Git-Graph

Branches, Commits und Merges in der Reihenfolge, in der sie passiert sind: um eine Branching-Strategie, ein Release oder einen Hotfix zu erklären.

<git-graph>
  main: Erste Version [v1.0]
  main -> develop
  develop: Suche ergänzt
  develop -> feature/login
  feature/login: Login-Formular
  main -> hotfix
  hotfix: Checkout repariert
  hotfix -> main [v1.0.1]
  hotfix -> develop
  feature/login -> develop
  develop -> main: Release [v1.1]
</git-graph>

| Zeile | Bedeutung |
|---|---|
| `main: Suche ergänzt` | Commit auf dem Branch `main`; ohne Text erscheint nur der Punkt |
| `main -> develop` | neuer Branch, wenn es `develop` noch nicht gibt |
| `develop -> main: Release` | Merge, wenn es `main` schon gibt; der Text ist optional |
| `main --> develop: Login repariert` | Cherry-Pick: übernimmt den Commit `Login repariert` von `main`; ohne Text den letzten |
| `develop -> main [v1.1]` | Tag, am Ende jedes Commits, Merges oder Cherry-Picks |

Vom zuerst genannten Branch geht alles aus. Der Graph läuft nach rechts, solange er in die Seite passt, sonst nach unten mit den Texten daneben. `direction="lr"` oder `direction="tb"` legt es fest. `dyadox check` meldet Branches, die es noch nicht gibt, und Merges, bei denen es nichts zu mergen gibt.

## Swimlane

Ein Ablauf über mehrere Beteiligte: Jede Gruppe auf oberster Ebene wird zu einer Bahn, etwa für eine Rolle, ein Team oder ein System. Schreib die Schritte eingerückt unter ihre Bahn und die Verbindungen darunter auf oberster Ebene. Welche Bahn ein Schritt hat, bestimmt die Zeile, in der er steht, nicht die Verbindung.

<swimlane>
  Mitarbeiterin:
    Urlaub beantragt [start]
    Abgelehnt [ende]
    Urlaub eingetragen [ende]
  Teamleitung:
    Vertretung geklärt [frage]
    Freigeben
  Personal:
    Resturlaub buchen [system]
  Urlaub beantragt -> Vertretung geklärt
  Vertretung geklärt -> Abgelehnt: nein
  Vertretung geklärt -> Freigeben: ja
  Freigeben --> Resturlaub buchen
  Freigeben --> Urlaub eingetragen
</swimlane>

Arten: `[start]`, `[ende]`, `[frage]`, `[system]`. `-->` steht für eine Übergabe oder Nachricht an eine andere Bahn. In der Vorschau ziehst du einen Schritt in eine andere Bahn, dann wandert seine Zeile im Text mit. Die Lage innerhalb der Bahn ergibt sich aus dem Ablauf, festhalten lässt sie sich nicht. Mit `<swimlane direction="tb">` stehen die Bahnen nebeneinander und der Ablauf geht nach unten.

## Impact Map

Warum bauen wir etwas? Von links nach rechts: Ziel, wessen Verhalten sich ändern soll, welche Wirkung, und welche Lieferung das bewirkt. Gestrichelt ist eine Annahme, die noch zu prüfen ist.

<impact-map>
  Warenkorbabbrüche -15 % [ziel]
  Warenkorbabbrüche -15 % -> Kundin [akteur]
  Warenkorbabbrüche -15 % -> Service-Team [akteur]
  Kundin -> kennt Versandkosten früh [wirkung]
  Kundin -> bezahlt ohne Umwege [wirkung]
  Service-Team -> beantwortet Fragen sofort [wirkung]
  kennt Versandkosten früh -> Versandrechner am Artikel [lieferung]
  kennt Versandkosten früh --> Hinweis auf Gratisversand [lieferung]
  bezahlt ohne Umwege -> Express-Checkout [lieferung]
  beantwortet Fragen sofort -> Chat im Warenkorb [lieferung]
</impact-map>

Arten: `[ziel]`, `[akteur]`, `[wirkung]`, `[lieferung]`.

## Mindmap

Die Mitte ist das erste Element ohne eingehende Verbindung, `A -- B` hängt B als Ast an A. Die Hauptäste verteilen sich rechts und links der Mitte, jeder in einer eigenen Farbe; ihre Zweige stehen als unterstrichener Text daneben.

<mindmap>
  Kundenportal [mitte]
  Kundenportal -- Bestellungen [ast]
  Kundenportal -- Rücksendung [ast]
  Kundenportal -- Konto [ast]
  Bestellungen -- Status verfolgen
  Bestellungen -- Rechnung laden
  Rücksendung -- Label drucken
  Rücksendung -- Foto hochladen
  Rücksendung -- Abholung? [offen]
  Konto -- Adressen
  Konto -- Newsletter
</mindmap>

Arten: `[mitte]`, `[ast]`, `[offen]`. `..` verbindet zwei Gedanken lose quer.

## Baum

Eine Gliederung ohne Pfeile: Jede Zeile ist ein Element, eine eingerückte Zeile hängt unter der Zeile darüber. Der Baum wächst von links nach rechts, mit `direction="tb"` von oben nach unten.

<tree>
  Handbuch
    Einstieg
      Installation
      Erste Seite
    Schreiben
      Seiten
      Diagramme
    Teilen
      Export
      Review
</tree>

Kommt ein Name zweimal vor, ist es dasselbe Element. Dann bekommt jedes Vorkommen eine Kennung, siehe [Gleicher Name, zwei Elemente](#gleicher-name-zwei-elemente).

## Dateibaum

Ordner und Dateien wie im Terminal, aber mit Linien und Symbolen statt Strichen im Codeblock. Eine Zeile mit eingerückten Zeilen darunter ist ein Ordner, ein leerer Ordner bekommt `[ordner]`. Hinter einem Doppelpunkt steht eine Notiz.

<file-tree>
  storefront/
    src/
      api/
        orders.ts
        returns.ts
      main.ts
    docs/: die Doku
      README.md
    tests/ [ordner]
    package.json
</file-tree>

Die Anordnung heißt `layout="list"` und passt auch zu anderen Bäumen, etwa `<org-chart layout="list">`.

## Organigramm

Die Spitze ist das erste Element ohne eingehende Verbindung. `A -- B` heißt: B berichtet an A. `Name: Text` schreibt die Person unter die Stelle.

<org-chart>
  Geschäftsführung [leitung]: Maria Berg
  Geschäftsführung -- Assistenz [stab]
  Geschäftsführung -- Vertrieb [leitung]
  Geschäftsführung -- Technik [leitung]
  Vertrieb: Jonas Weber
  Technik: Lea Krüger
  Vertrieb -- Innendienst
  Vertrieb -- Key Account
  Technik -- Team Shop
  Technik -- Team Logistik
  Technik -- Data Engineer [vakant]
  Team Shop .. Key Account
</org-chart>

Arten: `[leitung]`, `[stab]`, `[vakant]`, `[extern]`. Eine Stabsstelle steht neben der Linie unter ihrer Leitung, nicht in der Reihe darunter. Hat eine Stelle mehr als fünf Unterstellte ohne eigene Unterstellte, stehen diese paarweise untereinander. `..` zeigt eine fachliche Zuordnung quer zur Linie, gestrichelt und um die Kästchen herum.

Wie weit das Organigramm hinunterreicht, entscheidet man selbst. Die folgenden drei Wege zeigen jeweils die Mitglieder der Teams.

### Jede Person als eigenes Kästchen

Jede Person hängt als eigenes Element an ihrem Team. Die Rollen `[tl]` (Teamlead), `[po]` (Product Owner), `[fe]` (Frontend) und `[be]` (Backend) stehen als Kürzel über dem Namen, mehrere mit Komma wie `[tl, be]`. Teamlead und Product Owner sind zusätzlich farbig hervorgehoben. Viele Personen nebeneinander werden schnell zu breit, deshalb ordnet `direction="lr"` sie untereinander an.

<org-chart direction="lr">
  Technik [leitung]: Lea Krüger
  Technik -- Team Shop
  Technik -- Team Logistik
  Team Shop -- Anna Schmidt [tl, be]
  Team Shop -- Tom Meyer [po]
  Team Shop -- Ali Yilmaz [fe]
  Team Shop -- Sara Klein [be]
  Team Logistik -- Ben Wolf [tl]
  Team Logistik -- Eva Roth [be]
  Team Logistik -- Frontend-Stelle [vakant]
</org-chart>

Gut, wenn einzelne Personen eigene Linien brauchen, etwa eine fachliche Zuordnung mit `..` in ein anderes Team.

### Team als Kästchen, Mitglieder als Liste

Das Team bleibt das letzte Kästchen, die Mitglieder stehen als Liste darin. `<part for="Team Shop">` füllt das Kästchen mit gewöhnlichem Markdown, der Name muss genau dem Team in der Kurzschreibweise entsprechen.

<org-chart>
  Technik [leitung]: Lea Krüger
  Technik -- Team Shop
  Technik -- Team Logistik

  <part for="Team Shop">
  - **Anna Schmidt** · TL
  - **Tom Meyer** · PO
  - Ali Yilmaz · FE
  - Sara Klein · BE
  </part>

  <part for="Team Logistik">
  - **Ben Wolf** · TL
  - Eva Roth · BE
  - *offen* · FE
  </part>
</org-chart>

Das Organigramm bleibt so kompakt, auch bei großen Teams. Hervorgehoben wird mit den Mitteln von Markdown, hier fett für Teamlead und Product Owner.

### Mitglieder als Liste mit Rollen-Kürzeln

Statt Markdown darf im `<part>` auch HTML stehen. Das Organigramm bringt dafür die Klasse `rolle` mit: `<span class="rolle">FE</span>` setzt ein Kürzel rechts in die Zeile, `rolle tl` und `rolle po` sind farbig.

<org-chart>
  Technik [leitung]: Lea Krüger
  Technik -- Team Shop
  Technik -- Team Logistik

  <part for="Team Shop">
  <ul>
    <li>Anna Schmidt <span class="rolle tl">TL</span></li>
    <li>Tom Meyer <span class="rolle po">PO</span></li>
    <li>Ali Yilmaz <span class="rolle">FE</span></li>
    <li>Sara Klein <span class="rolle">BE</span></li>
  </ul>
  </part>

  <part for="Team Logistik">
  <ul>
    <li>Ben Wolf <span class="rolle tl">TL</span></li>
    <li>Eva Roth <span class="rolle">BE</span></li>
    <li><em>offen</em> <span class="rolle">FE</span></li>
  </ul>
  </part>
</org-chart>

Weitere Rollen wie QA oder UX ergänzt man in `components/organisation/org-chart.plugin.yaml`: als Art unter `tags:` mit einem `badge:` für die Kästchen, als CSS-Regel wie `.rolle.qa { … }` unter `css:` für die Liste. Siehe [Anpassen](../Anpassen.md).

## Anordnung

Jedes Diagramm mit Kästen und Pfeilen kennt das Attribut `layout`: `layered` (Schichten, Standard), `tree` (kompakter Baum), `radial` (Äste rechts und links der Mitte, wie bei der Mindmap) und `list` (eingerückte Liste, wie beim Dateibaum). Zum Beispiel `<flow layout="tree">`. Ein Diagrammtyp legt seinen Standard mit `layout:` in der Beschreibung fest.

## Legende

Nutzt ein Diagramm zwei oder mehr Pfeilarten oder drei oder mehr Arten von Elementen, steht darunter eine kleine Legende. Sie zeigt jede Pfeilart und Art so, wie sie im Diagramm gezeichnet ist, mit ihrem Namen aus dem Diagrammtyp. Arten, die ihren Namen schon im Kasten tragen (wie „Person“ im C4-Kontext), erscheinen nicht, die Mindmap hat keine Legende. `<flow legend="nein">` lässt sie weg.

## Nach Tags filtern

Tags, die keine Art des Diagrammtyps sind, kannst du frei vergeben, etwa `Shop [personenbezogen]`. Kommt mindestens ein solcher Tag vor, stehen über dem Diagramm beim Lesen Chips mit diesen Tags. Ein Klick auf einen Chip hebt die Elemente mit dem Tag und die Verbindungen zwischen ihnen hervor und dämpft den Rest, ein zweiter Klick zeigt wieder alles. So liest du ein großes Diagramm auf eine Frage hin, zum Beispiel „Was berührt personenbezogene Daten?“.

## Varianten: Ist und Soll

Zeigen zwei Diagramme fast dasselbe, etwa den Ist- und den Soll-Zustand oder den Normal- und den Fehlerfall, schreibst du sie als Varianten eines Diagramms. Alles vor der ersten Zeile `variante: Name` ist die Basis, jede Variante nennt nur ihre Unterschiede: neue Zeilen kommen hinzu, `- Name` nimmt ein Element mit seinen Verbindungen weg, `- A -> B` eine Verbindung. Steht `variante: Ist` ganz oben, heißt die Basis „Ist“. Über dem Diagramm wechselst du mit Knöpfen zwischen den Varianten, auch im Vollbild und in der gebauten Seite.

<flow>
  variante: Ist
  Kunde [start] -> Shop: bestellt
  Shop -> Lager: Mail
  Lager -> Versand
  variante: Soll
  - Shop -> Lager
  Shop -> Hub: Ereignis
  Hub -> Lager
</flow>

## Aussehen

Das Attribut `look` gibt dem ganzen Diagramm eins von drei festen Aussehen: `klar` ist der Standard. `einfarbig` macht alle Flächen neutral und Linien und Schrift so dunkel wie den Text, gut für den Druck. Arten bleiben an Fläche, Linienart und Form unterscheidbar. `skizze` lässt Linien und Ränder zittern wie von Hand gezeichnet: Das Diagramm ist ein Entwurf, Rückmeldung ist erwünscht.

<flow look="skizze">
  Idee [start] -> Entwurf
  Entwurf [frage] -> Umsetzung: passt
  Entwurf --> Idee: noch nicht
</flow>

## Verlinkte Elemente

Schreib den Namen eines Elements oder einer Gruppe als Markdown-Link, dann führt ein Klick auf den Namen zu der Seite oder Darstellung mit den Details. So kommst du vom Container-Diagramm zum Aufbau eines Dienstes oder zu seinem Ablauf. Pfeile nennen das Element weiter nur beim Namen:

<c4-container>
  Kundin [person]
  [Bestell-API](Sequenz.md): .NET · Bestellungen
  Bestell-DB [db]: PostgreSQL
  Kundin -> Bestell-API: bestellt
  Bestell-API -> Bestell-DB: SQL
</c4-container>

Der Link zählt wie jeder andere: `dyadox check` meldet ihn, wenn das Ziel fehlt, und verschiebst du die Zielseite, wird er angepasst. Er darf auf einen Abschnitt zeigen (`[Bestell-API](Bestellung.md#annahme)`) oder auf Code im Repo, mit Zeilen wie bei GitHub und GitLab (`[Bestell-API](../src/OrderApi.cs#L40-L72)`). Fährst du mit der Maus über den Namen, siehst du den Titel der Zielseite und des Abschnitts. Im PDF bekommt ein verlinktes Element eine kleine Nummer, und unter dem Diagramm steht mit dieser Nummer das Ziel.

## Teams

Das zuständige Team eines Elements schreibst du als Tag mit `@`. Es steht dann als letzte Zeile im Kasten. Eine eigene Zeile `[@Team](Seite.md)` nennt einmal für das ganze Diagramm die Seite des Teams, dann führt jede Nennung des Teams dorthin. Ohne diese Zeile ist das Team nur Text.

<c4-container>
  Shop [@Shop]:
    Web-Shop [web]
    Bestell-API
    Bestell-DB [db, @Daten]: PostgreSQL
    Web-Shop -> Bestell-API: REST
    Bestell-API -> Bestell-DB: SQL
  Lagerdienst [@Lager]: .NET
  Bestell-API --> Lagerdienst: Bestellung
  [@Shop](../Seiten.md)
</c4-container>

An einer Gruppe gilt das Team für alles darin, du musst es also nicht an jedem Element wiederholen. Es steht einmal neben dem Titel der Gruppe. Ein Element, das selbst ein Team nennt, wie hier `Bestell-DB`, gehört nur zu diesem. Mehrere Teams trennst du mit Komma: `[@Shop, @Daten]`.

Die Teams stehen auch als Chips über dem Diagramm: Ein Klick auf `@Shop` zeigt, was dem Team gehört, auch das, was sein Team von der Gruppe hat. Im Graph-Editor stellst du Team, Seite des Teams und Doku eines Elements rechts im Panel ein.

## Ein Element in mehreren Diagrammen

Gleicher Name heißt gleiches Element, auch über Diagramme und Seiten hinweg. Beschreib ein Element einmal, etwa im Container-Diagramm, und nenne es in den anderen Diagrammen nur beim Namen. Die Art wie `[db]` schreibst du mit, sie bestimmt das Aussehen.

`dyadox check` warnt, wenn

- ein Name anderswo fast gleich geschrieben ist, etwa `Bestell API` oder `bestell-api` statt `Bestell-API`,
- ein Element im selben Diagrammtyp eine andere Art hat,
- ein Element im selben Diagrammtyp anders beschrieben ist,
- ein Element anderswo zu einem anderen Team gehört, egal in welchem Diagrammtyp.

Maßgeblich ist das erste Vorkommen, nach Pfad und Zeile. Verschiedene Diagrammtypen dürfen ein Element verschieden beschreiben: der Kontext den Zweck, das Deployment die Instanzen. Zum Umbenennen in allen Diagrammen nimm Suchen und Ersetzen in allen Seiten (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd>). Schreibweisen, die die Suche nicht erwischt, meldet danach `dyadox check`.

## Gleicher Name, zwei Elemente

Gleicher Name heißt sonst gleiches Element. Brauchst du einen Namen zweimal, gib ihm eine Kennung:

<flow>
  p1 = Prüfung [frage]
  p2 = Prüfung [frage]
  Eingang [start] -> $p1: erste Runde
  $p1 -> $p2: zweite Runde
  $p2 -> Fertig [ende]
</flow>

<card title="Probier's aus" tone="erfolg">
Klick unten im Ablauf-Diagramm auf <b>&lt;/&gt; Quelltext</b> und füg die Zeile <code>Versand -> Retoure: kommt zurück</code> hinzu. Die Vorschau daneben aktualisiert sich beim Tippen.
</card>
