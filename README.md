# MyTimeline (web version)

MyTimeline runs entirely in your browser. When you open your Google Timeline export, photos or a `.mtl` save, they are read on your own computer and stored only in this browser's local storage. Nothing is uploaded.

The page enforces this itself. It has a Content-Security-Policy that blocks the browser from sending data anywhere except Google Maps (map tiles and place names). This site's owner can't receive your data either.

What Google sees, same as with any Google map: the map areas you view, and the Google place IDs that are looked up to show names for your most-visited places.
