# AUREVA approved three-tier pricing

Approval: December 8, 2026. Production only; no sales activation or inventory mutation in this change.

| Release | Admission | Drink package | Late checkout | Full bundle |
| --- | ---: | ---: | ---: | ---: |
| First Light Release | $55 | $75 | $25 | $155 |
| Full Radiance | $65 | $75 | $25 | $165 |
| Zenith | $75 | $75 | $25 | $175 |

First Light ends January 10 at 00:00 HST, Full Radiance ends January 17 at 00:00 HST. All times Pacific/Honolulu. Zenith is subject to availability. The event starts January 23 at 7 PM HST; late departure remains 10 AM January 24. Existing purchase-time records are not repriced.

Production Functions environment variables (prefix WILDONES_AUREVA_2026_):
- TICKET_PHASE1_NAME = FIRST LIGHT RELEASE
- TICKET_PHASE1_PRICE_CENTS = 5500
- TICKET_PHASE1_ENDS_AT = 2027-01-10T00:00:00-10:00
- TICKET_PHASE2_NAME = FULL RADIANCE
- TICKET_PHASE2_PRICE_CENTS = 6500
- TICKET_PHASE2_ENDS_AT = 2027-01-17T00:00:00-10:00
- TICKET_PHASE3_NAME = ZENITH
- TICKET_PHASE3_PRICE_CENTS = 7500

The existing add-ons are already $75 / six credits and $25 / 10 AM. Leave their environment values unchanged. All three configured admission phases must match the source validator. Incomplete or stale values block checkout, including commissioning. Do not deploy a public sales-open release until the production pricing API, authorized $155 live rehearsal, inventory, email and remaining launch gates are verified.

Existing exported promotional imagery may contain the obsolete $70 tier. Do not distribute those files before separately updating and visually reviewing their source masters. This PR revises website price cards and campaign copy, not original artwork.
