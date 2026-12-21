# Properties API

Organizations, properties and units. All endpoints need `Authorization: Bearer <accessToken>`; property endpoints also act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)).

Money amounts are **whole numbers** in the organization's currency (KES 12000 is `12000`).

## Organizations

### `POST /organizations`

Any signed-in user can create an organization (a landlord business or a management company). **The creator becomes its owner**, with property manager powers.

```json
{ "name": "Acme Homes", "country": "KE", "currency": "KES" }
```

`country` and `currency` default to `KE` and `KES`.

**201**

```json
{
  "organization": { "id": "...", "name": "Acme Homes", "country": "KE", "currency": "KES" },
  "membership": { "id": "...", "role": "property_manager" }
}
```

## Properties

| Endpoint | Permission | Who |
| --- | --- | --- |
| `POST /properties` | `property:manage` | owners, property managers |
| `GET /properties` | `property:read` | caretakers and landlords see their assigned properties; managers see all |
| `GET /properties/:id` | `property:read` | as above; others get **404** |
| `PATCH /properties/:id` | `property:manage` | owners, property managers |

### `POST /properties`

Creates the property **and all of its units** in one step.

```json
{
  "name": "Sunrise Apartments",
  "location": { "address": "Ngong Road", "city": "Nairobi" },
  "building": { "floors": 7, "unitsPerFloor": 6 },
  "numbering": { "template": "{floor}{unit:02}" },
  "defaults": { "rentAmount": 10000, "depositAmount": 10000, "serviceCharge": 500 },
  "rentDueDay": 5,
  "noticeDays": 30,
  "utilities": { "waterRate": 150, "electricityRate": 25.5, "garbageFee": 300 }
}
```

**201** `{ "property": { ... }, "unitCount": 42 }`

`utilities` is optional; see [meter prices](meters.md#prices). `noticeDays` (0 to 180, default 30) is the notice a tenant gives before [moving out](move-outs.md).

#### Door numbering

`numbering` is optional. Units are numbered from a template:

| Template | `floorLabels` | Result |
| --- | --- | --- |
| `{floor}{unit:02}` (default) | | 101, 102 … 706 |
| `{floor}-{unit:02}` | `["G", "1", "2"]` | G-01, G-02 … 2-06 |
| `Block A {floor}{unit}` | | Block A 11, Block A 12 … |

`{floor}` is the floor label (or number from 1), `{unit}` the position on the floor, `{unit:02}` pads it to two digits. A template that would produce duplicate numbers is rejected with **400**. Every door number can be renamed later.

### `PATCH /properties/:id`

Any of `name`, `location`, `rentDueDay`, `noticeDays`, `defaults`, `utilities` (each amount inside them optional):

```json
{ "defaults": { "rentAmount": 11000 } }
```

Changing a default re-prices every unit that has no amount of its own.

## Units

| Endpoint | Permission |
| --- | --- |
| `GET /properties/:id/units` | `property:read` |
| `POST /properties/:id/units` | `property:manage` |
| `PATCH /units/:id` | `property:manage` |
| `DELETE /units/:id` | `property:manage` |

A unit in responses:

```json
{
  "id": "...",
  "propertyId": "...",
  "doorNumber": "101",
  "floor": 0,
  "position": 1,
  "status": "vacant",
  "rent": { "amount": 12000, "custom": true },
  "deposit": { "amount": 10000, "custom": false },
  "serviceCharge": { "amount": 500, "custom": false }
}
```

`custom: true` means the unit has its own amount; otherwise it follows the property default. `floor` 0 is the ground floor.

### `PATCH /units/:id`

Rename a unit or change its own amounts. Send `null` to go back to the property default.

```json
{ "doorNumber": "G-01", "rentAmount": 12000, "depositAmount": null }
```

**409** if another unit of the property already uses the door number.

### `POST /properties/:id/units`

Adds a unit that was not generated (a penthouse, a shop):

```json
{ "doorNumber": "PH-1", "floor": 7, "rentAmount": 25000 }
```

### `DELETE /units/:id`

**204** for a vacant unit; **409** if it is occupied or under notice.

## Photos

A property has up to 20 photos. Staff with `property:upload_media` add and delete them; staff and the property's current tenants see them (in `images` here, and in `GET /me/home`). Former tenants do not. How uploads work: [photos](../deployment/photos.md).

| Endpoint | Permission | Body | Answer |
| --- | --- | --- | --- |
| `POST /properties/:id/photos/uploads` | `property:upload_media` | | **201** `{ uploadId, url, fields }`: send the photo to `url` as a form with `fields`, the file last |
| `POST /properties/:id/photos` | `property:upload_media` | `{ uploadId, caption? }` | **201** `{ photo }`; **400** if the photo did not arrive; **409** when 20 are there |
| `DELETE /properties/:id/photos/:photoId` | `property:upload_media` | | **204** |

A photo looks like `{ id, url, caption, yours }`. `url` works for at least an hour; `yours` is true for the person who added it. Without a photo bucket (on your own computer) `uploads` answers **503**.
