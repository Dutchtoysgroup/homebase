# Oplevering: Even afhandelen op de telefoon

Stand: 22 december 2026, versie 1.75.0. Achter de bestaande Labs-schakelaar *Mobiel met je duim*. Audit MOB-13, visie 2.7.

## Wat er is

- Knop *Even afhandelen* bovenin de Inbox en Mijn werk, alleen op een smal scherm en alleen als er iets wacht.
- Eén kaart tegelijk: eerst je Inbox (Te doen), dan werk dat te laat is, het oudste vooraan. Drie grote knoppen onderin,
  *Overslaan* bovenin, en vegen zoals in de lijsten (rechts afhandelen, links later).
- **Nieuws** (iemand noemde je, wees je iets toe): *Afhandelen* raakt alleen je melding, nooit het item.
- **Werk** (te laat, of er is alleen een herinnering): *Gedaan* vinkt het echt af. Raakt dat ook anderen of zijn er meer
  klaar-statussen, dan komt dezelfde vraag als in Mijn werk.
- *Later*: nieuws komt terug in je Inbox, je eigen to-do krijgt die dag, en bij een item krijg jij een herinnering. Op
  het bord verandert dan niets, en tot die dag staat het item niet meer in de stapel.
- Elke stap heeft Ongedaan maken; lukt opslaan niet, dan komt de kaart terug met *Opnieuw*.
- Een tik op een pushmelding op de telefoon opent precies die kaart. Is de melding al afgehandeld, dan het item zelf. Op
  een computer of tablet en zonder de schakelaar blijft pushen zoals het was.

![Nieuws](batch-9/nieuws.png)
![Werk](batch-9/werk.png)
![Afronden](batch-9/afronden.png)

## Anders dan in de visie

De visie noemde overal *Gedaan*. Bij nieuws heet de knop *Afhandelen*, net als in de Inbox: anders lijkt het of je het item
zelf afvinkt.

## Goed om te weten

- Heeft een item nieuws én is het te laat, dan staan die twee kaarten na elkaar.
- Gecontroleerd in een browser op telefoonformaat. Een echte pushmelding op een echte iPhone of Android-telefoon is niet
  getest; de link in de melding wel.
- De API en MCP konden dit al met `update_notification`, `my_tasks`, `complete_task`, `reschedule_task` en
  `set_reminder`. Op later zetten en per item afhandelen werkt daar nu ook met deze schakelaar. Geen wijziging aan de
  database.
