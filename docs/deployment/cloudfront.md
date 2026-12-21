# One address with CloudFront

CloudFront gives MyRentFlow a free `https://….cloudfront.net` address, so it needs no domain. Described in [`infra/cloudfront.tf`](../../infra/cloudfront.tf).

| Address | Goes to | Kept by CloudFront |
| --- | --- | --- |
| `/api/*` | the Lambda function `api` | never |
| `/assets/*` | the web bucket | for a year: a changed file gets a new name |
| everything else | the web bucket, usually `index.html` | asks the bucket every time |

Because the app and the API share one address, the login cookie can be `SameSite=Strict` ([ADR-0005](../architecture/adr/0005-session-tokens.md)).

## The function inside CloudFront

[`viewer-request.js`](../../infra/viewer-request.js) runs for every request:

- **For the API**, it writes the visitor's real address into `x-viewer-ip`, which the login limits use. A visitor who sends this header is overruled.
- **For the app**, it answers addresses such as `/bills` with `index.html`, because these pages exist only inside the app.

CloudFront's own error pages are not used for this: they would also replace the API's error messages.

## Who can go around it

Nobody. The bucket only accepts this CloudFront address, and the API only accepts requests with the secret that CloudFront adds.

## Put a new version of the web app online

GitHub does this after every merge into `main` ([automatic updates](github.md)). By hand, from the repository root, after `aws login --profile myrentflow`:

```bash
npm run deploy:web
```

This builds the app and uploads it. Visitors get it the next time they load the page. The API is updated [separately](lambda.md#put-a-new-version-online). When both change, update the API first.

## Costs

1 TB of traffic, 10 million requests and 2 million function calls a month are free. A request to the app or the API counts as one of each, so the limit that matters is about 2 million requests a month. After that, another million function calls costs USD 0.10.

## Later, with a domain

Add the domain and its certificate to `cloudfront.tf`. The `cloudfront.net` address keeps working.
