# Notifications API

Everyone has a list of what happened in their homes and properties, with an unread count. Most events also send an email.

Notifications belong to the **person**, not to a role, so these endpoints need `Authorization: Bearer <accessToken>` but no `X-Membership-Id`. One list covers every organization the person belongs to; after leaving one, its notifications are no longer shown.

| Endpoint | Result |
| --- | --- |
| `GET /me/notifications?limit=&before=` | newest first, `limit` 1 to 100 (default 30) |
| `POST /me/notifications/:id/read` | **204**; **404** if it is not yours |
| `POST /me/notifications/read-all` | **204** |
| `GET /me/notifications/settings` | which emails are on |
| `PATCH /me/notifications/settings` | changes the topics you send |

### `GET /me/notifications`

```json
{
  "unread": 1,
  "notifications": [
    {
      "id": "...",
      "organizationId": "...",
      "title": "New repair: Leaking tap (Sunrise, 101)",
      "body": "Tom Tenant reported: The kitchen tap drips all night",
      "link": { "type": "repair", "id": "..." },
      "createdAt": "...",
      "read": false
    }
  ],
  "next": null
}
```

`link` says what it is about: `payment`, `payment_account`, `repair`, `move_out` or `calendar_note`. `organizationId` is `null` for a person's own [calendar reminders](calendar.md), which stay when they leave an organization. Opening it goes through the normal endpoints, so roles and scope are checked again. For older notifications, send `next` as `before`; `null` means there are no more.

## Who hears about what

| Event | Who | Email can be turned off with |
| --- | --- | --- |
| Receipt, payment rejected or reversed | the tenant | never |
| Moving out: date set, accepted or cancelled, moved out, deposit breakdown, refund, refund destination changed | the tenant | never |
| Payment account changed | landlords of the property, all property managers | never |
| Rent or another payment received | caretakers, landlords, property managers | `rent_paid` |
| [Payment to confirm](payments.md), with a daily reminder | caretakers and landlords; managers after 3 days | `payments_to_confirm` |
| [Repair](repairs.md#emails) reported, commented, approved, closed; cost to approve | the tenant and staff; costs only landlords and managers | `repairs` |
| [Moving out](move-outs.md): notice, withdrawn, moved out, deposit settled | landlords and managers; notice also caretakers | `move_outs` |
| [Calendar reminder](calendar.md) | only the person who wrote the note | `calendar` |

Whoever caused a repair event, recorded a payment or settled a deposit is not told about it. After a tenancy is closed, its tenant hears nothing more about repairs there.

Login codes, password messages and invitations are emails only, and cannot be turned off.

## Email settings

```json
{ "rent_paid": false }
```

**200** `{ "emails": { "rent_paid": false, "payments_to_confirm": true, "repairs": true, "move_outs": true, "calendar": true } }`

All topics start on. Turning one off stops the email only; the notification still appears in the app. Unknown topics answer **400**.

In the code, an email can only be turned off if [`notify`](../../apps/api/src/modules/notifications/notify.ts) is given an `emailTopic`. Leaving it out means "always send", so a forgotten setting can never silence a receipt.

If saving a notification or sending an email fails, it is logged and the action itself still succeeds.
