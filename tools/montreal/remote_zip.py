"""Read single members of a zip (also of a zip stored inside a zip) over HTTP range requests, so that the photo textures of
the city's 3D archives, which are most of their size, never have to be downloaded."""
import io, urllib.request, time

UA = {"User-Agent": "open-data-fetch/1.0"}

class Remote(io.RawIOBase):
    """A file on a web server, from `start` on, `size` bytes long, read through a small cache of large blocks."""
    def __init__(self, url, start=0, size=None, block=4 << 20):
        self.url, self.start, self.block, self.pos, self.cache, self.got = url, start, block, 0, {}, 0
        if size is None:
            with urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Range": "bytes=0-0"}), timeout=60) as r:
                size = int(r.headers["Content-Range"].split("/")[1])
        self.size = size
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = {0: off, 1: self.pos + off, 2: self.size + off}[whence]; return self.pos
    def _get(self, k):
        if k not in self.cache:
            a = k * self.block; b = min(a + self.block, self.size) - 1
            for attempt in range(5):
                try:
                    req = urllib.request.Request(self.url, headers={**UA, "Range": f"bytes={self.start + a}-{self.start + b}"})
                    with urllib.request.urlopen(req, timeout=90) as r: data = r.read()
                    if len(data) != b - a + 1: raise OSError("short read")
                    break
                except OSError:
                    if attempt == 4: raise
                    time.sleep(1.5 * (attempt + 1))
            if len(self.cache) > 8: self.cache.pop(next(iter(self.cache)))
            self.cache[k] = data; self.got += len(data)
        return self.cache[k]
    def readinto(self, buf):
        if self.pos >= self.size: return 0
        k, o = divmod(self.pos, self.block); d = self._get(k)[o:o + len(buf)]
        buf[:len(d)] = d; self.pos += len(d); return len(d)
