# Staff API

The caretakers, landlords and property managers who already joined. New people are [invited](invitations.md). All endpoints need `Authorization: Bearer <accessToken>`, act under a membership (`X-Membership-Id`, see [auth](auth.md#choosing-a-membership-x-membership-id)) and require `membership:manage`, which only property managers have. Anything out of reach answers **404**, and so do tenants: their membership ends by [moving out](move-outs.md).

| Endpoint | Result |
| --- | --- |
| `GET /staff` | everyone with active access, by name |
| `PUT /staff/:membershipId/properties` | replaces the properties of a caretaker or landlord |
| `DELETE /staff/:membershipId` | ends someone's access, **204** |

### `GET /staff`

```json
{
  "staff": [
    {
      "id": "...",
      "role": "caretaker",
      "propertyIds": ["..."],
      "since": "2027-01-05T08:00:00.000Z",
      "isYou": false,
      "user": { "name": "Carol Njeri", "email": "carol@example.com", "phone": "0712000003" }
    }
  ]
}
```

`id` is the membership, not the person: someone who is both caretaker and landlord is listed twice. `propertyIds` is empty for property managers, who reach every property.

### `PUT /staff/:membershipId/properties`

```json
{ "propertyIds": ["...", "..."] }
```

Send the whole list; properties left out are taken away. **200** with the `member`. **400** for an empty list: remove the person instead. **409** for a property manager.

### `DELETE /staff/:membershipId`

**409** for yourself. Whoever removes others stays, so an organization always has a manager, even when two managers remove each other at the same moment.

## What happens

- Changes work **at once**. The access token only says who someone is; what they may reach is looked up at every request.
- The person gets an email.
- Removing ends the membership but keeps the record, with who ended it and when. Receipts and repairs keep the name of whoever handled them.
- Open staff invitations for that person are cancelled, so an old one is not a way back in. To let them return, send a new invitation.
- Their own account stays, and so does any other membership, such as a home they rent.
