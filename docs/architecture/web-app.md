# Web app

`apps/web` is a React app that runs in the browser and talks to the API. It holds no secrets and makes no access decisions: hiding a button is a convenience, and the API checks every request.

| Folder in `apps/web/src` | Contents |
| --- | --- |
| `api/` | the only code that calls the API, and the shapes of its answers |
| `session/` | who is signed in, and the chosen workspace |
| `layout/` | the frame around pages, the menu, and the profile with log out |
| `pages/` | pages for everyone; `pages/tenant/` is about one's own home, `pages/staff/` about the homes of others |
| `lib/` | small helpers without a screen of their own, such as dates, money and the layout of the 3D building |
| `components/` | buttons, fields, cards and messages |
| `index.css` | all colours, as names such as `brand` and `muted` |

## Staying signed in

The login follows [ADR-0005](adr/0005-session-tokens.md):

- The **access token** is kept in memory only, so a script injected into the page cannot find it in the browser's storage. A reload loses it.
- The **refresh token** is in a cookie that scripts cannot read. At the start, and when the access token has expired, the app trades it for a new one.

Each refresh token works once, and the API treats a second use as theft and ends the session. So requests that fail at the same time share one refresh, and a [browser lock](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) makes other tabs wait for their turn.

## Workspaces

A workspace is one membership: a role in one organization. With one, the app opens it directly; with several, the person chooses and can switch in the menu. The choice goes to the API with every request as `X-Membership-Id`. Cached data is kept per workspace and cleared on switching, so nothing from one organization shows up in another.

Someone without a membership sees their open invitations, or can create an organization.

## The tenant's pages

| Page | What it does |
| --- | --- |
| Home | the house, what is owed, and after moving out a message that the deposit is being processed |
| Bills | every bill by month, and all payments with their receipts |
| Meters | a water and an electricity card: the latest number, the price, and what each reading used and cost |
| Pay rent | a request on the phone, or the landlord's number and a form for the M-Pesa code, depending on the [payment account](../api/payment-accounts.md) |
| Payment | follows one payment; looks again every 3 seconds while the PIN is awaited, then becomes the receipt, which can be printed |
| Repairs | report, follow and discuss repairs |
| Moving out | give notice, choose where the refund goes, follow the deposit breakdown |

Everyone except former tenants also has a private [calendar](../api/calendar.md): a month with notes and reminders. `lib/calendar.ts` fills in a tenant's rent due days and moving-out day from their bills and tenancy, so they are never stored twice and cannot get out of date. On phones, tenants open it from their home page and staff from "More".

A former tenant sees the same pages read-only. The only thing they can still change is where the refund goes. Pages ask `hasPermission` from `packages/shared`, the same table the API uses, so the two cannot disagree.

## The pages of caretakers and landlords

| Page | What it does |
| --- | --- |
| Home | what is waiting for this person, filled and empty units, tenants over time |
| Payments | confirm or reject what tenants reported, see who owes, record a payment, undo a mistake |
| Repairs | the tenant's pages, plus where it is, the cost, its approval and the progress of the work |
| Tenants | search, contact details, bills, ending a tenancy |
| Meters | enter a reading, take a wrong one back, see prices and earlier readings |
| Moving out | answer early notice, deduct damage from the deposit, record the refund |
| Reports | the "Rent in" report to print, then the bills, repair costs and refunds of a month |
| Properties | every building with its units, prices and rules; property managers add and change them |
| Property | the building in 3D (landlords and property managers), its units by floor |
| Unit | who lives there and the rent for the next tenant; property managers change the door number and amounts |
| Invitations | landlords invite tenants; property managers invite staff too; cancel what is not answered yet |
| Payment accounts | property managers only: the Till or Paybill of each property, its keys and the KES 1 test |
| Staff | property managers only: who looks after which property, change that, remove someone |

Both roles use the same pages. `hasPermission` leaves out what a caretaker may not do, such as approving a cost, and the API leaves the money out of move-outs for them. On phones, everything except Home, Payments, Repairs and Notifications is behind "More".

The API answers with ids. `components/who.tsx` turns them into names; a page with many of them still asks only once, because React Query shares one request between components that need the same address. After every change, `useReload` fetches whatever is on the screen again.

A unit's rent is for its next tenant, and what a sitting tenant pays is on the tenant's page ([why](../api/invitations.md#advertised-rent-and-agreed-rent)). The pages say so wherever one of the two is changed.

## The "Rent in" report

Landlords and property managers tick what is on the paper: which properties, who paid, services subtracted, deposits, repair costs, what is still to be paid. Nothing but the amount received is on it at first, because "12,000 of 50,000" confuses people who only want to know what came in.

- The API sends everything for the chosen days once; ticking a box only changes what is shown, so it is instant. The grand total is added up in the browser, from the ticked properties.
- Printing uses the browser's own print window, which can also save a PDF. Tailwind's `print:hidden` leaves the menu, the boxes and the rest of the page off the paper.
- It counts the day the money arrived; the overview below it counts the month of the bill ([why they differ](../api/reports.md)). The page says which is which.

## The 3D building

Drawn with Three.js through React Three Fiber, from the units that the list below it shows, so there is nothing to upload ([3D house models](overview.md#3d-house-models)).

- `lib/building.ts` works out where each unit goes. With more than 4 units on a floor, half are at the back. It is plain arithmetic, so it is tested without drawing.
- `components/building-scene.tsx` draws it. Three.js is larger than the rest of the app together, so this file is only downloaded when a building is opened.
- It draws only when something changes, not 60 times a second, to spare phone batteries. Buildings above 200 units are drawn without windows and door numbers.
- Dragging sideways turns the building; dragging up and down on a phone still scrolls the page. Buttons do the same for people who cannot drag.
- A picture cannot be read by a screen reader, and some browsers have no 3D. So everything in it is also in the list of units, and colours always come with words.

## Design

Phone first: pages are made for a small screen and get wider layouts from 768 pixels, where the menu moves from the bottom to the side. The profile and log out are on every page: behind the initials at the top on phones, below the menu on computers. Text in fields is at least 16 pixels, and buttons are at least 44 pixels high.

The profile also has the [email change and account deletion](../api/account.md). People without a home or a team reach it from the start page, because their account is theirs either way.
