import { apiRoute } from "@/src/server/api-route";
import { subscriptionsResponse } from "@/src/server/subscriptions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = apiRoute(subscriptionsResponse);
export const POST = apiRoute(subscriptionsResponse);
