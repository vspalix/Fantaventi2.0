import { openFriendInvite } from "@/lib/server/survivor/invite-link";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  return openFriendInvite(request, "serie-a", (await params).code);
}
