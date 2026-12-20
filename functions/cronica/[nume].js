export async function onRequest(context) {
  const nume = decodeURIComponent(context.params.nume);
  const api = await fetch("https://artorias-kingdom.onrender.com/api/cronica");
  const data = await api.json();
  const m = (data.membri || []).find(x => x.nume === nume);
  const page = await context.env.ASSETS.fetch(new URL("/cronica-membru/", context.request.url));
  let html = await page.text();
  if (m) {
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${m.nume} — Cronica lui Saber</title>`)
      .replace(/content="Membru — Cronica lui Saber"/g, `content="${m.nume} — Cronica lui Saber"`)
      .replace(/content="[^"]*zile active[^"]*"/g, `content="${m.personalitate} · ${m.zileActive} zile active · ${m.smaralde} smaralde"`)
      .replace(/property="og:image" content="[^"]*"/, `property="og:image" content="${m.avatar}"`);
  }
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
