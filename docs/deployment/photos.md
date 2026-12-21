# Photos

Photos of properties and repairs are kept in a private S3 bucket ([`infra/photos.tf`](../../infra/photos.tf)). Nothing in it is public. What people can do with photos: [properties](../api/properties.md#photos) and [repairs](../api/repairs.md#photos).

## How a photo gets there

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant S as Photo bucket
  B->>B: make it smaller (1600 px), leave out hidden data such as GPS
  B->>A: POST …/photos/uploads
  A-->>B: permission for ONE photo: 5 minutes, JPEG, at most 2 MB
  B->>S: the photo, into incoming/
  B->>A: POST …/photos { uploadId }
  A->>S: is it there? then move it to photos/
  A-->>B: the photo, with a link
```

The photo never passes through the API, which keeps uploads fast and Lambda cheap. S3 itself refuses anything larger than 2 MB or not a JPEG, because the permission says so.

## Showing a photo

Every answer with photos has a link per photo that the API signed. It works for at least an hour, and stays the same within one hour, so browsers keep the photo instead of loading it again. Whoever has no access to the property or repair never gets a link.

The page's security rules (`cloudfront.tf`) allow images and uploads from this bucket only.

## Deleted photos

S3 keeps a deleted photo for 30 days as an old version. To bring one back, open the bucket in the S3 console, turn on **Show versions**, and delete the **delete marker** of that photo. The app does not know about it any more, so ask for help with the database too.

Uploads that the API never accepted are deleted after a day.

Photos are not in the [nightly backups](backups.md), which copy the database. They are protected by the old versions above, and S3 keeps several copies of every file.

## Costs

About 300 KB per photo: 1,000 photos are 0.3 GB, about US$0.01 a month. Loading photos is free up to 100 GB a month.
