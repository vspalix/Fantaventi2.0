// L'inglese di `regulation.ts`: stessi capitoli, stessi punti, nello stesso ordine (li confronta scripts/test-languages.ts).
import { COMPETITIONS, type Competition } from "./competition";
import { FREE_REBUY_UNTIL, LAST_REBUY_TURN, PAID_SLOTS, REFERRAL_SLOTS } from "./rules";

export function gameRegulationEnglish(competition: Competition) {
  const { name, league } = COMPETITIONS[competition];
  const paid = PAID_SLOTS.length;
  const gifts = REFERRAL_SLOTS.length;
  return `# ${name} rules

One ${league} team every round: if it wins you go through, otherwise you're out. The last one standing wins.

This is a translation. If in doubt, the Italian version applies.

## 1. Taking part

- Create your account, open ${name} and tap “Join the competition”.
- Pay the entry fee and tap **“I've paid”** **before the tournament starts**.
- The start is the kick-off of the first match of the first round.
- If you don't tap “I've paid” before the start, **you're out and don't take part**, even if you joined.
- After tapping “I've paid” you must **pick your team** before the round closes. If you don't, we assign you a team (see section 4).
- The organiser checks the payments and removes entries that haven't been paid for.

## 2. Entries (your lives)

- You can have up to ${paid} paid entries. You can only add them before the start.
- Each entry plays on its own, with its own picks.
- Each entry must be confirmed with “I've paid”.

## 3. Invite a friend

- Before the start you'll find your invitation code.
- If a new player joins with your code and taps “I've paid” before the start, you get a free entry.
- You can get at most ${gifts} free entries.
- You can share the code with as many people as you like: we keep count of everyone you bring, even beyond the free entries.
- Only people who are new to the tournament count, once each, when the organiser confirms their payment.

## 4. Your pick for the round

- Every round, for each entry, you pick a team that plays in that round.
- You can change it until picks close: the kick-off of the first match of the round.
- Within an entry you can't use the same team twice. Once you've used all 20, you start again.
- **If you've paid and don't pick in time**, when picks close we automatically assign you the first team in alphabetical order among those the entry can still use and that play in the round. It counts as your own pick: the team is used up and the result counts. If there are none left, the entry is out.
- You can see other players' picks as soon as the round starts, at the kick-off of the first match. Until then they stay secret.
- You can always look back at the picks from past rounds, in “Rounds”.
- You can always look back at the matches and results of past matchdays too, in “${league}”.

## 5. Who goes through

| Your team's result | What happens |
| --- | --- |
| Wins | You go through |
| Draws | You're out |
| Loses | You're out |
| No pick | We assign you a team in alphabetical order: it counts as your pick |

## 6. Postponed or suspended matches

- You can't pick a team whose match is already postponed.
- If you had already picked it and the match is postponed before picks close, you must pick another one. If you don't, you get one automatically when picks close.
- If the match is postponed or suspended after picks close, you go through. The team counts as used.

## 7. Getting back in after going out

- Out in rounds 1 to ${FREE_REBUY_UNTIL}: you can get back in as many times as you like.
- Out in rounds ${FREE_REBUY_UNTIL + 1} to ${LAST_REBUY_TURN}: you can get back in only once per entry.
- From round ${LAST_REBUY_TURN + 1} you can't get back in.
- Getting back in has a fee. You must do it with “Get back in” and “I've paid” **before picks close for the next round**, and then pick your team.
- It's only for people already taking part: it isn't a way to join after the start.

## 8. Who wins

- The winner is the last player still in, when nobody else can get back in.
- If only one player is left but someone else can still get back in, we wait until picks close for the next round.

### Shared prize pool

- If the last remaining entries all go out in the same round, and nobody gets back in, the prize pool is shared.
- It is split into equal parts **per entry**, not per person: whoever has more entries gets more parts.
- If the league season ends with several players still in, the organiser declares them joint winners and the prize pool is split in the same way between the entries still in.

Example: the last 3 entries go out together, 2 of them Marco's and 1 Luca's. Marco gets two thirds of the prize pool, Luca one third.

## 9. Entry fee and prize pool

- The organiser sets the entry fee and the prize pool.
- You pay with PayPal, choosing **“Friends and family”**, or by bank transfer. Write your username in the message or payment reference.
- Payments are made outside the app: the app doesn't collect or hold any money.
`;
}
