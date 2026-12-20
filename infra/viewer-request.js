/**
 * Runs inside CloudFront for every request, before anything else. CloudFront
 * runs a small version of JavaScript: no imports, and one function "handler".
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- CloudFront calls it
function handler(event) {
  var request = event.request;

  if (request.uri.startsWith('/api/')) {
    // Tells the API who is visiting. Always written here, so a visitor who sends
    // this header to pretend to be someone else is overruled.
    request.headers['x-viewer-ip'] = { value: event.viewer.ip };
    return request;
  }

  // Pages such as /bills exist only inside the web app, not as files. Everything
  // without a file ending gets the app itself, which then shows the right page.
  var name = request.uri.split('/').pop();
  if (!name.includes('.')) request.uri = '/index.html';
  return request;
}
