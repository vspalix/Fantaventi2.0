export const SURVIVOR_INVITE_COOKIE = "fv-survivor-invite";

export function survivorInviteCode(raw: string | null | undefined) {
  const code = (raw ?? "").trim().toUpperCase();
  return /^[A-F0-9]{10}$/.test(code) ? code : null;
}
