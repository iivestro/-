// Retired service. No data access, account changes or medical chat operations.
Deno.serve(
  (_request: Request) =>
    new Response(JSON.stringify({ error: 'تم إيقاف خدمة طبيب الطوارئ نهائياً.' }), {
      status: 410,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': 'https://iivestro.github.io',
        Vary: 'Origin',
      },
    }),
);
