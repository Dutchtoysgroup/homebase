// Alleen voor een bestand dat weg is na een uitrol. De gewone tekst 'Not Found'
// van Next is geen Brotli. Een lege 404 blijft leesbaar voor de chunk-herstelcode.
export function GET() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}
