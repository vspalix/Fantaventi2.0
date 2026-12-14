// Locali col QR: prove chiamate da test-survivor-server.ts, sullo stesso finto database.
import { cleanVenueCode, safeVenuePath, venueCodeFrom } from "../lib/survivor/venue";

type Check = (name: string, got: unknown, want: unknown) => void;

export async function runVenueChecks(check: Check, season: string, now: number) {
  const service = await import("../lib/server/survivor/service");
  const venues = await import("../lib/server/survivor/venues");
  const { loadSnapshot } = await import("../lib/server/survivor/store");

  check("Il codice nasce dal nome", venueCodeFrom("Bar Sport!", []), "BARSPORT");
  check("Nome ripetuto: si aggiunge un numero", venueCodeFrom("Bar Sport", ["BARSPORT", "BARSPORT-2"]), "BARSPORT3");
  check("Nome corto: il codice ha almeno 4 caratteri", venueCodeFrom("Ok", []), "BAROK");
  check("Codice del QR ripulito", [cleanVenueCode("bar-sport"), cleanVenueCode("ab")], ["BARSPORT", null]);
  check("Si torna solo a un indirizzo del QR", [safeVenuePath("/qr/BARSPORT"), safeVenuePath("//altrove"), safeVenuePath("/qr/BARSPORT/../admin")], ["/qr/BARSPORT", null, null]);

  const tournament = await service.createTournament("admin", { name: "Locali", isTest: false, seasonId: season, startMatchday: 20 }, now + 2000);
  await service.openTournament("admin", tournament, now);
  await venues.createVenue("admin", "  Bar   Sport ", now);
  const venueOf = async () => (await venues.venueAdminList(now)).venues[0];
  const venue = await venueOf();
  check("Locale creato senza account", [venue.name, venue.code, venue.active, venue.tournaments], ["Bar Sport", "BARSPORT", true, []]);

  const pathOf = async (user: string) => {
    const data = await loadSnapshot(tournament);
    const id = data.players.find((player) => player.userId === user)?.id;
    return data.paths.filter((path) => path.playerId === id);
  };
  await service.enterTournament("anna", tournament, now, "barsport");
  await service.enterTournament("bruno", tournament, now, "BARSPORT");
  await service.setPaid("admin", tournament, (await pathOf("anna"))[0].id, true, now);
  check("Conta chi è entrato col codice, confermato chi ha pagato", (await venueOf()).tournaments[0].people, [{ name: "anna", paid: true }, { name: "bruno", paid: false }]);

  await venues.setVenuePaid("admin", venue.id, tournament, true, now);
  check("Il locale risulta pagato per quel torneo", (await venueOf()).tournaments[0].paid, true);
  await venues.setVenuePaid("admin", venue.id, tournament, false, now);
  check("Il segno si può togliere", (await venueOf()).tournaments[0].paid, false);

  // Il codice di un amico vince sul locale: la persona non si conta due volte.
  const friend = (await service.playerScreen("anna", tournament, now)).view?.inviteCode ?? "";
  await service.enterTournament("carla", tournament, now, friend);
  check("Chi scrive il codice di un amico non va al locale", (await venueOf()).tournaments[0].people.length, 2);

  await venues.setVenueActive(venue.id, false);
  check("Locale spento: il QR non vale più", await venues.venueByCode("BARSPORT"), null);
}
