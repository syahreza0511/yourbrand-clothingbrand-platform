export async function GET() {
  try {
    const response = await fetch("https://api.frankfurter.dev/v2/rate/USD/IDR", {
      next: { revalidate: 3600 }, signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error("Rate provider unavailable");
    const { base, quote, rate, date } = await response.json();
    if (base !== "USD" || quote !== "IDR" || !Number.isFinite(rate) || rate <= 0 ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new Error("Invalid exchange rate");
    }
    return Response.json({ rate, date });
  } catch {
    return Response.json({ error: "EXCHANGE_RATE_UNAVAILABLE" }, { status: 503 });
  }
}
