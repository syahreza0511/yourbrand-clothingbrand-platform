import { createSupabaseServer } from "../../../../../lib/supabase/server";

function redirect(status: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: `/?auth=${status}`, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const token = searchParams.get("token_hash");
  const type = searchParams.get("type");

  try {
    if ((!code || code.length > 512) && (!token || token.length > 512 || type !== "email")) {
      return redirect("confirmation-error");
    }
    const database = await createSupabaseServer();
    const { error } = code && code.length <= 512
      ? await database.auth.exchangeCodeForSession(code)
      : await database.auth.verifyOtp({ token_hash: token!, type: "email" });

    return redirect(error ? "confirmation-error" : "confirmed");
  } catch {
    return redirect("confirmation-error");
  }
}
