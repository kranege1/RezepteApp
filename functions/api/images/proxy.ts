export async function onRequestGet(context: { request: Request }) {
  const reqUrl = new URL(context.request.url);
  const target = reqUrl.searchParams.get('url');

  if (!target || !/^https?:\/\//i.test(target)) {
    return new Response('Ungültige Bild-URL', { status: 400 });
  }

  try {
    const upstream = await fetch(target, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      return new Response('Bild konnte nicht geladen werden', { status: 502 });
    }

    const ct = upstream.headers.get('content-type') || 'image/jpeg';
    if (!ct.startsWith('image/')) {
      return new Response('Kein Bildinhalt', { status: 400 });
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > 10 * 1024 * 1024) {
      return new Response('Bild zu groß (> 10 MB)', { status: 413 });
    }

    return new Response(buf, {
      headers: {
        'Content-Type': ct,
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (err) {
    return new Response((err as Error).message, { status: 500 });
  }
}
