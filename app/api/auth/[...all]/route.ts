import { toNextJsHandler } from "better-auth/next-js";
import { authOrigin, devAuthEnabled, getAuth } from "@/lib/auth";

export const { GET, POST } = toNextJsHandler(async (request: Request) => {
  const host = request.headers.get("host");
  if (devAuthEnabled() && host !== new URL(authOrigin()).host) {
    return new Response(null, { status: 403 });
  }
  return (await getAuth()).handler(request);
});
