// Il segno «ho appena salvato»: un cookie con l'ora, per rileggere subito dal database.
export const WRITE_COOKIE = "fv-giochi-salvato";

export function writeMark(value: string | undefined) {
  const time = Number(value);
  return Number.isFinite(time) && time > 0 ? time : 0;
}
