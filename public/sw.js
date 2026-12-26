const shell = [
  "/",
  "/style.css",
  "/field.svg",
  "/app.js",
  "/icon.svg",
  "/manifest.webmanifest",
];
const version = "krik-mern-1";
self.oninstall = (e) =>
  e.waitUntil(caches.open(version).then((c) => c.addAll(shell)));
self.onfetch = (e) => {
  const url = new URL(e.request.url);
  if (url.origin === location.origin && shell.includes(url.pathname))
    e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)));
};
