# Assets

Icons are defined as inline SVG `<symbol>` elements in `index.html` so the
application stays dependency-free and works offline. `favicon.svg` is the only
standalone asset. Attachments uploaded by users are never written into this
folder; they are stored in IndexedDB (or a small LocalStorage fallback) inside
the browser.
