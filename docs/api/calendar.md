# Calendar API

A private calendar with notes and reminders. Needs `Authorization: Bearer <accessToken>` and a membership with `calendar:manage`: everyone except former tenants.

**A note belongs to a person, not to an organization.** It is always found by the signed-in person's own id. No role can widen that, and someone else's note answers **404**. Someone with two memberships sees the same notes in both.

Private means that nobody else can open a note through MyRentFlow. Notes are not end-to-end encrypted: the API can read them, because it has to send the reminders.

| Endpoint | Result |
| --- | --- |
| `GET /me/calendar?from=2027-01-01&to=2027-01-31` | notes on these days, at most 100 days at a time |
| `POST /me/calendar` | **201** with the note |
| `GET /me/calendar/:id` | one note |
| `PUT /me/calendar/:id` | replaces the note; a field left out becomes empty |
| `DELETE /me/calendar/:id` | **204**; its reminder under Notifications goes too |

```json
{
  "title": "Call the plumber",
  "body": "Ask when the kitchen tap will be repaired.",
  "day": "2027-01-31",
  "remindAt": "2027-01-30T05:00:00Z"
}
```

`title` (at most 120 characters) and `day` are required. The answer is `{ "note": { "id", "title", "body", "day", "remindAt", "reminded" } }`.

## Days and moments

`day` is text, not a moment: 31 January is 31 January wherever the reader is. `remindAt` is an exact moment, so the app works it out from the reader's own clock ("the day before, at 08:00") and sends it with its time zone.

## Reminders

Once a minute the API looks for reminders whose time has come and sends each one once, under [Notifications](notifications.md) and by email. The email can be turned off with the `calendar` topic.

- If the API was not running at that time, the reminder is sent when it is back.
- A new time in the past answers **400**. Changing only the text of a note does not send its reminder again; a new time does.
- Someone who has no membership with a calendar any more gets no reminders. Their notes stay, and are there again when they join a new home.
