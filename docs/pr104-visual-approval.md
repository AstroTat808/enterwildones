# PR #104 narrow visual approval

Reviewed GitHub Actions run: 47623816987, artifact 15976713324.
Immutable reference SHA: `8ab3d6e539aff6bd548b2211d0f00c09857c22ea`.

Approved only these intended UI differences after inspecting the latest candidate screenshots:
- Passport: integrated Wallet navigation.
- Ticket access: $55 First Light admission and mandatory waiver disclosure.
- Ticket add-ons: $75 drinks, $25 late checkout and required acknowledgement.
- Master Admin overview: integrated legal and Wallet administration.
- Launch Control: $155 commissioning order, 200 capacity setting, local archive status, closed sales and optional Wallets.
- Mobile check-in: verification-mode selector and identity verification guidance.

The prior run compared 69 cases; 63 passed. Preserve those existing approved baseline files byte for byte. The six reviewed cases are re-rendered from the immutable reviewed source and its fixture implementation, not from the candidate. The artifact SHA-256 values are provenance, not claims of byte-identical rerenders. Any remaining difference must pass the unchanged screenshot comparator. All existing functional, security, payment and browser gates remain mandatory. Approval is for these screenshots only, not a production or payment launch authorization.
