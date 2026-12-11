import { handleStore } from "../../../../lib/store-server";

type Context = { params: Promise<{ segments: string[] }> };

async function route(request: Request, context: Context) {
  return handleStore(request, (await context.params).segments);
}

export const GET = route;
export const PATCH = route;
export const POST = route;
